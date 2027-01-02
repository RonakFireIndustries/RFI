<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Services\AadhaarOfflineVerificationService;
use App\Services\AadhaarVerificationService;
use App\Services\EmployeeService;
use App\Http\Requests\StoreEmployeeRequest;
use App\Http\Requests\UpdateEmployeeRequest;
use App\Http\Resources\EmployeeResource;
use App\Rules\ValidAadhaar;
use App\Traits\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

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

        $provider = strtolower((string) config('aadhaar.provider', 'offline'));

        if ($provider === 'offline') {
            $request->validate([
                'aadhaar_ekyc_zip' => ['required', 'file', 'max:5120', function ($attribute, $value, $fail) {
                    $ext = strtolower(pathinfo($value->getClientOriginalName(), PATHINFO_EXTENSION));
                    if (!in_array($ext, ['zip', 'xml'], true)) {
                        $fail('The Offline e-KYC file must be a .zip or .xml file.');
                    }
                }],
                'aadhaar_share_code' => ['required', 'string', 'regex:/^\d{4}$/'],
                'aadhaar_number' => ['nullable', 'string', 'size:12', new ValidAadhaar],
            ]);

            $result = app(AadhaarOfflineVerificationService::class)->verifyFile(
                $request->file('aadhaar_ekyc_zip'),
                $request->input('aadhaar_share_code'),
                $request->input('aadhaar_number')
            );

            if (!$result['verified']) {
                return response()->json([
                    'success' => false,
                    'message' => $result['message'],
                    'data' => [
                        'valid' => false,
                        'provider' => $result['provider'],
                        'masked_number' => $result['masked_aadhaar'] ?? null,
                    ],
                ], 422);
            }

            return $this->success($result['message'], [
                'valid' => true,
                'aadhaar_number' => null, // last-4 match only; full number not disclosed by XML
                'masked_number' => $result['masked_aadhaar'],
                'provider' => $result['provider'],
                'name' => $result['name'],
                'reference_id' => $result['reference_id'],
                'dob' => $result['dob'],
                'gender' => $result['gender'],
                'address' => $result['address'],
                'last_four' => $result['last_four'],
                'verified_at' => now()->toISOString(),
            ]);
        }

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

        $result = app(AadhaarVerificationService::class)->verify($number);
        if (!$result['verified']) {
            return response()->json([
                'success' => false,
                'message' => $result['message'],
                'data' => [
                    'valid' => false,
                    'provider' => $result['provider'],
                    'aadhaar_number' => $number,
                    'masked_number' => $masked,
                ],
            ], 422);
        }

        return $this->success($result['message'], [
            'valid' => true,
            'aadhaar_number' => $number,
            'masked_number' => $masked,
            'provider' => $result['provider'],
            'name' => $result['name'],
            'reference_id' => $result['reference_id'],
            'verified_at' => now()->toISOString(),
        ]);
    }

    public function verifyAndSaveAadhaar(Request $request, Employee $employee): JsonResponse
    {
        $this->authorize('employees.update');

        $provider = strtolower((string) config('aadhaar.provider', 'offline'));

        if ($provider === 'offline') {
            $request->validate([
                'aadhaar_ekyc_zip' => ['required', 'file', 'max:5120', function ($attribute, $value, $fail) {
                    $ext = strtolower(pathinfo($value->getClientOriginalName(), PATHINFO_EXTENSION));
                    if (!in_array($ext, ['zip', 'xml'], true)) {
                        $fail('The Offline e-KYC file must be a .zip or .xml file.');
                    }
                }],
                'aadhaar_share_code' => ['required', 'string', 'regex:/^\d{4}$/'],
                'aadhaar_number' => ['nullable', 'string', 'size:12', 'unique:employees,aadhaar_number,' . $employee->id, new ValidAadhaar],
            ]);

            $number = $request->filled('aadhaar_number')
                ? preg_replace('/\s+/', '', (string) $request->input('aadhaar_number'))
                : null;

            $result = app(AadhaarOfflineVerificationService::class)->verifyFile(
                $request->file('aadhaar_ekyc_zip'),
                $request->input('aadhaar_share_code'),
                $number
            );

            if (!$result['verified']) {
                return response()->json([
                    'success' => false,
                    'message' => $result['message'],
                    'data' => [
                        'provider' => $result['provider'],
                    ],
                ], 422);
            }

            $updateData = [
                'aadhaar_verified_at' => now(),
            ];

            if ($number !== null) {
                $updateData['aadhaar_number'] = $number;
            }

            // Fill demographic fields from the verified XML when not already set.
            if (empty($employee->dob) && $result['dob'] !== null) {
                $updateData['dob'] = $result['dob'];
            }
            if (empty($employee->gender) && $result['gender'] !== null) {
                $updateData['gender'] = $result['gender'];
            }
            if (empty($employee->address) && $result['address'] !== null) {
                $updateData['address'] = $result['address'];
            }

            // Store verified photo when employee has no photo yet.
            if (!empty($result['photo_base64']) && empty($employee->photo_path)) {
                $decoded = base64_decode($result['photo_base64'], true);
                if ($decoded !== false) {
                    $fileName = 'employees/ekyc-photo-' . $employee->id . '.jpg';
                    Storage::disk('public')->put($fileName, $decoded);
                    $updateData['photo_path'] = $fileName;
                }
            }

            $employee->update($updateData);

            $employee->load(['department', 'designation', 'manager', 'user']);

            $masked = $number !== null
                ? str_repeat('X', 8) . substr($number, -4)
                : ($employee->aadhaar_number ? str_repeat('X', 8) . substr($employee->aadhaar_number, -4) : null);

            return $this->success($result['message'], [
                'employee' => new EmployeeResource($employee),
                'name' => $result['name'],
                'dob' => $result['dob'],
                'gender' => $result['gender'],
                'address' => $result['address'],
                'masked_aadhaar' => $result['masked_aadhaar'],
                'provider' => $result['provider'],
                'method' => 'UIDAI Offline e-KYC',
                'reference_id' => $result['reference_id'],
                'last_four' => $result['last_four'],
            ]);
        }

        $request->validate([
            'aadhaar_number' => ['required', 'string', 'size:12'],
        ]);

        $number = preg_replace('/\s+/', '', (string) $request->input('aadhaar_number'));

        $duplicate = Employee::where('aadhaar_number', $number)
            ->where('id', '!=', $employee->id)
            ->exists();

        if ($duplicate) {
            return response()->json([
                'success' => false,
                'message' => 'This Aadhaar number is already assigned to another employee.',
            ], 422);
        }

        $result = app(AadhaarVerificationService::class)->verify($number);
        if (!$result['verified']) {
            return response()->json([
                'success' => false,
                'message' => $result['message'],
                'data' => [
                    'provider' => $result['provider'],
                ],
            ], 422);
        }

        $employee->update([
            'aadhaar_number' => $number,
            'aadhaar_verified_at' => now(),
        ]);

        $employee->load(['department', 'designation', 'manager', 'user']);

        return $this->success($result['message'], [
            'employee' => new EmployeeResource($employee),
            'name' => $result['name'],
            'provider' => $result['provider'],
            'reference_id' => $result['reference_id'],
        ]);
    }
}
