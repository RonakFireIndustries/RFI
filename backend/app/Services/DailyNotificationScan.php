<?php

namespace App\Services;

use Carbon\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Runs `notifications:scan` once per calendar day without Laravel's scheduler.
 *
 * BigRock shared hosting cannot run `php artisan schedule:run`, so normal
 * authenticated API traffic (the notification bell polls every 30 seconds)
 * triggers the scan lazily. A cache lock stops concurrent requests from
 * running it twice, and the date key keeps it to one run per day. A token-
 * protected URL endpoint can also call `runIfDue(force: true)` for hosts that
 * offer URL-based cron or an external cron service.
 */
class DailyNotificationScan
{
    public const LAST_RUN_KEY = 'notifications:last_daily_scan_date';

    private const LOCK_KEY = 'notifications:daily_scan_lock';

    public function runIfDue(bool $force = false): bool
    {
        if (! $force && ! config('notifications.schedule.auto_scan_enabled', true)) {
            return false;
        }

        $today = Carbon::today()->toDateString();

        if (! $force && Cache::get(self::LAST_RUN_KEY) === $today) {
            return false;
        }

        $lock = Cache::lock(self::LOCK_KEY, 120);
        if (! $lock->get()) {
            return false;
        }

        try {
            // Another request may have completed the scan while we waited.
            if (! $force && Cache::get(self::LAST_RUN_KEY) === $today) {
                return false;
            }

            try {
                Artisan::call('notifications:scan');
            } catch (Throwable $e) {
                Log::error('Daily notification scan failed: ' . $e->getMessage(), ['exception' => $e]);

                return false;
            }

            Cache::put(self::LAST_RUN_KEY, $today, Carbon::tomorrow()->addDay());

            return true;
        } finally {
            $lock->release();
        }
    }
}
