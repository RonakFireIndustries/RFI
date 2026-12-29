<?php

namespace Tests\Feature;

use App\Models\Building;
use App\Models\Notification;
use App\Models\User;
use App\Services\DailyNotificationScan;
use Carbon\Carbon;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

/**
 * Covers running the daily notification scan without Laravel's scheduler
 * (BigRock shared hosting): lazily on API traffic and via the URL-cron endpoint.
 */
class DailyNotificationScanTest extends TestCase
{
    private const MIGRATIONS = [
        '0001_01_01_000000_create_users_table.php',
        '2026_05_30_083453_create_permission_tables.php',
        '2026_08_27_000000_add_is_super_admin_to_users_table.php',
        '2026_07_17_000002_create_notifications_table.php',
        '2026_10_15_000004_add_notification_metadata_to_notifications_table.php',
        '2026_07_17_000001_create_buildings_table.php',
        '2026_08_18_000002_create_building_amcs_table.php',
    ];

    private User $user;

    private \App\Models\BuildingAmc $amc;

    protected function setUp(): void
    {
        parent::setUp();

        Schema::create('sites', function (Blueprint $table) {
            $table->id();
            $table->string('name');
        });

        foreach (self::MIGRATIONS as $file) {
            $migration = require __DIR__ . '/../../database/migrations/' . $file;
            $migration->up();
        }

        config(['notifications.schedule.cron_token' => 'test-cron-secret']);

        Permission::findOrCreate('buildings.view', 'web');
        app(PermissionRegistrar::class)->forgetCachedPermissions();

        $this->user = User::factory()->create();
        $this->user->givePermissionTo('buildings.view');

        $building = Building::create(['name' => 'Sunshine Tower']);
        $this->amc = $building->amcs()->create([
            'vendor_name' => 'SafeFire',
            'status' => 'Active',
            'next_service_date' => Carbon::today()->addDays(5),
        ]);
    }

    private function serviceNotifications(): int
    {
        return Notification::where('dedupe_key', 'like', 'amc.service_due:%')->count();
    }

    public function test_authenticated_api_request_runs_the_scan_once_per_day(): void
    {
        $this->assertSame(0, $this->serviceNotifications());

        $this->actingAs($this->user)->getJson('/api/v1/notifications/unread-count')
            ->assertOk()
            ->assertJsonPath('data.count', 1);
        $this->assertSame(1, $this->serviceNotifications());
        $this->assertSame(Carbon::today()->toDateString(), Cache::get(DailyNotificationScan::LAST_RUN_KEY));

        // Repeated requests on the same day do not re-run the scan.
        $this->actingAs($this->user)->getJson('/api/v1/notifications/unread-count')->assertOk();
        $this->assertSame(1, $this->serviceNotifications());

        // A later day runs the scan again (a new service date re-arms the alert).
        Cache::put(DailyNotificationScan::LAST_RUN_KEY, Carbon::yesterday()->toDateString());
        $this->amc->update(['next_service_date' => Carbon::today()->addDays(3)]);

        $this->actingAs($this->user)->getJson('/api/v1/notifications/unread-count')
            ->assertOk()
            ->assertJsonPath('data.count', 2);
        $this->assertSame(2, $this->serviceNotifications());
    }

    public function test_url_cron_endpoint_requires_the_configured_token(): void
    {
        $this->getJson('/api/v1/notifications/daily-scan')->assertUnauthorized();
        $this->getJson('/api/v1/notifications/daily-scan?token=wrong')->assertUnauthorized();
        $this->assertSame(0, $this->serviceNotifications());

        $this->getJson('/api/v1/notifications/daily-scan?token=test-cron-secret')
            ->assertOk()
            ->assertJsonPath('data.ran', true);
        $this->assertSame(1, $this->serviceNotifications());

        // An explicit URL-cron hit always runs the (deduped) scan.
        $this->getJson('/api/v1/notifications/daily-scan?token=test-cron-secret')
            ->assertOk()
            ->assertJsonPath('data.ran', true);
        $this->assertSame(1, $this->serviceNotifications());
    }

    public function test_auto_scan_can_be_disabled_while_url_cron_still_works(): void
    {
        config(['notifications.schedule.auto_scan_enabled' => false]);

        $this->actingAs($this->user)->getJson('/api/v1/notifications/unread-count')
            ->assertOk()
            ->assertJsonPath('data.count', 0);
        $this->assertNull(Cache::get(DailyNotificationScan::LAST_RUN_KEY));

        $this->getJson('/api/v1/notifications/daily-scan?token=test-cron-secret')
            ->assertOk()
            ->assertJsonPath('data.ran', true);
        $this->assertSame(1, $this->serviceNotifications());
    }
}
