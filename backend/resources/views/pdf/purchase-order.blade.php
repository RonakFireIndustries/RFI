<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Purchase Order {{ $order->po_number }}</title>
    <style>
        @page { margin: 14mm 10mm; }
        body { font-family: 'DejaVu Sans', Arial, sans-serif; font-size: 10px; color: #333; margin: 0; padding: 0; line-height: 1.5; }
        .po-box { max-width: 190mm; margin: 0 auto; padding: 10px 15px; }
        .header-table { width: 100%; border-bottom: 2px solid #2563eb; padding-bottom: 12px; margin-bottom: 14px; }
        .company-name { font-size: 19px; font-weight: bold; color: #2563eb; }
        .company-details { font-size: 9px; color: #555; margin-top: 3px; }
        .po-title { font-size: 26px; font-weight: bold; color: #e5e7eb; letter-spacing: 3px; text-transform: uppercase; text-align: right; }
        .po-meta { text-align: right; font-size: 9px; color: #555; margin-top: 5px; }
        .po-meta strong { color: #333; }
        .status-badge { display: inline-block; padding: 2px 9px; border-radius: 9px; font-size: 9px; font-weight: bold; background: #dbeafe; color: #1e40af; }
        .section-title { font-size: 8px; font-weight: bold; color: #9ca3af; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 4px; }
        .party-table { width: 100%; margin-bottom: 16px; }
        .party-table td { vertical-align: top; width: 50%; }
        .party-name { font-size: 12px; font-weight: bold; color: #111; }
        .party-detail { font-size: 9px; color: #555; margin-top: 2px; }
        .gst-badge { display: inline-block; background: #f3f4f6; padding: 2px 7px; border-radius: 3px; font-size: 8px; font-weight: bold; color: #374151; margin-top: 4px; }
        .items-table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
        .items-table th { background: #f9fafb; border-top: 1px solid #e5e7eb; border-bottom: 1px solid #e5e7eb; padding: 7px 5px; font-size: 8px; font-weight: bold; color: #6b7280; text-transform: uppercase; letter-spacing: 0.4px; text-align: left; }
        .items-table th.right { text-align: right; }
        .items-table th.center { text-align: center; }
        .items-table td { padding: 6px 5px; border-bottom: 1px solid #f3f4f6; font-size: 9px; }
        .items-table td.right { text-align: right; }
        .items-table td.center { text-align: center; }
        .items-table tr:last-child td { border-bottom: 1px solid #e5e7eb; }
        .item-desc { font-weight: 600; color: #111; }
        .item-sku { font-size: 8px; color: #9ca3af; }
        .totals-wrapper { width: 100%; margin-bottom: 16px; }
        .totals-left { float: left; width: 52%; }
        .totals-right { float: right; width: 44%; }
        .totals-table { width: 100%; }
        .totals-table td { padding: 3px 0; text-align: right; font-size: 10px; }
        .totals-table td.label { text-align: left; color: #6b7280; }
        .totals-table .grand-total td { font-weight: bold; font-size: 13px; color: #2563eb; border-top: 2px solid #2563eb; padding-top: 6px; }
        .notes-section { font-size: 9px; color: #6b7280; margin-bottom: 10px; }
        .notes-section strong { color: #374151; }
        .bank-details { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 4px; padding: 9px; margin-bottom: 12px; width: 55%; }
        .bank-details h4 { margin: 0 0 5px 0; font-size: 8px; text-transform: uppercase; letter-spacing: 1px; color: #6b7280; }
        .bank-details p { margin: 2px 0; font-size: 9px; color: #374151; }
        .signature-section { margin-top: 26px; padding-top: 12px; border-top: 1px solid #e5e7eb; }
        .signature-line { margin-top: 34px; width: 180px; border-top: 1px solid #333; }
        .footer { margin-top: 16px; padding-top: 8px; border-top: 1px solid #e5e7eb; text-align: center; font-size: 8px; color: #9ca3af; }
        .clear { clear: both; }
    </style>
</head>
<body>
    <div class="po-box">
        <table class="header-table">
            <tr>
                <td style="width: 60%;">
                    <div class="company-name">{{ $company->company_name ?? 'RFI Global ERP' }}</div>
                    @if($company && $company->address)
                        <div class="company-details">{{ $company->address }}</div>
                    @endif
                    @if($company && $company->gst_number)
                        <div class="company-details">GST: {{ $company->gst_number }}</div>
                    @endif
                    @if($company && ($company->contact_email || $company->contact_phone))
                        <div class="company-details">{{ $company->contact_email }} @if($company->contact_phone) | {{ $company->contact_phone }} @endif</div>
                    @endif
                    @if($company && $company->website)
                        <div class="company-details">{{ $company->website }}</div>
                    @endif
                </td>
                <td style="width: 40%;">
                    <div class="po-title">Purchase Order</div>
                    <div class="po-meta">
                        <strong>#{{ $order->po_number }}</strong><br>
                        Date: {{ $order->created_at?->format('d M, Y') }}<br>
                        Status: <span class="status-badge">{{ $order->status }}</span>
                    </div>
                </td>
            </tr>
        </table>

        <table class="party-table">
            <tr>
                <td>
                    <div class="section-title">Supplier</div>
                    <div class="party-name">{{ $supplier->name ?? 'N/A' }}</div>
                    @if($supplier && $supplier->address)
                        <div class="party-detail">{{ $supplier->address }}</div>
                    @endif
                    @if($supplier && $supplier->email)
                        <div class="party-detail">{{ $supplier->email }}</div>
                    @endif
                    @if($supplier && $supplier->phone)
                        <div class="party-detail">{{ $supplier->phone }}</div>
                    @endif
                    @if($supplier && $supplier->gst_number)
                        <div class="gst-badge">GSTIN: {{ $supplier->gst_number }}</div>
                    @endif
                </td>
                <td>
                    <div class="section-title">Drop-off Site / Customer</div>
                    <div class="party-name">{{ $site->name ?? 'N/A' }}</div>
                    @if($site && $site->client_details)
                        <div class="party-detail">{{ $site->client_details }}</div>
                    @endif
                    @if($site && ($site->address || $site->city || $site->state || $site->pincode))
                        <div class="party-detail">{{ collect([$site->address, $site->city, $site->state, $site->pincode, $site->country])->filter()->implode(', ') }}</div>
                    @endif
                    @if($site && $site->contact_person)
                        <div class="party-detail">Contact: {{ $site->contact_person }}</div>
                    @endif
                    @if($site && $site->phone)
                        <div class="party-detail">{{ $site->phone }}</div>
                    @endif
                    @if($site && $site->email)
                        <div class="party-detail">{{ $site->email }}</div>
                    @endif
                    @if($site && $site->code)
                        <div class="gst-badge">Site Code: {{ $site->code }}</div>
                    @endif
                </td>
            </tr>
        </table>

        <table class="items-table">
            <thead>
                <tr>
                    <th style="width: 4%;">#</th>
                    <th style="width: 36%;">Description</th>
                    <th style="width: 11%;" class="center">HSN</th>
                    <th style="width: 8%;" class="center">Qty</th>
                    <th style="width: 12%;" class="right">Unit Cost</th>
                    <th style="width: 8%;" class="center">GST %</th>
                    <th style="width: 13%;" class="right">Amount</th>
                </tr>
            </thead>
            <tbody>
                @forelse($items as $index => $item)
                    <tr>
                        <td>{{ $index + 1 }}</td>
                        <td>
                            <span class="item-desc">{{ $item->product->name ?? $item->custom_product_name ?? 'Item' }}</span>
                            @if($item->product && $item->product->sku)
                                <br><span class="item-sku">{{ $item->product->sku }}</span>
                            @endif
                        </td>
                        <td class="center">{{ $item->hsn_code ?? ($item->product->hsn_code ?? '-') }}</td>
                        <td class="center">{{ $item->quantity }}</td>
                        <td class="right">₹{{ number_format((float) $item->unit_cost, 2) }}</td>
                        <td class="center">{{ number_format((float) $item->gst_rate, 2) }}%</td>
                        <td class="right">₹{{ number_format((float) $item->total, 2) }}</td>
                    </tr>
                @empty
                    <tr>
                        <td colspan="7" style="text-align: center; color: #9ca3af; padding: 18px;">No line items found</td>
                    </tr>
                @endforelse
            </tbody>
        </table>

        <div class="totals-wrapper">
            <div class="totals-left">
                @if($order->terms_conditions)
                    <div class="notes-section"><strong>Terms &amp; Conditions:</strong><br>{{ $order->terms_conditions }}</div>
                @endif
                @if($order->notes)
                    <div class="notes-section"><strong>Notes:</strong><br>{{ $order->notes }}</div>
                @endif
            </div>
            <div class="totals-right">
                <table class="totals-table">
                    <tr>
                        <td class="label">Sub Total</td>
                        <td>₹{{ number_format($subtotal, 2) }}</td>
                    </tr>
                    @if($cgst > 0)
                        <tr>
                            <td class="label">CGST</td>
                            <td>₹{{ number_format($cgst, 2) }}</td>
                        </tr>
                        <tr>
                            <td class="label">SGST</td>
                            <td>₹{{ number_format($sgst, 2) }}</td>
                        </tr>
                    @endif
                    @if($igst > 0)
                        <tr>
                            <td class="label">IGST</td>
                            <td>₹{{ number_format($igst, 2) }}</td>
                        </tr>
                    @endif
                    @if($shipping_cost > 0)
                        <tr>
                            <td class="label">Shipping Cost</td>
                            <td>₹{{ number_format($shipping_cost, 2) }}</td>
                        </tr>
                    @endif
                    @if($other_cost > 0)
                        <tr>
                            <td class="label">Other Cost @if($order->other_cost_note)({{ $order->other_cost_note }})@endif</td>
                            <td>₹{{ number_format($other_cost, 2) }}</td>
                        </tr>
                    @endif
                    <tr class="grand-total">
                        <td class="label">Grand Total</td>
                        <td>₹{{ number_format($grand_total, 2) }}</td>
                    </tr>
                </table>
            </div>
            <div class="clear"></div>
        </div>

        @if($bank_details)
            <div class="bank-details">
                <h4>Bank Details</h4>
                <p><strong>Bank:</strong> {{ $bank_details['bank_name'] }}</p>
                <p><strong>Account Name:</strong> {{ $bank_details['account_name'] }}</p>
                <p><strong>Account No:</strong> {{ $bank_details['account_number'] }}</p>
                <p><strong>IFSC:</strong> {{ $bank_details['ifsc_code'] }} @if($bank_details['swift_code']) | <strong>SWIFT:</strong> {{ $bank_details['swift_code'] }} @endif</p>
                <p><strong>Branch:</strong> {{ $bank_details['branch'] }}</p>
            </div>
        @endif

        @if($signature)
            <div class="signature-section">
                <table style="width: 100%;">
                    <tr>
                        <td style="width: 50%;">
                            <p style="font-size: 9px; color: #6b7280; margin: 0;">Authorised Signatory</p>
                            @if($signature['signature_url'] && file_exists($signature['signature_url']))
                                <img src="{{ $signature['signature_url'] }}" alt="Signature" style="max-height: 45px; margin-top: 6px;">
                            @endif
                            <div class="signature-line"></div>
                            <p style="font-size: 10px; font-weight: bold; margin: 5px 0 0 0;">{{ $signature['signatory_name'] }}</p>
                        </td>
                        <td style="width: 50%; text-align: right;">
                            <p style="font-size: 9px; color: #6b7280; margin: 0;">For {{ $company->company_name ?? 'RFI Global ERP' }}</p>
                        </td>
                    </tr>
                </table>
            </div>
        @endif

        <div class="footer">
            <p>Generated on {{ $generated_at }} by {{ $generated_by }} | ERP Ref: {{ $order->po_number }}</p>
            <p>This is a computer-generated purchase order and does not require a physical signature.</p>
        </div>
    </div>
</body>
</html>
