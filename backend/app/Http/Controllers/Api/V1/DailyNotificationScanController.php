<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\DailyNotificationScan;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * URL-cron entry point for the daily notification scan on hosts that cannot
 * run `php artisan schedule:run`.
 *
 * Call GET /api/v1/notifications/daily-scan?token=<NOTIFICATION_SCAN_TOKEN>
 * once a day, e.g. from BigRock's URL cron or an external cron service.
 */
class DailyNotificationScanController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $expected = config('notifications.schedule.cron_token');
        $provided = $request->query('token') ?? $request->header('X-Cron-Token');

        if (! is_string($expected) || $expected === '' || ! is_string($provided) || ! hash_equals($expected, $provided)) {
            return response()->json([
                'success' => false,
                'message' => 'Unauthorized',
                'data' => [],
            ], 401);
        }

        $ran = app(DailyNotificationScan::class)->runIfDue(force: true);

        return response()->json([
            'success' => true,
            'message' => $ran
                ? 'Daily notification scan completed'
                : 'Daily notification scan already completed today',
            'data' => ['ran' => $ran],
        ]);
    }
}
