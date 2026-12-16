<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Leave;
use App\Services\LeaveRequestService;
use App\Http\Requests\StoreLeaveRequest;
use App\Http\Requests\UpdateLeaveRequest;
use App\Http\Resources\LeaveResource;
use App\Support\Access;
use App\Traits\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Exception;

class LeaveController extends Controller
{
    use ApiResponse;

    protected LeaveRequestService $service;

    public function __construct(LeaveRequestService $service)
    {
        $this->service = $service;
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorize('leaves.view');

        $user = $request->user();
        $filters = $request->only(['status', 'leave_type_id']);
        if ($request->has('employee_id')) {
            $filters['employee_id'] = $request->input('employee_id');
        }

        $isReviewer = Access::isSuperAdmin($user)
            || $user->hasAnyPermission(['leaves.approve', 'leaves.reject']);

        if (! $isReviewer) {
            // Employees: own leaves only (reporting managers also see direct subordinates').
            $employee = $user->employee;
            $visibleIds = collect([$employee?->id])
                ->merge($employee ? $employee->subordinates()->pluck('employees.id') : [])
                ->filter()
                ->unique()
                ->values();
            $filters['employee_id'] = $visibleIds->isEmpty() ? -1 : $visibleIds->all();
        }

        $perPage = (int) $request->input('per_page', 15);
        $leaves = $this->service->getLeaves($filters, $perPage);

        return $this->success('Leave requests retrieved successfully', [
            'leave_requests' => LeaveResource::collection($leaves)->resolve($request),
            'meta' => [
                'current_page' => $leaves->currentPage(),
                'last_page' => $leaves->lastPage(),
                'per_page' => $leaves->perPage(),
                'total' => $leaves->total(),
            ]
        ]);
    }

    public function store(StoreLeaveRequest $request): JsonResponse
    {
        $this->authorize('leaves.create');
        try {
            $data = $request->validated();
            if ($request->hasFile('attachment')) {
                $data['attachment_path'] = $request->file('attachment')->store('leave-attachments', 'public');
            }
            unset($data['attachment']);

            $leave = $this->service->createLeave($data);
            $leave->load(['employee.user', 'employee.department', 'leaveType', 'approver']);

            return $this->success('Leave request created successfully', [
                'leave_request' => (new LeaveResource($leave))->resolve($request)
            ], 201);
        } catch (Exception $e) {
            return $this->error($e->getMessage(), [], 422);
        }
    }

    public function show(Leave $leave_request): JsonResponse
    {
        abort_unless($leave_request->canBeManagedBy(request()->user()), 403);

        $leave_request->load(['employee.user', 'employee.department', 'leaveType', 'approver', 'histories.user']);

        return $this->success('Leave request retrieved successfully', [
            'leave_request' => (new LeaveResource($leave_request))->resolve(request())
        ]);
    }

    public function update(UpdateLeaveRequest $request, Leave $leave_request): JsonResponse
    {
        abort_unless($leave_request->canBeManagedBy($request->user()), 403);

        try {
            $updatedLeave = $this->service->updateLeave($leave_request, $request->validated());
            $updatedLeave->load(['employee.user', 'employee.department', 'leaveType', 'approver']);

            return $this->success('Leave request updated successfully', [
                'leave_request' => (new LeaveResource($updatedLeave))->resolve($request)
            ]);
        } catch (Exception $e) {
            return $this->error($e->getMessage(), [], 422);
        }
    }

    public function destroy(Leave $leave_request): JsonResponse
    {
        abort_unless($leave_request->canBeManagedBy(request()->user()), 403);

        $leave_request->delete();
        return $this->success('Leave request deleted successfully');
    }

    public function approve(Request $request, Leave $leave): JsonResponse
    {
        $this->authorize('leaves.approve');
        $request->validate(['comments' => 'nullable|string']);

        try {
            $updatedLeave = $this->service->approve($leave, $request->comments);
            $updatedLeave->load(['employee.user', 'employee.department', 'leaveType', 'approver']);
            return $this->success('Leave approved successfully', [
                'leave_request' => (new LeaveResource($updatedLeave))->resolve($request)
            ]);
        } catch (Exception $e) {
            return $this->error($e->getMessage(), [], 422);
        }
    }

    public function reject(Request $request, Leave $leave): JsonResponse
    {
        $this->authorize('leaves.reject');
        $request->validate(['comments' => 'required|string']);

        $updatedLeave = $this->service->reject($leave, $request->comments);
        $updatedLeave->load(['employee.user', 'employee.department', 'leaveType', 'approver']);
        return $this->success('Leave rejected successfully', [
            'leave_request' => (new LeaveResource($updatedLeave))->resolve($request)
        ]);
    }

    public function cancel(Request $request, Leave $leave): JsonResponse
    {
        abort_unless($leave->canBeManagedBy($request->user()), 403);

        $request->validate(['comments' => 'required|string']);

        $updatedLeave = $this->service->cancel($leave, $request->comments);
        $updatedLeave->load(['employee.user', 'employee.department', 'leaveType', 'approver']);
        return $this->success('Leave cancelled successfully', [
            'leave_request' => (new LeaveResource($updatedLeave))->resolve($request)
        ]);
    }

    public function myLeaves(Request $request): JsonResponse
    {
        $employee = $request->user()->employee;
        if (!$employee) {
            return $this->error('Employee profile not found', [], 404);
        }

        $filters = array_merge(
            $request->only(['status', 'leave_type_id']),
            ['employee_id' => $employee->id]
        );
        $perPage = (int) $request->input('per_page', 15);
        $leaves = $this->service->getLeaves($filters, $perPage);

        return $this->success('My leave requests retrieved successfully', [
            'leave_requests' => LeaveResource::collection($leaves)->resolve($request),
            'meta' => [
                'current_page' => $leaves->currentPage(),
                'last_page' => $leaves->lastPage(),
                'per_page' => $leaves->perPage(),
                'total' => $leaves->total(),
            ]
        ]);
    }

    public function myStore(Request $request): JsonResponse
    {
        $employee = $request->user()->employee;
        if (!$employee) {
            return $this->error('Employee profile not found', [], 404);
        }

        try {
            $data = $request->validate([
                'leave_type_id' => 'required|exists:leave_types,id',
                'start_date' => 'required|date',
                'end_date' => 'required|date|after_or_equal:start_date',
                'is_half_day' => 'boolean',
                'reason' => 'required|string',
                'status' => 'nullable|in:Draft,Submitted',
                'attachment' => 'nullable|file|max:5120|mimes:jpg,jpeg,png,webp,pdf',
            ]);
            $data['employee_id'] = $employee->id;
            if (!isset($data['status'])) {
                $data['status'] = 'Submitted';
            }

            if ($request->hasFile('attachment')) {
                $data['attachment_path'] = $request->file('attachment')->store('leave-attachments', 'public');
            }
            unset($data['attachment']);

            $leave = $this->service->createLeave($data);
            $leave->load(['employee.user', 'employee.department', 'leaveType', 'approver']);

            return $this->success('Leave request created successfully', [
                'leave_request' => (new LeaveResource($leave))->resolve($request)
            ], 201);
        } catch (Exception $e) {
            return $this->error($e->getMessage(), [], 422);
        }
    }
}
