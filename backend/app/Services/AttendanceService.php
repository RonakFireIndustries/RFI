<?php

namespace App\Services;

use App\Models\Attendance;
use App\Models\Employee;
use App\Models\Holiday;
use App\Models\Site;
use App\Models\Shift;
use Illuminate\Pagination\LengthAwarePaginator;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class AttendanceService
{
    protected GeoLocationService $geoLocation;
    protected EmployeeSiteAssignmentService $assignmentService;

    public function __construct(GeoLocationService $geoLocation, EmployeeSiteAssignmentService $assignmentService)
    {
        $this->geoLocation = $geoLocation;
        $this->assignmentService = $assignmentService;
    }

    public function getAttendances(array $filters = [], int $perPage = 15): LengthAwarePaginator
    {
        $query = Attendance::with(['employee', 'site', 'checkoutSite', 'shift']);

        if (!empty($filters['employee_id'])) {
            $query->where('employee_id', $filters['employee_id']);
        }

        if (!empty($filters['date'])) {
            $query->whereDate('date', $filters['date']);
        }

        if (!empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        if (!empty($filters['site_id'])) {
            $query->where('site_id', $filters['site_id']);
        }

        if (!empty($filters['shift_id'])) {
            $query->where('shift_id', $filters['shift_id']);
        }

        if (!empty($filters['department_id'])) {
            $query->whereHas('employee', function ($q) use ($filters) {
                $q->where('department_id', $filters['department_id']);
            });
        }

        if (!empty($filters['start_date']) && !empty($filters['end_date'])) {
            $query->whereBetween('date', [$filters['start_date'], $filters['end_date']]);
        }

        if (!empty($filters['location_verified'])) {
            $query->where('location_verified', $filters['location_verified']);
        }

        return $query->orderBy('date', 'desc')->paginate($perPage);
    }

    public function createAttendance(array $data): Attendance
    {
        if (!empty($data['check_in']) && !empty($data['check_out'])) {
            $this->calculateHours($data);
        }

        return Attendance::create($data);
    }

    public function updateAttendance(Attendance $attendance, array $data): Attendance
    {
        $checkIn = $data['check_in'] ?? $attendance->check_in;
        $checkOut = $data['check_out'] ?? $attendance->check_out;

        if ($checkIn && $checkOut) {
            $data['check_in'] = $checkIn;
            $data['check_out'] = $checkOut;
            $this->calculateHours($data);
        } elseif (array_key_exists('check_out', $data) && $data['check_out'] === null) {
            // Clearing checkout: reset computed hours.
            $data['working_hours'] = null;
            $data['overtime_hours'] = 0;
            $data['overtime'] = false;
        }

        // Recompute late/early status when check-in changes, unless the caller explicitly set status.
        $statusExplicit = array_key_exists('status', $data) && $data['status'] !== null && $data['status'] !== '';
        if (!$statusExplicit && (array_key_exists('check_in', $data) || array_key_exists('date', $data))) {
            $this->recalculateLateStatus($attendance, $data, $checkIn);
        }

        // A human-supplied check-out supersedes an auto-generated one.
        if (array_key_exists('check_out', $data) && $data['check_out'] !== null && $attendance->is_auto_checkout) {
            $data['is_auto_checkout'] = false;
            if (!array_key_exists('remarks', $data)) {
                $data['remarks'] = $this->withoutAutoCheckoutRemark($attendance->remarks);
            }
        }

        $attendance->update($data);
        return $attendance->fresh(['employee', 'site', 'checkoutSite', 'shift']);
    }

    /**
     * Recompute is_late / late_minutes / status from check-in vs shift start.
     * Used by manual corrections so edited times don't leave stale "Late" flags.
     */
    protected function recalculateLateStatus(Attendance $attendance, array &$data, $checkIn): void
    {
        if (!$checkIn) {
            return;
        }

        $attendance->loadMissing('employee.employeeShifts', 'shift');
        $shift = $attendance->shift;
        if (!$shift && $attendance->employee) {
            $employeeShift = $attendance->employee->employeeShifts()->first();
            if ($employeeShift) {
                $shift = Shift::find($employeeShift->shift_id);
            }
        }
        if (!$shift) {
            $shift = Shift::where('status', 'Active')->first();
        }
        if (!$shift || !$shift->start_time) {
            return;
        }

        $checkInCarbon = Carbon::parse($checkIn);
        $dateStr = $data['date'] ?? ($attendance->date ? Carbon::parse($attendance->date)->toDateString() : $checkInCarbon->toDateString());
        $shiftStart = Carbon::parse($dateStr . ' ' . $shift->start_time);
        $lateThreshold = $shift->late_threshold ?? 0;
        $lateEnd = $shiftStart->copy()->addMinutes($lateThreshold);

        $isLate = $lateThreshold > 0 && $checkInCarbon->greaterThan($lateEnd);
        $data['is_late'] = $isLate;
        $data['late_minutes'] = $isLate ? (int) round($checkInCarbon->diffInMinutes($shiftStart)) : null;
        $data['status'] = $isLate ? 'Late' : 'Present';

        // Guard: never persist a negative "late" value.
        if (($data['late_minutes'] ?? 0) < 0) {
            $data['is_late'] = false;
            $data['late_minutes'] = null;
            $data['status'] = 'Present';
        }
    }

    /**
     * Strip the auto check-out note from a remarks string, returning null when
     * nothing else remains.
     */
    protected function withoutAutoCheckoutRemark(?string $remarks): ?string
    {
        $cleaned = trim(str_replace(Attendance::AUTO_CHECKOUT_REMARK, '', (string) $remarks), " |");

        return $cleaned === '' ? null : $cleaned;
    }

    public function deleteAttendance(Attendance $attendance): void
    {
        $attendance->delete();
    }

    public function processCheckIn(array $data, Employee $employee, Site $site): array
    {
        $today = Carbon::today()->toDateString();
        $now = Carbon::now();

        $existing = Attendance::where('employee_id', $employee->id)
            ->where('date', $today)
            ->first();

        if ($existing && $existing->check_in) {
            return [
                'success' => false,
                'message' => 'Already checked in today',
                'status' => 400,
            ];
        }

        $distance = $this->geoLocation->calculateDistance(
            $site->latitude,
            $site->longitude,
            $data['latitude'],
            $data['longitude']
        );

        $allowedRadius = $site->allowed_radius ?? 100;
        $accuracy = $data['accuracy'] ?? null;

        // Location is never a hard block: check-in is allowed from any location.
        // The nearest site is marked and distance/verification are recorded.
        $locationVerified = $this->geoLocation->isWithinRadius($distance, $allowedRadius);

        // Detect late check-in based on shift
        $isLate = false;
        $lateMinutes = null;
        $status = 'Present';

        $shiftId = $data['shift_id'] ?? null;
        if (!$shiftId && $employee) {
            $employeeShift = $employee->employeeShifts()->first();
            if ($employeeShift) {
                $shiftId = $employeeShift->shift_id;
            }
        }
        $shift = $shiftId ? Shift::find($shiftId) : Shift::where('status', 'Active')->first();

        if ($shift && $shift->start_time) {
            $shiftStart = Carbon::parse($today . ' ' . $shift->start_time);
            $gracePeriod = $shift->grace_period ?? 0;
            $lateThreshold = $shift->late_threshold ?? 0;

            $graceEnd = $shiftStart->copy()->addMinutes($gracePeriod);
            $lateEnd = $shiftStart->copy()->addMinutes($lateThreshold);

            if ($now->greaterThan($lateEnd) && $lateThreshold > 0) {
                $isLate = true;
                $lateMinutes = (int) round($now->diffInMinutes($shiftStart));
                $status = 'Late';
            }

            // Never store a negative "late" value (can happen with bad shift config/time drift).
            if ($lateMinutes !== null && $lateMinutes < 0) {
                $isLate = false;
                $lateMinutes = null;
                $status = 'Present';
            }
        }

        $attendanceData = [
            'employee_id' => $employee->id,
            'site_id' => $site->id,
            'date' => $today,
            'check_in' => $now,
            'status' => $status,
            'is_late' => $isLate,
            'late_minutes' => $lateMinutes,
            'checkin_latitude' => $data['latitude'],
            'checkin_longitude' => $data['longitude'],
            'checkin_distance' => round($distance, 2),
            'location_verified' => $locationVerified,
            'accuracy' => $accuracy,
            'device_info' => $data['device_info'] ?? request()->userAgent(),
            'browser_info' => request()->header('User-Agent'),
            'ip_address' => request()->ip(),
        ];

        if (!empty($data['shift_id'])) {
            $attendanceData['shift_id'] = $data['shift_id'];
        } elseif ($shift) {
            $attendanceData['shift_id'] = $shift->id;
        } elseif ($shiftId) {
            $attendanceData['shift_id'] = $shiftId;
        }

        $attendance = Attendance::create($attendanceData);

        $message = 'Checked in successfully';
        if ($isLate) {
            $message .= ' (Late by ' . $lateMinutes . ' minutes)';
        }
        $message .= ' at nearest site ' . $site->name . ' (' . round($distance) . 'm away).';

        return [
            'success' => true,
            'message' => $message,
            'data' => [
                'attendance' => $attendance->fresh(['site', 'checkoutSite']),
                'site' => [
                    'id' => $site->id,
                    'name' => $site->name,
                ],
                'distance' => round($distance, 2),
                'allowed_radius' => $allowedRadius,
                'location_verified' => $locationVerified,
                'is_late' => $isLate,
                'late_minutes' => $lateMinutes,
            ],
            'status' => 200,
        ];
    }

    /**
     * Check out from wherever the employee currently is.
     *
     * Unlike check-in, checkout is not restricted to an assigned site. The
     * nearest active site is resolved from the submitted coordinates, its
     * distance is stored on the attendance record, and checkout is never
     * blocked because the employee is outside a radius.
     */
    public function processCheckOut(array $data, Employee $employee): array
    {
        $today = Carbon::today()->toDateString();
        $now = Carbon::now();

        $attendance = Attendance::where('employee_id', $employee->id)
            ->where('date', $today)
            ->first();

        if (!$attendance || !$attendance->check_in) {
            return [
                'success' => false,
                'message' => 'Must check in first',
                'status' => 400,
            ];
        }

        if ($attendance->check_out && !$attendance->is_auto_checkout) {
            return [
                'success' => false,
                'message' => 'Already checked out today',
                'status' => 400,
            ];
        }

        $nearest = $this->findNearestActiveSite(
            (float) $data['latitude'],
            (float) $data['longitude']
        );

        $site = $nearest['site'] ?? null;
        $distance = $nearest['distance'] ?? null;
        $allowedRadius = $site?->allowed_radius ?? 100;
        $locationVerified = $distance !== null
            && $this->geoLocation->isWithinRadius($distance, $allowedRadius);

        $remarks = $attendance->is_auto_checkout
            ? $this->withoutAutoCheckoutRemark($attendance->remarks)
            : $attendance->remarks;

        $updateData = [
            'check_out' => $now,
            'is_auto_checkout' => false,
            'remarks' => $remarks,
            'checkout_site_id' => $site?->id,
            'checkout_latitude' => $data['latitude'],
            'checkout_longitude' => $data['longitude'],
            'checkout_distance' => $distance !== null ? round($distance, 2) : null,
            'location_verified' => $locationVerified,
            'device_info' => $data['device_info'] ?? request()->userAgent(),
            'browser_info' => request()->header('User-Agent'),
        ];

        $this->updateAttendance($attendance, $updateData);

        $message = 'Checked out successfully';
        if ($site) {
            $message .= ' near ' . $site->name . ' (' . round($distance) . 'm away).';
        } else {
            $message .= '. No active site has GPS coordinates to measure distance.';
        }

        return [
            'success' => true,
            'message' => $message,
            'data' => [
                'attendance' => $attendance->fresh(['site', 'checkoutSite']),
                'checkout_site' => $site ? [
                    'id' => $site->id,
                    'name' => $site->name,
                    'code' => $site->code,
                    'address' => $site->address,
                    'allowed_radius' => $site->allowed_radius,
                ] : null,
                'checkout_distance' => $distance !== null ? round($distance, 2) : null,
                'allowed_radius' => $allowedRadius,
                'location_verified' => $locationVerified,
            ],
            'status' => 200,
        ];
    }

    /**
     * Resolve the closest active site for the supplied coordinates.
     *
     * @return array{site: Site, distance: float}|null
     */
    public function findNearestActiveSite(float $latitude, float $longitude): ?array
    {
        $sites = Site::query()
            ->where('status', 'Active')
            ->whereNotNull('latitude')
            ->whereNotNull('longitude')
            ->get();

        return $this->geoLocation->nearestSite($latitude, $longitude, $sites);
    }

    /**
     * Checkout only needs an active employee account; site assignment is not
     * required because the nearest site is resolved from GPS coordinates.
     */
    public function validateCheckOutPrerequisites(Employee $employee): array
    {
        if (!$employee->user) {
            return [
                'success' => false,
                'message' => 'Your account is not active. Contact your administrator.',
                'status' => 403,
            ];
        }

        return ['success' => true];
    }

    /**
     * Resolve the site used for a check-in.
     *
     * Prefers the closest of the employee's assigned active sites (so
     * multi-site assignments still map to the right site). If the employee
     * has no usable assigned site, falls back to the nearest active site
     * globally so check-in can be recorded from any location while still
     * marking the nearest site.
     */
    public function validateCheckInPrerequisites(
        Employee $employee,
        ?float $latitude = null,
        ?float $longitude = null
    ): array {
        if (!$employee->user) {
            return [
                'success' => false,
                'message' => 'Your account is not active. Contact your administrator.',
                'status' => 403,
            ];
        }

        if ($latitude !== null && $longitude !== null) {
            $nearest = $this->assignmentService->getNearestAssignedSite($employee, $latitude, $longitude);

            // Fallback: no usable assigned site — mark the nearest active site globally.
            if (!$nearest) {
                $nearest = $this->findNearestActiveSite($latitude, $longitude);
            }

            if (!$nearest) {
                return [
                    'success' => false,
                    'message' => 'No active site with GPS coordinates is configured. Contact your administrator.',
                    'status' => 500,
                ];
            }

            return [
                'success' => true,
                'site' => $nearest['site'],
                'distance' => $nearest['distance'],
            ];
        }

        // Fallback for callers that have no GPS coordinates yet.
        $assignment = $this->assignmentService->getAssignmentsWithUsableSites($employee)->first();

        if ($assignment && $assignment->site) {
            return [
                'success' => true,
                'site' => $assignment->site,
            ];
        }

        $site = Site::query()
            ->where('status', 'Active')
            ->whereNotNull('latitude')
            ->whereNotNull('longitude')
            ->first();

        if ($site) {
            return [
                'success' => true,
                'site' => $site,
            ];
        }

        return [
            'success' => false,
            'message' => 'No active site with GPS coordinates is configured. Contact your administrator.',
            'status' => 500,
        ];
    }

    public function getMonthlyReport(Employee $employee, string $month): array
    {
        $start = Carbon::parse($month . '-01')->startOfMonth();
        $end = $start->copy()->endOfMonth();
        $today = Carbon::today();

        $records = Attendance::with(['site', 'checkoutSite'])
            ->where('employee_id', $employee->id)
            ->whereBetween('date', [$start->toDateString(), $end->toDateString()])
            ->get()
            ->keyBy(fn ($attendance) => Carbon::parse($attendance->date)->toDateString());

        $holidays = Holiday::whereBetween('date', [$start->toDateString(), $end->toDateString()])
            ->active()
            ->pluck('date')
            ->map(fn ($date) => Carbon::parse($date)->toDateString())
            ->toArray();

        $summary = [
            'present' => 0,
            'late' => 0,
            'absent' => 0,
            'leave' => 0,
            'half_day' => 0,
            'holidays' => 0,
            'weekly_off' => 0,
            'working_days' => 0,
            'marked_days' => 0,
            'total_working_hours' => 0,
            'total_overtime_hours' => 0,
        ];

        $days = [];
        $cursor = $start->copy();

        while ($cursor <= $end) {
            $key = $cursor->toDateString();
            $record = $records->get($key);

            $isWeeklyOff = $cursor->dayOfWeek === Carbon::SUNDAY;
            $isHoliday = in_array($key, $holidays, true);
            $isFuture = $cursor->gt($today);

            if (!$isWeeklyOff && !$isHoliday && !$isFuture) {
                $summary['working_days']++;
            }

            if ($record) {
                $raw = strtolower((string) ($record->status ?? 'present'));

                if (str_contains($raw, 'leave')) {
                    $summary['leave']++;
                } elseif (str_contains($raw, 'half')) {
                    $summary['half_day']++;
                } elseif ($raw === 'absent') {
                    $summary['absent']++;
                } elseif ($raw === 'late') {
                    $summary['late']++;
                } else {
                    $summary['present']++;
                }

                $summary['marked_days']++;
                $summary['total_working_hours'] += (float) $record->working_hours;
                $summary['total_overtime_hours'] += (float) $record->overtime_hours;

                $days[] = [
                    'date' => $key,
                    'status' => $record->status ?: 'Present',
                    'check_in' => $record->check_in?->toDateTimeString(),
                    'check_out' => $record->check_out?->toDateTimeString(),
                    'is_auto_checkout' => (bool) $record->is_auto_checkout,
                    'working_hours' => $record->working_hours !== null ? (float) $record->working_hours : null,
                    'overtime_hours' => $record->overtime_hours !== null ? (float) $record->overtime_hours : null,
                    'site' => $record->site?->name,
                    'checkout_site' => $record->checkoutSite?->name,
                    'checkout_distance' => $record->checkout_distance,
                    'location_verified' => (bool) $record->location_verified,
                ];
            } elseif ($isHoliday) {
                $summary['holidays']++;
                $days[] = $this->emptyReportDay($key, 'Holiday');
            } elseif ($isWeeklyOff) {
                $summary['weekly_off']++;
                $days[] = $this->emptyReportDay($key, 'Weekly Off');
            } elseif ($isFuture) {
                $days[] = $this->emptyReportDay($key, 'Upcoming');
            } else {
                $summary['absent']++;
                $days[] = $this->emptyReportDay($key, 'Absent');
            }

            $cursor->addDay();
        }

        $summary['total_working_hours'] = round($summary['total_working_hours'], 2);
        $summary['total_overtime_hours'] = round($summary['total_overtime_hours'], 2);

        $attended = $summary['present'] + $summary['late'] + ($summary['half_day'] * 0.5);
        $summary['attendance_percentage'] = $summary['working_days'] > 0
            ? min(100, (int) round(($attended / $summary['working_days']) * 100))
            : 0;

        return [
            'month' => $start->format('Y-m'),
            'month_label' => $start->format('F Y'),
            'employee' => [
                'id' => $employee->id,
                'name' => $employee->full_name,
                'emp_id' => $employee->emp_id,
            ],
            'days' => $days,
            'summary' => $summary,
        ];
    }

    protected function emptyReportDay(string $date, string $status): array
    {
        return [
            'date' => $date,
            'status' => $status,
            'check_in' => null,
            'check_out' => null,
            'is_auto_checkout' => false,
            'working_hours' => null,
            'overtime_hours' => null,
            'site' => null,
            'location_verified' => false,
        ];
    }

    protected function calculateHours(array &$data): void
    {
        $checkIn = Carbon::parse($data['check_in']);
        $checkOut = Carbon::parse($data['check_out']);

        $diffInHours = $checkIn->diffInMinutes($checkOut) / 60;
        $data['working_hours'] = round($diffInHours, 2);

        if ($data['working_hours'] > 8) {
            $data['overtime_hours'] = $data['working_hours'] - 8;
            $data['overtime'] = true;
        } else {
            $data['overtime_hours'] = 0;
            $data['overtime'] = false;
        }
    }
}
