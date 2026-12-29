<?php

namespace App\Services;

use App\Models\CompanySetting;
use App\Models\PurchaseOrder;
use App\Models\User;
use Barryvdh\DomPDF\Facade\Pdf;

class PurchaseOrderPdfService
{
    public function generate(PurchaseOrder $order)
    {
        $order->load(['items.product', 'supplierLedger', 'site']);
        $company = CompanySetting::first();

        // PurchaseOrder stores the pre-tax line total in total_amount and the
        // aggregate tax in tax_amount; freight / other costs are separate.
        $subtotal = (float) ($order->total_amount ?? 0);
        $tax = (float) ($order->tax_amount ?? 0);
        $shipping = (float) ($order->shipping_cost ?? 0);
        $other = (float) ($order->other_cost ?? 0);
        $gstType = strtolower((string) $order->gst_type);

        $data = [
            'order' => $order,
            'supplier' => $order->supplierLedger,
            'site' => $order->site,
            'items' => $order->items,
            'company' => $company,
            'company_phone' => $company?->contact_phone ?: config('company.contact_phone'),
            // JPEG (white background) so DomPDF can embed it without the GD extension.
            'company_logo' => public_path('company-logo.jpg'),
            'subtotal' => $subtotal,
            'cgst' => $gstType === 'igst' ? 0 : $tax / 2,
            'sgst' => $gstType === 'igst' ? 0 : $tax / 2,
            'igst' => $gstType === 'igst' ? $tax : 0,
            'shipping_cost' => $shipping,
            'other_cost' => $other,
            'grand_total' => $subtotal + $tax + $shipping + $other,
            'bank_details' => $company && $company->bank_name ? [
                'bank_name' => $company->bank_name,
                'account_name' => $company->bank_account_name,
                'account_number' => $company->bank_account_number,
                'ifsc_code' => $company->bank_ifsc_code,
                'swift_code' => $company->bank_swift_code,
                'branch' => $company->bank_branch,
            ] : null,
            'signature' => $company && ($company->signatory_name || $company->signature_image) ? [
                'signatory_name' => $company->signatory_name,
                'signature_url' => $company->signature_image ? public_path('storage/' . $company->signature_image) : null,
            ] : null,
            'generated_at' => now()->format('d M Y, h:i A'),
            'generated_by' => $order->requested_by ? (User::find($order->requested_by)?->name ?? 'System') : 'System',
        ];

        $pdf = Pdf::loadView('pdf.purchase-order', $data);
        $pdf->setPaper('a4', 'portrait');

        return $pdf;
    }
}
