<?php

namespace Tests\Feature;

use App\Models\Building;
use App\Models\Notification;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

/**
 * Covers the 5-day-ahead AMC next-service reminder emitted by notifications:scan.
 */
class AmcServiceReminderTest extends TestCase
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
    }

    private function viewer(): User
    {
        Permission::findOrCreate('buildings.view', 'web');
        app(PermissionRegistrar::class)->forgetCachedPermissions();

        $user = User::factory()->create();
        $user->givePermissionTo('buildings.view');

        return $user;
    }

    private function serviceNotifications(): \Illuminate\Database\Eloquent\Collection
    {
        return Notification::where('dedupe_key', 'like', 'amc.service_due:%')->get();
    }

    public function test_it_reminds_five_days_before_next_service_only_for_due_active_amcs(): void
    {
        $user = $this->viewer();
        $building = Building::create(['name' => 'Sunshine Tower']);

        $fiveDays = Carbon::today()->addDays(5);
        $twoDays = Carbon::today()->addDays(2);

        $building->amcs()->create([
            'vendor_name' => 'SafeFire',
            'status' => 'Active',
            'next_service_date' => $fiveDays,
        ]);
        $building->amcs()->create([
            'vendor_name' => 'QuickFire',
            'status' => 'Active',
            'next_service_date' => $twoDays,
        ]);
        // Too far away, expired, or no service date: no reminder.
        $building->amcs()->create(['status' => 'Active', 'next_service_date' => Carbon::today()->addDays(10)]);
        $building->amcs()->create(['status' => 'Expired', 'next_service_date' => Carbon::today()->addDays(4)]);
        $building->amcs()->create(['status' => 'Active']);

        $this->artisan('notifications:scan')->assertExitCode(0);

        $notifications = $this->serviceNotifications();
        $this->assertCount(2, $notifications);
        $this->assertTrue($notifications->every(fn ($n) => $n->user_id === $user->id
            && $n->title === 'AMC service due soon'
            && $n->module === 'Compliance'
            && $n->link === "/dashboard/buildings/{$building->id}"));
        $this->assertTrue($notifications->contains(fn ($n) => str_contains($n->message, 'SafeFire')
            && str_contains($n->message, $fiveDays->format('d M Y'))));

        // A second scan does not stack duplicate unread reminders.
        $this->artisan('notifications:scan')->assertExitCode(0);
        $this->assertCount(2, $this->serviceNotifications());
    }

    public function test_a_new_service_date_re_arms_the_reminder(): void
    {
        $this->viewer();
        $building = Building::create(['name' => 'Sunshine Tower']);
        $amc = $building->amcs()->create([
            'vendor_name' => 'SafeFire',
            'status' => 'Active',
            'next_service_date' => Carbon::today()->addDays(5),
        ]);

        $this->artisan('notifications:scan')->assertExitCode(0);
        $this->assertCount(1, $this->serviceNotifications());

        $amc->update(['next_service_date' => Carbon::today()->addDays(3)]);
        $this->artisan('notifications:scan')->assertExitCode(0);
        $this->assertCount(2, $this->serviceNotifications());
    }
}
