<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

/*
|--------------------------------------------------------------------------
| Scheduled Tasks
|--------------------------------------------------------------------------
|
| On servers with cron, add a single entry:
|   * * * * * cd /path-to-project && php artisan schedule:run >> /dev/null 2>&1
|
| On hosts without the scheduler (e.g. BigRock shared hosting), the daily
| notification scan also runs lazily once per day on authenticated API traffic
| via RunDailyNotificationScan, and can be triggered by URL cron at
| GET /api/v1/notifications/daily-scan?token=<NOTIFICATION_SCAN_TOKEN>.
|
*/

// Close attendance records where an employee checked in but forgot to check out,
// using their shift end time (after the configured grace period).
Schedule::command('attendance:auto-close-forgotten')
    ->everyFifteenMinutes()
    ->withoutOverlapping();

// Proactive notifications: due and overdue follow-ups, overdue invoices, stock
// below reorder level, expiring and upcoming-service AMCs, expiring documents,
// low leave balances and missing attendance. Alerts are de-duplicated by the
// catalogue's dedupe flag, so re-running does not stack copies on top of an
// unread one.
Schedule::command('notifications:scan')
    ->dailyAt(config('notifications.schedule.scan_at', '09:00'))
    ->withoutOverlapping();

// Keep activity_logs bounded by the configured retention period (default 1 year).
Schedule::command('activity-logs:prune')
    ->dailyAt('02:30')
    ->withoutOverlapping();
