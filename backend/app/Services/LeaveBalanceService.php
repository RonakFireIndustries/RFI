<?php

namespace App\Services;

use App\Models\LeaveBalance;
use App\Models\LeaveType;
use App\Models\Employee;
use Illuminate\Pagination\LengthAwarePaginator;

class LeaveBalanceService
{
    public function getBalances(array $filters = [], int $perPage = 15): LengthAwarePaginator
    {
        $query = LeaveBalance::with(['employee', 'leaveType']);

        if (isset($filters['employee_id'])) {
            $query->where('employee_id', $filters['employee_id']);
        }

        if (isset($filters['year'])) {
            $query->where('year', $filters['year']);
        }

        return $query->paginate($perPage);
    }

    public function initializeBalances(Employee $employee, int $year): void
    {
        $leaveTypes = LeaveType::where('status', 'Active')
            ->where(function ($query) use ($employee) {
                $query->whereNull('gender_restriction');

                if ($employee->gender) {
                    $query->orWhere('gender_restriction', $employee->gender);
                }
            })
            ->get();

        foreach ($leaveTypes as $type) {
            LeaveBalance::firstOrCreate(
                [
                    'employee_id' => $employee->id,
                    'leave_type_id' => $type->id,
                    'year' => $year,
                ],
                [
                    'allocated' => $type->annual_allocation,
                    'used' => 0,
                    'remaining' => $type->annual_allocation,
                    'carry_forward' => 0,
                    'expired' => 0,
                ]
            );
        }
    }

    public function deductBalance(int $employeeId, int $leaveTypeId, int $year, float $days): void
    {
        $balance = LeaveBalance::where('employee_id', $employeeId)
            ->where('leave_type_id', $leaveTypeId)
            ->where('year', $year)
            ->first();

        // If the year's balances were never initialized (e.g. new year rollover),
        // create them on-demand. Balances reset each year with no carry-forward.
        if (!$balance) {
            $employee = Employee::find($employeeId);
            if ($employee) {
                $this->initializeBalances($employee, $year);
            }
            $balance = LeaveBalance::where('employee_id', $employeeId)
                ->where('leave_type_id', $leaveTypeId)
                ->where('year', $year)
                ->first();
        }

        if ($balance && $balance->remaining >= $days) {
            $balance->used += $days;
            $balance->remaining -= $days;
            $balance->save();
        } else {
            throw new \Exception("Insufficient leave balance.");
        }
    }

    public function refundBalance(int $employeeId, int $leaveTypeId, int $year, float $days): void
    {
        $balance = LeaveBalance::where('employee_id', $employeeId)
            ->where('leave_type_id', $leaveTypeId)
            ->where('year', $year)
            ->first();

        if ($balance) {
            $balance->used = max(0, (float) $balance->used - $days);
            $balance->remaining = (float) $balance->allocated + (float) $balance->carry_forward - (float) $balance->used;
            $balance->save();
        }
    }
}
