<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StoreLeaveRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'employee_id' => 'required|exists:employees,id',
            'leave_type_id' => 'required|exists:leave_types,id',
            'start_date' => 'required|date',
            'end_date' => 'required|date|after_or_equal:start_date',
            'is_half_day' => 'boolean',
            'reason' => 'required|string',
            'attachment' => 'nullable|file|max:5120|mimes:jpg,jpeg,png,webp,pdf',
            'attachment_path' => 'nullable|string',
            'status' => 'nullable|in:Draft,Submitted',
        ];
    }
}
