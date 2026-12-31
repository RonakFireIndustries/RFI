<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Services\EmployeeService;
use App\Http\Requests\StoreEmployeeRequest;
use App\Http\Requests\UpdateEmployeeRequest;
use App\Http\Resources\EmployeeResource;
use App\Rules\ValidAadhaar;
use App\Traits\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;

class EmployeeController extends Controller
{
    use ApiResponse;

    protected EmployeeService $employeeService;

    public function __construct(EmployeeService $employeeService)
    {
        $this->employeeService = $employeeService;
    }

    public function index(Request $request): JsonResponse
    {
        $this->authorize('employees.view');

        $filters = $request->only([
            'search', 'department_id', 'designation_id', 'status', 'manager_id'
        ]);
        $perPage = (int) $request->input('per_page', 15);

        $employees = $this->employeeService->getEmployees($filters, $perPage);

        return $this->success('Employees retrieved successfully', [
            'employees' => EmployeeResource::collection($employees),
            'pagination' => [
                'total' => $employees->total(),
                'per_page' => $employees->perPage(),
                'current_page' => $employees->currentPage(),
                'last_page' => $employees->lastPage(),
            ]
        ]);
    }

    public function store(StoreEmployeeRequest $request): JsonResponse
    {
        $this->authorize('employees.create');

        $result = $this->employeeService->createEmployee($request->validated());

        $data = [
            'employee' => new EmployeeResource($result['employee']),
        ];

        if ($result['credentials']) {
            $data['email'] = $result['credentials']['email'];
            $data['temp_password'] = $result['credentials']['temp_password'];
        }

        return $this->success('Employee created successfully', $data, 201);
    }

    public function show(Employee $employee): JsonResponse
    {
        $this->authorize('employees.view');

        $employee->load(['department', 'designation', 'manager', 'user']);

        return $this->success('Employee retrieved successfully', [
            'employee' => new EmployeeResource($employee)
        ]);
    }

    public function update(UpdateEmployeeRequest $request, Employee $employee): JsonResponse
    {
        $this->authorize('employees.update');

        $employee = $this->employeeService->updateEmployee($employee, $request->validated());

        return $this->success('Employee updated successfully', [
            'employee' => new EmployeeResource($employee)
        ]);
    }

    public function destroy(Employee $employee): JsonResponse
    {
        $this->authorize('employees.delete');

        $this->employeeService->deleteEmployee($employee);

        return $this->success('Employee deleted successfully');
    }

    public function subordinates(Employee $employee): JsonResponse
    {
        $this->authorize('employees.view');

        $subordinates = $this->employeeService->getSubordinates($employee);

        return $this->success('Subordinates retrieved successfully', [
            'subordinates' => $subordinates
        ]);
    }

    public function manager(Employee $employee): JsonResponse
    {
        $this->authorize('employees.view');

        $manager = $this->employeeService->getManager($employee);

        return $this->success('Manager retrieved successfully', [
            'manager' => $manager
        ]);
    }

    public function verifyAadhaar(Request $request): JsonResponse
    {
        $this->authorize('employees.view');

        $request->validate([
            'aadhaar_number' => ['required', 'string', 'size:12'],
            'employee_id' => ['nullable', 'integer', 'exists:employees,id'],
        ]);

        $number = preg_replace('/\s+/', '', (string) $request->input('aadhaar_number'));

        if (!ValidAadhaar::isValid($number)) {
            return response()->json([
                'success' => false,
                'message' => 'Invalid Aadhaar number. Please check the 12-digit number.',
                'data' => [
                    'valid' => false,
                    'aadhaar_number' => $number,
                ],
            ], 422);
        }

        $duplicateQuery = Employee::where('aadhaar_number', $number);
        if ($request->filled('employee_id')) {
            $duplicateQuery->where('id', '!=', $request->integer('employee_id'));
        }
        $duplicate = $duplicateQuery->first();

        if ($duplicate) {
            return response()->json([
                'success' => false,
                'message' => 'This Aadhaar number is already assigned to another employee.',
                'data' => [
                    'valid' => false,
                    'duplicate' => true,
                    'aadhaar_number' => $number,
                ],
            ], 422);
        }

        $masked = str_repeat('X', 8) . substr($number, -4);

        return $this->success('Aadhaar number verified successfully.', [
            'valid' => true,
            'aadhaar_number' => $number,
            'masked_number' => $masked,
            'verified_at' => now()->toISOString(),
        ]);
    }
}
