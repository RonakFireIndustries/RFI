<?php

namespace App\Services;

use App\Models\ActivityLog;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Automatic, field-level activity logging for every App\Models model.
 *
 * Registered once through wildcard Eloquent events so writes from controllers,
 * services, jobs, commands, seeders and observers are all captured without
 * adding logging calls to each module.
 */
class ActivityLogger
{
    private const EVENTS = ['created', 'updated', 'deleted', 'forceDeleted', 'restored'];

    private static bool $booted = false;

    private static ?object $registeredDispatcher = null;

    private static bool $recording = false;

    /**
     * Attach wildcard listeners to the Eloquent event dispatcher.
     *
     * Laravel invokes wildcard listeners as ($eventName, $payload), where
     * $payload is the array of arguments passed by fireModelEvent().
     */
    public static function boot(): void
    {
        $dispatcher = Model::getEventDispatcher();

        if ($dispatcher === null || (self::$booted && self::$registeredDispatcher === $dispatcher)) {
            return;
        }

        foreach (self::EVENTS as $event) {
            $dispatcher->listen("eloquent.{$event}: *", function (string $eventName, array $payload) use ($event) {
                app(self::class)->handle($event, $payload[0] ?? null);
            });
        }

        self::$booted = true;
        self::$registeredDispatcher = $dispatcher;
    }

    public function handle(string $event, mixed $model): void
    {
        if (! $model instanceof Model || self::$recording || ! config('activity-log.enabled')) {
            return;
        }

        // Browser writes are buffered in localStorage and uploaded as one batch.
        // Skip the per-write server query when the client declares that mode,
        // while keeping automatic logging for CLI, jobs and direct API calls.
        if (self::clientBufferedRequest()) {
            return;
        }

        $class = get_class($model);
        $namespace = config('activity-log.models_namespace', 'App\\Models\\');

        if (! str_starts_with($class, $namespace) || $this->isExcluded($model, $class)) {
            return;
        }

        $action = $event === 'forceDeleted' ? 'force_deleted' : $event;

        try {
            [$old, $new] = match ($action) {
                'created' => [null, $this->attributes($model->getAttributes())],
                'updated' => $this->changedAttributes($model),
                'deleted', 'force_deleted' => [$this->attributes($model->getAttributes()), null],
                'restored' => [null, $this->attributes($model->getAttributes())],
                default => [null, null],
            };

            if ($old === null && $new === null) {
                return;
            }

            self::$recording = true;

            ActivityLog::create([
                'user_id' => $this->actorId(),
                'loggable_type' => $class,
                'loggable_id' => $model->getKey(),
                'action' => $action,
                'description' => $this->description($model, $action, array_keys($new ?? $old ?? [])),
                'ip_address' => $this->requestMeta('ip'),
                'request_method' => $this->requestMeta('method'),
                'request_path' => $this->requestMeta('path'),
                'old_values' => $old,
                'new_values' => $new,
            ]);
        } catch (Throwable $e) {
            // Never let an audit write break the business operation that triggered it.
            Log::warning('Activity log write failed', [
                'model' => $class,
                'id' => $model->getKey(),
                'action' => $action ?? $event,
                'error' => $e->getMessage(),
            ]);
        } finally {
            self::$recording = false;
        }
    }

    private static function clientBufferedRequest(): bool
    {
        return app()->bound('request')
            && request()->header('X-Activity-Client-Buffered') === '1';
    }

    /**
     * Reusable validation/sanitization for browser-uploaded log batches.
     */
    public static function isLoggableModel(string $class): bool
    {
        $namespace = config('activity-log.models_namespace', 'App\\Models\\');

        if (! str_starts_with($class, $namespace) || ! class_exists($class) || ! is_subclass_of($class, Model::class)) {
            return false;
        }

        try {
            return ! (new self)->isExcluded(new $class, $class);
        } catch (Throwable) {
            return false;
        }
    }

    public static function sanitizePayload(array $values): ?array
    {
        return (new self)->attributes($values);
    }

    public static function descriptionFor(string $class, string $action, mixed $id, array $changedFields, ?string $label = null): string
    {
        $verb = match ($action) {
            'created' => 'Created',
            'updated' => 'Updated',
            'deleted' => 'Deleted',
            'force_deleted' => 'Permanently deleted',
            'restored' => 'Restored',
            default => ucfirst($action),
        };

        $description = trim("{$verb} ".class_basename($class).($label !== null && $label !== '' ? " \"{$label}\"" : ''));
        $description .= ' #'.$id;

        if ($action === 'updated' && $changedFields) {
            $fields = array_slice(array_map('strval', $changedFields), 0, 6);
            $description .= ' ('.implode(', ', $fields).(count($changedFields) > 6 ? ', …' : '').')';
        }

        return $description;
    }

