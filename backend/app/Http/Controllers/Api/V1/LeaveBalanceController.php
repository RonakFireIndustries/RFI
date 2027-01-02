<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\LeaveBalance;
use App\Models\Employee;
use App\Services\LeaveBalanceService;
use App\Http\Resources\LeaveBalanceResource;
use App\Traits\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;

class LeaveBalanceController extends Controller
{
    use ApiResponse;

    protected LeaveBalanceService $service;

    public function __construct(LeaveBalanceService $service)
    {
        $this->service = $service;
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorize('leave.balance.view');
        $filters = $request->only(['employee_id', 'year']);
        $perPage = (int) $request->input('per_page', 50);

        $balances = $this->service->getBalances($filters, $perPage);

        return $this->success('Leave balances retrieved successfully', [
            'leave_balances' => LeaveBalanceResource::collection($balances)->resolve($request),
            'meta' => [
                'current_page' => $balances->currentPage(),
                'last_page' => $balances->lastPage(),
                'per_page' => $balances->perPage(),
                'total' => $balances->total(),
            ]
        ]);
    }

    public function myBalances(Request $request): JsonResponse
    {
        $employee = $request->user()->employee;
        if (!$employee) {
            return $this->error('Employee profile not found', [], 404);
        }

        $year = (int) $request->input('year', date('Y'));

        // Auto-initialize the current year's balances so leaves "refresh" each year.
        // Balances are created from the leave type's annual allocation with no carry-forward.
        $this->service->initializeBalances($employee, $year);

        $balances = \App\Models\LeaveBalance::with(['leaveType'])
            ->where('employee_id', $employee->id)
            ->where('year', $year)
            ->get();

        return $this->success('My leave balances retrieved successfully', [
            'leave_balances' => LeaveBalanceResource::collection($balances)->resolve($request),
            'year' => $year,
            'carry_forward_enabled' => false,
        ]);
    }

    public function initialize(Request $request, Employee $employee): JsonResponse
    {
        $this->authorize('leave.balance.view');
        $year = $request->input('year', date('Y'));
        
        $this->service->initializeBalances($employee, $year);

        return $this->success('Leave balances initialized successfully.');
    }
}
