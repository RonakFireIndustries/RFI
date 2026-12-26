<?php

namespace App\Console\Commands;

use App\Models\ActivityLog;
use Illuminate\Console\Command;

class PruneActivityLogs extends Command
{
    protected $signature = 'activity-logs:prune {--days= : Override retention in days}';

    protected $description = 'Delete activity logs older than the configured retention period';

    public function handle(): int
    {
        $days = (int) ($this->option('days') ?: config('activity-log.retention_days', 365));

        if ($days < 1) {
            $this->error('Retention days must be a positive integer.');

            return self::FAILURE;
        }

        $deleted = ActivityLog::where('created_at', '<', now()->subDays($days))->delete();

        $this->info("Deleted {$deleted} activity log(s) older than {$days} day(s).");

        return self::SUCCESS;
    }
}