    private function isExcluded(Model $model, string $class): bool
    {
        $excluded = config('activity-log.exclude_models', []);

        foreach ($excluded as $ignored) {
            if ($class === $ignored || $model instanceof $ignored || $model->getTable() === $ignored) {
                return true;
            }
        }

        // Extra safety net for tables managed by internal/audit packages.
        $table = $model->getTable();
        return str_ends_with($table, '_histories')
            || str_ends_with($table, '_history')
            || str_starts_with($table, 'telescope_')
            || str_starts_with($table, 'pulse_');
    }

    /**
     * @return array{0: ?array, 1: ?array}
     */
    private function changedAttributes(Model $model): array
    {
        $changes = $model->getChanges();
        $ignored = array_map('strtolower', config('activity-log.ignore_attributes', []));

        $old = [];
        $new = [];

        foreach ($changes as $key => $value) {
            if ($this->ignoresAttribute($key, $ignored)) {
                continue;
            }

            $old[$key] = $this->value($model->getOriginal($key));
            $new[$key] = $this->value($value);
        }

        return [$old ?: null, $new ?: null];
    }

    private function attributes(array $attributes): ?array
    {
        $ignored = array_map('strtolower', config('activity-log.ignore_attributes', []));
        $result = [];

        foreach ($attributes as $key => $value) {
            if ($this->ignoresAttribute($key, $ignored)) {
                continue;
            }

            $result[$key] = $this->value($value);
        }

        return $result ?: null;
    }

    private function ignoresAttribute(string $key, array $ignored): bool
    {
        return in_array(strtolower($key), $ignored, true) || $this->redactsKey($key);
    }

    private function value(mixed $value): mixed
    {
        if ($value === null || is_scalar($value)) {
            return is_string($value) ? $this->truncate($value) : $value;
        }

        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d H:i:s');
        }

        if ($value instanceof \BackedEnum) {
            return $value->value;
        }

        if ($value instanceof \UnitEnum) {
            return $value->name;
        }

        if (is_array($value)) {
            return $this->sanitizeArray($value);
        }

        if (is_object($value) && method_exists($value, '__toString')) {
            return $this->truncate((string) $value);
        }

        return null;
    }

    private function sanitizeArray(array $values, int $depth = 0): array
    {
        if ($depth > 5) {
            return ['...' => '[TRUNCATED]'];
        }

        $result = [];
        foreach ($values as $key => $value) {
            $result[$key] = $this->redactsKey((string) $key)
                ? '[REDACTED]'
                : $this->value($value);
        }

        return $result;
    }

    private function redactsKey(string $key): bool
    {
        $lower = strtolower($key);

        foreach (config('activity-log.redact_keys', []) as $needle) {
            if (str_contains($lower, strtolower($needle))) {
                return true;
            }
        }

        return false;
    }

    private function truncate(string $value): string
    {
        $max = (int) config('activity-log.max_value_length', 2000);

        return mb_strlen($value) > $max ? mb_substr($value, 0, $max).'…[TRUNCATED]' : $value;
    }

    private function description(Model $model, string $action, array $changedFields): string
    {
        return self::descriptionFor(get_class($model), $action, $model->getKey(), $changedFields, $this->label($model));
    }

    private function label(Model $model): string
    {
        foreach (['display_building_name', 'name', 'title', 'subject', 'email', 'quotation_no', 'invoice_no'] as $key) {
            $value = $model->getAttribute($key);
            if (is_string($value) && trim($value) !== '') {
                return $this->truncate(trim($value));
            }
        }

        return '';
    }

    private function actorId(): ?int
    {
        $user = app()->bound('request') ? request()->user() : null;

        return $user?->getAuthIdentifier() ?? auth()->id();
    }

    private function requestMeta(string $field): ?string
    {
        if (app()->runningInConsole() || ! app()->bound('request')) {
            return null;
        }

        return match ($field) {
            'ip' => request()->ip(),
            'method' => strtoupper(request()->method()),
            'path' => $this->truncate('/'.ltrim(request()->path(), '/')),
            default => null,
        };
    }
}
