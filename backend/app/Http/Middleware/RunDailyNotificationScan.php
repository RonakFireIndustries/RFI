<?php

namespace App\Http\Middleware;

use App\Services\DailyNotificationScan;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/**
 * Triggers the daily notification scan on authenticated API traffic so hosts
 * without Laravel's scheduler (BigRock) still emit AMC reminders and other
 * proactive alerts. The scan itself is deduped and locked to once per day.
 */
class RunDailyNotificationScan
{
    public function handle(Request $request, Closure $next): Response
    {
        if (($request->user() ?? auth('sanctum')->user()) && ! $request->is('api/v1/notifications/daily-scan')) {
            try {
                app(DailyNotificationScan::class)->runIfDue();
            } catch (Throwable $e) {
                // Background housekeeping must never break an API request.
                report($e);
            }
        }

        return $next($request);
    }
}
