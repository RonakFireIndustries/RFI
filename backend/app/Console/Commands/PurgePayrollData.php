<?php

namespace App\Console\Commands;

use App\Models\Payslip;
use App\Models\Payroll;
use App\Models\PayrollPeriod;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class PurgePayrollData extends Command
{
    protected $signature = 'payroll:purge {--force : Skip the confirmation prompt}';

    protected $description = 'Delete all payroll records, payslips, and payroll periods (including soft-deleted periods)';

    public function handle(): int
    {
        if (!$this->option('force') && !$this->confirm('Delete ALL payrolls, payslips, and payroll periods? This cannot be undone.')) {
            $this->comment('Cancelled.');

            return self::SUCCESS;
        }

        DB::transaction(function () {
            // Remove any generated payslip PDFs recorded on the rows first.
            foreach (Payslip::whereNotNull('file_path')->pluck('file_path') as $path) {
                try {
                    if ($path && Storage::exists($path)) {
                        Storage::delete($path);
                    }
                } catch (\Throwable $e) {
                    $this->warn("Could not delete payslip file {$path}: {$e->getMessage()}");
                }
            }

            $payslips = Payslip::query()->delete();
            $payrolls = Payroll::query()->delete();
            // PayrollPeriod uses SoftDeletes; forceDelete clears soft-deleted rows too.
            $periods = PayrollPeriod::withTrashed()->forceDelete();

            $this->info("Deleted {$payslips} payslip(s), {$payrolls} payroll(s), and {$periods} payroll period(s).");
        });

        return self::SUCCESS;
    }
}
