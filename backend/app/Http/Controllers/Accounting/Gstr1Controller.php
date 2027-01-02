<?php

namespace App\Http\Controllers\Accounting;

use App\Http\Controllers\Controller;
use App\Services\Gst\Gstr1ExcelWriter;
use App\Services\Gst\Gstr1Service;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * GSTR-1 (outward supplies) reporting.
 *
 * Three endpoints behind `auth:sanctum` + `finance-reports.view`:
 *   GET /gstr1/preview          → normalised preview (wrapped by ApiResponseWrapper)
 *   GET /gstr1/export/excel     → .xlsx download (BinaryFileResponse, untouched by wrapper)
 *   GET /gstr1/export/json      → raw Offline Tool JSON download (plain Response, never wrapped)
 *
 * `exportJson` is blocked with 422 when the seller GSTIN is missing/invalid;
 * `exportExcel` is always allowed (it does not require a valid GSTIN).
 */
class Gstr1Controller extends Controller
{
    public function __construct(protected Gstr1Service $gstr1) {}

    public function preview(Request $request)
    {
        $this->authorize('finance-reports.view');

        $validated = $request->validate([
            'month'            => 'nullable|date_format:Y-m',
            'include_draft'    => 'nullable|boolean',
            'include_legacy'   => 'nullable|boolean',
            'number_source'    => 'nullable|in:voucher_no,reference_no',
        ]);

        return $this->gstr1->build([
            'month'           => $validated['month'] ?? null,
            'include_draft'   => $validated['include_draft'] ?? false,
            'include_legacy'  => $validated['include_legacy'] ?? true,
            'number_source'   => $validated['number_source'] ?? 'voucher_no',
        ]);
    }

    public function exportExcel(Request $request)
    {
        $this->authorize('finance-reports.view');

        $validated = $request->validate([
            'month'            => 'nullable|date_format:Y-m',
            'include_draft'    => 'nullable|boolean',
            'include_legacy'   => 'nullable|boolean',
            'number_source'    => 'nullable|in:voucher_no,reference_no',
        ]);

        $built = $this->gstr1->build([
            'month'           => $validated['month'] ?? null,
            'include_draft'   => $validated['include_draft'] ?? false,
            'include_legacy'  => $validated['include_legacy'] ?? true,
            'number_source'   => $validated['number_source'] ?? 'voucher_no',
        ]);

        $gstin = preg_replace('/[^A-Za-z0-9]/', '', $built['company']['gstin'] ?? '');
        $fp    = $built['fp'] ?? now()->format('mY');
        $name  = $gstin ? "GSTR1_{$gstin}_{$fp}.xlsx" : "GSTR1_{$fp}.xlsx";

        $tmp = tempnam(sys_get_temp_dir(), 'gstr1_xlsx_') . '.xlsx';
        (new Gstr1ExcelWriter())->writeToFile($built['excel'], $tmp);

        return response()->download($tmp, $name, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend(true);
    }

    public function exportJson(Request $request)
    {
        $this->authorize('finance-reports.view');

        $validated = $request->validate([
            'month'            => 'nullable|date_format:Y-m',
            'include_draft'    => 'nullable|boolean',
            'include_legacy'   => 'nullable|boolean',
            'number_source'    => 'nullable|in:voucher_no,reference_no',
        ]);

        $built = $this->gstr1->build([
            'month'           => $validated['month'] ?? null,
            'include_draft'   => $validated['include_draft'] ?? false,
            'include_legacy'  => $validated['include_legacy'] ?? true,
            'number_source'   => $validated['number_source'] ?? 'voucher_no',
        ]);

        // JSON upload requires a valid seller GSTIN.
        if (! ($built['is_valid_for_upload'] ?? false)) {
            throw ValidationException::withMessages([
                'gst_number' => 'Seller GSTIN is missing or invalid. Set it in Company Settings before downloading the GSTR-1 JSON.',
            ]);
        }

        $gstin = preg_replace('/[^A-Za-z0-9]/', '', $built['company']['gstin'] ?? '');
        $fp    = $built['fp'] ?? now()->format('mY');
        $name  = $gstin ? "GSTR1_{$gstin}_{$fp}.json" : "GSTR1_{$fp}.json";

        $json = json_encode($built['json'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json === false) {
            throw ValidationException::withMessages(['json' => 'Failed to encode GSTR-1 JSON.']);
        }

        return response($json, 200, [
            'Content-Type'        => 'application/json',
            'Content-Disposition' => 'attachment; filename="' . $name . '"',
        ]);
    }
}
