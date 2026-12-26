<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Services\ActivityLogger;
use App\Traits\ApiResponse;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ActivityLogController extends Controller
{
    use ApiResponse;

    public function index(Request $request): JsonResponse
    {
        $this->authorize('view-activity-logs');

        $query = ActivityLog::with('user:id,name,email');

        if ($request->filled('loggable_type')) {
            $type = $request->input('loggable_type');
            $query->where(function ($q) use ($type) {
                $q->where('loggable_type', $type)
                    ->orWhere('loggable_type', 'like', '%\\'.ltrim($type, '\\'));
            });
        }

        if ($request->filled('loggable_id')) {
            $query->where('loggable_id', $request->integer('loggable_id'));
        }

        if ($request->filled('user_id')) {
            $query->where('user_id', $request->integer('user_id'));
        }

        if ($request->filled('action')) {
            $query->whereIn('action', array_filter(array_map('trim', explode(',', $request->input('action')))));
        }

        if ($request->filled('from')) {
            $query->whereDate('created_at', '>=', $request->input('from'));
        }

        if ($request->filled('to')) {
            $query->whereDate('created_at', '<=', $request->input('to'));
        }

        if ($request->filled('q')) {
            $needle = '%'.trim($request->input('q')).'%';
            $query->where(function ($q) use ($needle) {
                $q->where('description', 'like', $needle)
                    ->orWhere('loggable_type', 'like', $needle)
                    ->orWhere('action', 'like', $needle)
                    ->orWhere('ip_address', 'like', $needle)
                    ->orWhere('old_values', 'like', $needle)
                    ->orWhere('new_values', 'like', $needle)
                    ->orWhereHas('user', function ($uq) use ($needle) {
                        $uq->where('name', 'like', $needle)->orWhere('email', 'like', $needle);
                    });
            });
        }

        $perPage = min(max((int) $request->input('per_page', 25), 1), 100);
        $logs = $query->latest()->paginate($perPage);

        return $this->success('Activity logs retrieved', [
            'activity_logs' => $logs->items(),
            'pagination' => [
                'total' => $logs->total(),
                'per_page' => $logs->perPage(),
                'current_page' => $logs->currentPage(),
                'last_page' => $logs->lastPage(),
            ],
            'filters' => [
                'actions' => ActivityLog::query()->distinct()->orderBy('action')->pluck('action'),
                'entity_types' => ActivityLog::query()->distinct()->orderBy('loggable_type')->pluck('loggable_type'),
            ],
        ]);
    }

    public function show(ActivityLog $activityLog): JsonResponse
    {
        $this->authorize('view-activity-logs');

        return $this->success('Activity log retrieved', [
            'activity_log' => $activityLog->load('user:id,name,email'),
        ]);
    }

    /**
     * Bulk-upload browser-buffered activity logs in a single bulk insert.
     *
     * Any authenticated user may submit their own buffered actions; the actor
     * is always taken from the token, never from the payload. Reading logs
     * remains admin-only.
     */
    public function batch(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'entries' => ['required', 'array', 'min:1', 'max:100'],
            'entries.*.client_id' => ['required', 'string', 'max:64'],
            'entries.*.loggable_type' => ['required', 'string', 'max:255'],
            'entries.*.loggable_id' => ['required', 'integer', 'min:1'],
            'entries.*.action' => ['required', 'string', Rule::in(['created', 'updated', 'deleted', 'force_deleted', 'restored'])],
            'entries.*.old_values' => ['nullable', 'array'],
            'entries.*.new_values' => ['nullable', 'array'],
            'entries.*.request_method' => ['nullable', 'string', Rule::in(['POST', 'PUT', 'PATCH', 'DELETE'])],
            'entries.*.request_path' => ['nullable', 'string', 'max:255'],
            'entries.*.created_at' => ['nullable', 'date'],
        ]);

        $actorId = $request->user()->getAuthIdentifier();
        $rows = [];
        $accepted = [];
        $rejected = [];
        $seen = [];

        foreach ($validated['entries'] as $entry) {
            $clientId = $entry['client_id'];

            if (isset($seen[$clientId]) || ! ActivityLogger::isLoggableModel($entry['loggable_type'])) {
                $rejected[] = $clientId;
                continue;
            }
            $seen[$clientId] = true;

            $old = ActivityLogger::sanitizePayload($entry['old_values'] ?? []);
            $new = ActivityLogger::sanitizePayload($entry['new_values'] ?? []);

            if ($old === null && $new === null) {
                $rejected[] = $clientId;
                continue;
            }

            $timestamp = now();
            if (! empty($entry['created_at'])) {
                $parsed = Carbon::parse($entry['created_at']);
                if ($parsed->betweenIncluded(now()->subDay(), now()->addMinutes(5))) {
                    $timestamp = $parsed;
                }
            }

            $label = null;
            foreach (['display_building_name', 'name', 'title', 'subject', 'email'] as $key) {
                $candidate = ($new ?? $old ?? [])[$key] ?? null;
                if (is_string($candidate) && trim($candidate) !== '') {
                    $label = mb_substr(trim($candidate), 0, 200);
                    break;
                }
            }

            $rows[] = [
                'user_id' => $actorId,
                'client_id' => $clientId,
                'loggable_type' => $entry['loggable_type'],
                'loggable_id' => $entry['loggable_id'],
                'action' => $entry['action'],
                'description' => ActivityLogger::descriptionFor(
                    $entry['loggable_type'],
                    $entry['action'],
                    $entry['loggable_id'],
                    array_keys($new ?? $old ?? []),
                    $label
                ),
                'ip_address' => $request->ip(),
                'request_method' => $entry['request_method'] ?? strtoupper($request->method()),
                'request_path' => $this->truncatePath($entry['request_path'] ?? $request->path()),
                'old_values' => json_encode($old),
                'new_values' => json_encode($new),
                'created_at' => $timestamp->format('Y-m-d H:i:s'),
                'updated_at' => $timestamp->format('Y-m-d H:i:s'),
            ];
            $accepted[] = $clientId;
        }

        if ($rows !== []) {
            // One bulk query for the whole batch; (user_id, client_id) makes
            // retries after a lost response idempotent.
            ActivityLog::insertOrIgnore($rows);
        }

        return $this->success('Activity logs uploaded', [
            'accepted' => $accepted,
            'rejected' => $rejected,
        ]);
    }

    private function truncatePath(string $path): string
    {
        return mb_substr('/'.ltrim($path, '/'), 0, 255);
    }
}
