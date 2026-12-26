<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Holiday;
use App\Models\User;
use App\Support\Access;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class ActivityLoggingTest extends TestCase
{
    private const MIGRATIONS = [
        '0001_01_01_000000_create_users_table.php',
        '2026_05_30_083453_create_permission_tables.php',
        '2026_08_27_000000_add_is_super_admin_to_users_table.php',
        '2026_06_17_125213_create_holidays_table.php',
        '2026_10_22_000001_enhance_holidays_table.php',
        '2026_07_23_000010_create_activity_logs_table.php',
        '2026_12_26_000001_add_metadata_to_activity_logs_table.php',
    ];

    protected function setUp(): void
    {
        parent::setUp();

        foreach (self::MIGRATIONS as $file) {
            $migration = require __DIR__.'/../../database/migrations/'.$file;
            $migration->up();
        }

        foreach (Access::allPermissionNames() as $name) {
            Permission::findOrCreate($name, 'web');
        }

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    private function admin(): User
    {
        return User::factory()->create(['is_super_admin' => true]);
    }

    public function test_it_logs_create_update_and_delete_with_field_diffs(): void
    {
        $actor = $this->admin();
        $this->actingAs($actor);

        $holiday = Holiday::create([
            'name' => 'Republic Day',
            'date' => '2026-01-26',
            'type' => Holiday::TYPE_PUBLIC,
            'status' => Holiday::STATUS_ACTIVE,
        ]);

        $created = ActivityLog::where('loggable_type', Holiday::class)
            ->where('loggable_id', $holiday->id)
            ->where('action', 'created')
            ->firstOrFail();

        $this->assertSame($actor->id, $created->user_id);
        $this->assertNull($created->old_values);
        $this->assertSame('Republic Day', $created->new_values['name']);

        $holiday->update(['name' => 'Republic Day (Observed)', 'status' => Holiday::STATUS_INACTIVE]);

        $updated = ActivityLog::where('loggable_type', Holiday::class)
            ->where('loggable_id', $holiday->id)
            ->where('action', 'updated')
            ->firstOrFail();

        $this->assertSame(['name' => 'Republic Day', 'status' => Holiday::STATUS_ACTIVE], $updated->old_values);
        $this->assertSame(['name' => 'Republic Day (Observed)', 'status' => Holiday::STATUS_INACTIVE], $updated->new_values);

        $holiday->delete();

        $deleted = ActivityLog::where('loggable_type', Holiday::class)
            ->where('loggable_id', $holiday->id)
            ->where('action', 'deleted')
            ->firstOrFail();

        $this->assertSame('Republic Day (Observed)', $deleted->old_values['name']);
        $this->assertNull($deleted->new_values);
    }

    public function test_it_ignores_no_op_updates_and_excluded_models(): void
    {
        $holiday = Holiday::create([
            'name' => 'Diwali',
            'date' => '2026-11-08',
            'type' => Holiday::TYPE_PUBLIC,
            'status' => Holiday::STATUS_ACTIVE,
        ]);

        $holiday->update(['name' => 'Diwali']);
        $this->assertSame(1, ActivityLog::where('loggable_type', Holiday::class)->count());

        config(['activity-log.exclude_models' => array_merge(config('activity-log.exclude_models'), [Holiday::class])]);

        Holiday::create([
            'name' => 'Holi',
            'date' => '2026-03-04',
            'type' => Holiday::TYPE_PUBLIC,
            'status' => Holiday::STATUS_ACTIVE,
        ]);

        $this->assertSame(1, ActivityLog::where('loggable_type', Holiday::class)->count());
    }

    public function test_it_never_stores_sensitive_values(): void
    {
        $user = User::factory()->create(['password' => 'super-secret-password']);

        $log = ActivityLog::where('loggable_type', User::class)
            ->where('loggable_id', $user->id)
            ->where('action', 'created')
            ->firstOrFail();

        $this->assertArrayNotHasKey('password', $log->new_values);
        $this->assertStringNotContainsString('super-secret-password', json_encode($log->new_values));
        $this->assertStringNotContainsString('super-secret-password', json_encode($log->old_values));
    }

    public function test_only_admins_can_read_activity_logs(): void
    {
        Holiday::create([
            'name' => 'Pongal',
            'date' => '2026-01-14',
            'type' => Holiday::TYPE_PUBLIC,
            'status' => Holiday::STATUS_ACTIVE,
        ]);

        $outsider = $this->admin();
        $outsider->is_super_admin = false;
        $outsider->save();

        $this->actingAs($outsider)->getJson('/api/v1/activity-logs')->assertForbidden();

        // Even an explicit activity-logs.view grant must not open logs for a
        // non-admin, including the report module.
        $outsider->givePermissionTo('activity-logs.view');
        $this->actingAs($outsider)->getJson('/api/v1/activity-logs')->assertForbidden();
        $this->actingAs($outsider)->getJson('/api/v1/module-reports/system/activity-log')->assertForbidden();

        $this->actingAs($this->admin())->getJson('/api/v1/activity-logs')
            ->assertOk()
            ->assertJsonStructure(['data' => ['activity_logs', 'pagination', 'filters']]);
    }

    public function test_the_index_supports_entity_action_and_text_filters(): void
    {
        $this->actingAs($this->admin());

        $holiday = Holiday::create([
            'name' => 'Christmas',
            'date' => '2026-12-25',
            'type' => Holiday::TYPE_PUBLIC,
            'status' => Holiday::STATUS_ACTIVE,
        ]);

        User::factory()->create();

        $this->getJson('/api/v1/activity-logs?loggable_type='.urlencode(class_basename(Holiday::class)).'&loggable_id='.$holiday->id)
            ->assertOk()
            ->assertJsonCount(1, 'data.activity_logs');

        $this->getJson('/api/v1/activity-logs?action=created&q=Christmas')
            ->assertOk()
            ->assertJsonCount(1, 'data.activity_logs');
    }

    public function test_the_prune_command_removes_old_logs_only(): void
    {
        $this->actingAs($this->admin());

        Holiday::create([
            'name' => 'New Year',
            'date' => '2026-01-01',
            'type' => Holiday::TYPE_PUBLIC,
            'status' => Holiday::STATUS_ACTIVE,
        ]);

        Holiday::create([
            'name' => 'Independence Day',
            'date' => '2026-08-15',
            'type' => Holiday::TYPE_PUBLIC,
            'status' => Holiday::STATUS_ACTIVE,
        ]);

        ActivityLog::whereKey(ActivityLog::orderBy('id')->value('id'))
            ->update(['created_at' => now()->subDays(400)]);

        $this->artisan('activity-logs:prune')->assertExitCode(0);

        $this->assertSame(2, ActivityLog::count());
    }

    public function test_browser_buffered_header_suppresses_per_write_server_logs(): void
    {
        $this->actingAs($this->admin());
        request()->headers->set('X-Activity-Client-Buffered', '1');

        $holiday = Holiday::create([
            'name' => 'Buffered Holiday',
            'date' => '2026-05-01',
            'type' => Holiday::TYPE_PUBLIC,
            'status' => Holiday::STATUS_ACTIVE,
        ]);

        $this->assertSame(0, ActivityLog::where('loggable_type', Holiday::class)->count());

        request()->headers->remove('X-Activity-Client-Buffered');
        $holiday->update(['name' => 'Updated Directly']);
        $this->assertSame(1, ActivityLog::where('loggable_type', Holiday::class)->where('action', 'updated')->count());
    }

    public function test_batch_endpoint_bulk_inserts_with_redaction_and_idempotency(): void
    {
        $actor = User::factory()->create(['is_super_admin' => false]);
        $this->actingAs($actor, 'sanctum');

        $payload = [
            'entries' => [
                [
                    'client_id' => 'client-1',
                    'loggable_type' => Holiday::class,
                    'loggable_id' => 42,
                    'action' => 'created',
                    'new_values' => [
                        'name' => 'Batch Holiday',
                        'password' => 'top-secret',
                        'meta' => ['api_key' => 'secret-key', 'note' => 'ok'],
                    ],
                    'request_method' => 'POST',
                    'request_path' => 'api/v1/holidays',
                ],
                [
                    'client_id' => 'client-1',
                    'loggable_type' => Holiday::class,
                    'loggable_id' => 42,
                    'action' => 'updated',
                    'old_values' => ['name' => 'Batch Holiday'],
                ],
                [
                    'client_id' => 'client-excluded',
                    'loggable_type' => ActivityLog::class,
                    'loggable_id' => 1,
                    'action' => 'created',
                    'new_values' => ['description' => 'forged'],
                ],
            ],
        ];

        $this->postJson('/api/v1/activity-logs/batch', $payload)
            ->assertOk()
            ->assertJsonPath('data.accepted', ['client-1'])
            ->assertJsonPath('data.rejected', ['client-1', 'client-excluded']);

        $this->assertSame(1, ActivityLog::where('loggable_type', Holiday::class)->count());
        $log = ActivityLog::where('loggable_type', Holiday::class)->firstOrFail();
        $this->assertSame($actor->id, $log->user_id);
        $this->assertSame('client-1', $log->client_id);
        $this->assertSame('POST', $log->request_method);
        $this->assertSame('/api/v1/holidays', $log->request_path);
        $this->assertSame('Batch Holiday', $log->new_values['name']);
        $this->assertArrayNotHasKey('password', $log->new_values);
        $this->assertSame('[REDACTED]', $log->new_values['meta']['api_key']);
        $this->assertStringContainsString('Batch Holiday', $log->description);

        // Retrying an already-uploaded batch is idempotent.
        $this->postJson('/api/v1/activity-logs/batch', $payload)->assertOk();
        $this->assertSame(1, ActivityLog::where('loggable_type', Holiday::class)->count());

        // Uploading logs must not grant read access to non-admins.
        $this->getJson('/api/v1/activity-logs')->assertForbidden();
    }
}
