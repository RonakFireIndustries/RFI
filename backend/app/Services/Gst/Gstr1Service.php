<?php

namespace App\Services\Gst;

use App\Models\CompanySetting;
use App\Models\LedgerAccount;
use App\Models\Unit;
use App\Models\Voucher;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;

/**
 * GSTR-1 (outward supplies) builder.
 *
 * Produces, from sales / credit-note / debit-note vouchers (plus legacy
 * unmigrated invoices when enabled):
 *   * a normalised preview the frontend can render,
 *   * a raw GSTR-1 Offline Tool JSON (raw body — never wrapped),
 *   * everything the pure-PHP Excel writer needs (rows + summary cells).
 *
 * The GST Offline Tool workbook layout (sheet order, headers, summary cells,
 * B2CL thresholds, HSN/UQC/POS lists) comes from config/gstr1.php, which was
 * verified against the official V2.2 template and the Tally reference file.
 */
class Gstr1Service
{
    const VAT_TYPES = ['sales', 'credit-note', 'debit-note'];

    public function build(array $options = []): array
    {
        $month       = $options['month'] ?? now()->format('Y-m');
        $includeDraft = (bool) ($options['include_draft'] ?? false);
        $includeLegacy = (bool) ($options['include_legacy'] ?? true);
        $numberSource = in_array($options['number_source'] ?? 'voucher_no', ['voucher_no', 'reference_no'])
            ? $options['number_source']
            : 'voucher_no';

        if (! preg_match('/^\d{4}-\d{2}$/', $month)) {
            throw ValidationException::withMessages(['month' => 'Month must be YYYY-MM.']);
        }
        $startDate = Carbon::parse($month . '-01')->startOfDay();
        $endDate   = Carbon::parse($month . '-01')->endOfMonth();

        // Allow explicit start_date / end_date overrides.
        if (! empty($options['start_date'])) {
            $startDate = Carbon::parse($options['start_date'])->startOfDay();
        }
        if (! empty($options['end_date'])) {
            $endDate = Carbon::parse($options['end_date'])->endOfDay();
        }

        $monthKey   = $startDate->format('Y-m');
        $fp         = $startDate->format('mY');
        $startYmd   = $startDate->format('Y-m-d');
        $endYmd     = $endDate->format('Y-m-d');

        $cutoffMonth   = config('gstr1.b2cl_cutoff_month');      // '2024-08'
        $b2clThreshold = $monthKey >= $cutoffMonth
            ? config('gstr1.b2cl_threshold')                     // 100000
            : config('gstr1.b2cl_threshold_before_cutoff');      // 250000

        $warnings = new WarningCollector();

        /* ----------------------------------------------------------------
         * Seller / company context.
         * ---------------------------------------------------------------- */
        $companySetting = CompanySetting::first();
        $company = $this->buildCompany($companySetting, $warnings);
        $isValidForUpload = (bool) $company['gstin_valid'];
        $sellerPos     = $company['state_code'];
        $sellerState   = $company['state_label'];

        /* Static info warnings (always present). */
        $warnings->add('info', 'excel_exemp_docs_ignored',
            'The Offline Tool Excel import ignores Table 8 (exemp) and Table 13 (docs). '
            . 'Prefer the JSON upload for these tables, or enter them manually after importing Excel. '
            . 'Excel group import also overwrites any data already in the Offline Tool.');
        $warnings->add('info', 'excel_tax_recalc',
            'The Offline Tool recomputes IGST / CGST / SGST from Rate × Taxable Value using your '
            . 'login GSTIN state and each POS. JSON keeps the exact booked taxes.');
        $warnings->add('info', 'hsn_scope',
            'Table 12 HSN is compiled from outward sales invoices only (not credit / debit notes).');

        /* ----------------------------------------------------------------
         * Pull vouchers for the period.
         * ---------------------------------------------------------------- */
        $vouchers = Voucher::with(['party', 'items', 'entries.ledger', 'billAllocations'])
            ->whereIn('voucher_type', self::VAT_TYPES)
            ->whereBetween('voucher_date', [$startYmd, $endYmd])
            ->orderBy('voucher_date')
            ->orderBy('id')
            ->get();

        // Batch UQC lookups: unit ids referenced by items, plus ledger ids for parties.
        $unitIds = [];
        foreach ($vouchers as $v) {
            foreach ($v->items as $item) {
                $uid = (int) ($item->unit_id ?? 0);
                if ($uid) {
                    $unitIds[$uid] = $uid;
                }
            }
        }
        $units = Unit::whereIn('id', array_values($unitIds))->get(['id', 'name', 'code'])->keyBy('id');

        // Product unit_id batch map (guarded — the products table may not exist in tests).
        $productUnitMap = [];
        if (Schema::hasTable('products')) {
            $productIds = [];
            foreach ($vouchers as $v) {
                foreach ($v->items as $item) {
                    $pid = (int) ($item->product_id ?? 0);
                    if ($pid) {
                        $productIds[$pid] = $pid;
                    }
                }
            }
            if ($productIds) {
                $rows = DB::table('products')->whereIn('id', array_values($productIds))->pluck('unit_id', 'id');
                foreach ($rows as $pid => $uid) {
                    $productUnitMap[(int) $pid] = (int) $uid;
                }
            }
        }

        $invoices   = [];   // normalized invoiceRecord list
        $notes      = [];   // credit/debit notes
        $legacyIds  = [];

        foreach ($vouchers as $voucher) {
            $party = $voucher->party;
            $partyType = $party ? $party->party_type : null;
            $partyName = $party ? $party->name : null;
            $partyGstin = $party ? strtoupper(trim((string) ($party->gst_number ?? ''))) : '';
            $partyAddress = $party ? (string) ($party->address ?? '') : '';

            $status = strtolower((string) ($voucher->status ?? 'posted'));
            $isCancelled = in_array($status, ['cancelled', 'cancel']);
            $isDraft = $status === 'draft';

            // Numbering: default voucher_no (legacy invoice_number always).
            $inum = $this->docNumber($voucher, $numberSource, $warnings);
            $dateCarbon = $voucher->voucher_date instanceof Carbon
                ? $voucher->voucher_date
                : Carbon::parse((string) $voucher->voucher_date);
            $dateYmd   = $dateCarbon->format('Y-m-d');
            $idt       = $dateCarbon->format('d-m-Y');

            // POS resolution for the buyer / note party.
            $posResolution = $this->resolvePos($partyGstin, $partyAddress, $sellerPos, $warnings);
            $pos         = $posResolution['pos'];
            $isRegistered = $posResolution['is_registered'];

            // Cross-check gst_type vs resolved POS.
            $gstType = strtolower((string) ($voucher->gst_type ?? ''));
            if ($gstType !== '' && ($pos !== $sellerPos) !== ($gstType === 'inter' || $gstType === 'igst')) {
                $warnings->add('warning', 'gst_type_mismatch',
                    "Voucher {$inum} ({$dateYmd}): GST type '{$gstType}' does not match resolved POS ({$pos} vs seller {$sellerPos}).",
                    [$inum]);
            }

            // Buckets by rate.
            $buckets = $this->buildBuckets($voucher, $pos, $sellerPos, $units, $productUnitMap, $warnings);
            $taxableBuckets = array_filter($buckets, fn($b) => $b['rt'] > 0 && $b['txval'] != 0);

            // Nil-rated value (rt == 0 buckets with positive taxable value).
            $nilTxval = 0.0;
            foreach ($buckets as $b) {
                if ($b['rt'] == 0 && $b['txval'] > 0) {
                    $nilTxval += $b['txval'];
                }
            }

            $val = round((float) $voucher->amount, 2);

            $record = [
                'source'         => 'voucher',
                'id'             => $voucher->id,
                'inum'           => $inum,
                'dateYmd'        => $dateYmd,
                'idt'            => $idt,
                'dateCarbon'     => $dateCarbon,
                'val'            => $val,
                'ctin'           => $partyGstin,
                'is_registered'  => $isRegistered,
                'party_name'     => $partyName,
                'pos'            => $pos,
                'buckets'        => $buckets,
                'taxable_buckets'=> array_values($taxableBuckets),
                'nil_txval'      => round($nilTxval, 2),
                'hsn_lines'      => [], // filled below for sales invoices
            ];

            if ($voucher->voucher_type === 'sales') {
                // HSN lines only from sales invoices (non-cancelled, non-draft unless allowed).
                $includeHsns = ! $isCancelled && ($includeDraft || ! $isDraft);
                if ($includeHsns) {
                    $record['hsn_lines'] = $this->buildHsnLines($voucher, $pos, $sellerPos, $units, $productUnitMap, $warnings);
                }
                $invoices[] = $record;
            } else {
                // Credit/debit notes are outward only when raised against a customer.
                // Supplier credit notes and purchase debit notes are purchase-side documents.
                if ($voucher->voucher_type === 'credit-note' && $partyType !== 'customer') {
                    $warnings->add('warning', 'supplier_credit_note_excluded',
                        "Credit note {$inum} against a supplier is a purchase document — excluded from GSTR-1.",
                        [$inum]);
                    continue;
                }
                if ($voucher->voucher_type === 'debit-note' && $partyType !== 'customer') {
                    $warnings->add('warning', 'purchase_debit_note_excluded',
                        "Debit note {$inum} against a non-customer is a purchase document — excluded from GSTR-1.",
                        [$inum]);
                    continue;
                }
                $notes[] = $record;
            }
        }

        /* ----------------------------------------------------------------
         * Legacy unmigrated invoices.
         * ---------------------------------------------------------------- */
        $legacyRecords = [];
        if ($includeLegacy && Schema::hasTable('invoices')) {
            $legacyRecords = $this->loadLegacyInvoices($startYmd, $endYmd, $includeDraft, $includeLegacy, $sellerPos, $units, $productUnitMap, $warnings, $legacyIds);
        }
        $allInvoices = array_merge($invoices, $legacyRecords);

        // Duplicate document-number check (non-cancelled included invoices).
        $seenInums = [];
        foreach ($allInvoices as $rec) {
            if ($rec['source'] === 'voucher') {
                $v = Voucher::find($rec['id']);
                if ($v && in_array(strtolower((string) ($v->status ?? 'posted')), ['cancelled', 'cancel', 'draft'])) {
                    continue;
                }
            }
            $key = $rec['inum'];
            if (isset($seenInums[$key])) {
                $warnings->add('warning', 'duplicate_doc_number',
                    "Duplicate document number '{$key}' appears on more than one included outward document.",
                    [$key]);
            } else {
                $seenInums[$key] = true;
            }
        }

        /* ----------------------------------------------------------------
         * Preload note linked-originals (from bill allocations).
         * ---------------------------------------------------------------- */
        $originals = $this->preloadOriginals($notes, $allInvoices, $warnings);

        /* ----------------------------------------------------------------
         * Classify invoices: b2b / b2cl / b2cs / nil / docs.
         * ---------------------------------------------------------------- */
        $b2bGroups     = [];   // ctin => [inv => [...]]
        $b2clGroups    = [];   // pos => [inv => [...]]
        $b2csRows      = [];   // (sply_ty, pos, rt) => aggregated
        $nilAmounts    = [];   // sply_ty => nil_amt
        $docsPool      = [];   // {doc_num, number, cancelled}
        $sectionTotals = [
            'b2b'   => ['taxable_value'=>0.0,'igst'=>0.0,'cgst'=>0.0,'sgst'=>0.0,'tax_total'=>0.0,'cess'=>0.0,'document_value'=>0.0],
            'b2cl'  => ['taxable_value'=>0.0,'igst'=>0.0,'cgst'=>0.0,'sgst'=>0.0,'tax_total'=>0.0,'cess'=>0.0,'document_value'=>0.0],
            'b2cs'  => ['taxable_value'=>0.0,'igst'=>0.0,'cgst'=>0.0,'sgst'=>0.0,'tax_total'=>0.0,'cess'=>0.0,'document_value'=>0.0],
            'cdnr'  => ['taxable_value'=>0.0,'igst'=>0.0,'cgst'=>0.0,'sgst'=>0.0,'tax_total'=>0.0,'cess'=>0.0,'document_value'=>0.0],
            'cdnur' => ['taxable_value'=>0.0,'igst'=>0.0,'cgst'=>0.0,'sgst'=>0.0,'tax_total'=>0.0,'cess'=>0.0,'document_value'=>0.0],
            'nil'   => ['taxable_value'=>0.0,'igst'=>0.0,'cgst'=>0.0,'sgst'=>0.0,'tax_total'=>0.0,'cess'=>0.0,'document_value'=>0.0],
            'hsn_b2b'  => ['taxable_value'=>0.0,'igst'=>0.0,'cgst'=>0.0,'sgst'=>0.0,'tax_total'=>0.0,'cess'=>0.0,'document_value'=>0.0],
            'hsn_b2c'  => ['taxable_value'=>0.0,'igst'=>0.0,'cgst'=>0.0,'sgst'=>0.0,'tax_total'=>0.0,'cess'=>0.0,'document_value'=>0.0],
            'docs'   => ['taxable_value'=>0.0,'igst'=>0.0,'cgst'=>0.0,'sgst'=>0.0,'tax_total'=>0.0,'cess'=>0.0,'document_value'=>0.0],
        ];

        $grandTotals = ['taxable_value'=>0.0,'igst'=>0.0,'cgst'=>0.0,'sgst'=>0.0,'tax_total'=>0.0,'cess'=>0.0,'nil_rated_value'=>0.0,'notes_value'=>0.0,'docs_net_issued'=>0,'docs_cancelled'=>0,'invoice_count'=>0,'warning_count'=>0,'error_count'=>0];

        foreach ($allInvoices as $rec) {
            $isCancelled = $this->isRecordCancelled($rec);
            $isDraft = $this->isRecordDraft($rec);

            // docs pool: all outward sales invoices (incl. cancelled), customer CN/DN.
            if ($rec['source'] === 'voucher' || $rec['source'] === 'legacy') {
                if (! $isDraft || $includeDraft) {
                    $docsPool[] = [
                        'doc_num'   => 1,
                        'number'    => $rec['inum'],
                        'cancelled' => $isCancelled,
                    ];
                }
            }

            // B2B / B2CL / B2CS classification (only included, non-draft unless allowed).
            if ($isDraft && ! $includeDraft) {
                continue;
            }

            $grandTotals['invoice_count']++;
            $grandTotals['taxable_value'] = round($grandTotals['taxable_value'] + $rec['val'], 2);
            $grandTotals['nil_rated_value'] = round($grandTotals['nil_rated_value'] + $rec['nil_txval'], 2);

            $taxableBuckets = $rec['taxable_buckets'];
            $sellerPosKey   = $sellerPos;

            // Nil-rated: rt==0 buckets with positive txval → Table 8.
            if ($rec['nil_txval'] > 0) {
                $splyTy = ($rec['pos'] === $sellerPosKey ? 'INTRA' : 'INTR')
                    . ($rec['is_registered'] ? 'B2B' : 'B2C');
                $nilAmounts[$splyTy] = round(($nilAmounts[$splyTy] ?? 0.0) + $rec['nil_txval'], 2);
            }

            if ($rec['is_registered'] && ! empty($taxableBuckets)) {
                // B2B — group by ctin.
                $ctin = $rec['ctin'];
                if (! isset($b2bGroups[$ctin])) {
                    $b2bGroups[$ctin] = [];
                }
                $b2bGroups[$ctin][] = $this->invoiceToJsonInv($rec, $warnings);
                foreach ($taxableBuckets as $b) {
                    $sectionTotals['b2b']['taxable_value'] = round($sectionTotals['b2b']['taxable_value'] + $b['txval'], 2);
                    $sectionTotals['b2b']['igst']     = round($sectionTotals['b2b']['igst'] + $b['iamt'], 2);
                    $sectionTotals['b2b']['cgst']     = round($sectionTotals['b2b']['cgst'] + $b['camt'], 2);
                    $sectionTotals['b2b']['sgst']     = round($sectionTotals['b2b']['sgst'] + $b['samt'], 2);
                    $sectionTotals['b2b']['tax_total']= round($sectionTotals['b2b']['tax_total'] + $b['iamt'] + $b['camt'] + $b['samt'], 2);
                    $sectionTotals['b2b']['cess']     = round($sectionTotals['b2b']['cess'] + $b['csamt'], 2);
                    $sectionTotals['b2b']['document_value'] = round($sectionTotals['b2b']['document_value'] + $rec['val'], 2);
                }
            } elseif (! $rec['is_registered'] && $rec['pos'] !== $sellerPosKey && $rec['val'] > $b2clThreshold && ! empty($taxableBuckets)) {
                // B2CL — unregistered, inter-state, above threshold — group by pos.
                $posKey = $rec['pos'];
                if (! isset($b2clGroups[$posKey])) {
                    $b2clGroups[$posKey] = [];
                }
                $b2clGroups[$posKey][] = $this->invoiceToJsonInvB2cl($rec);
                foreach ($taxableBuckets as $b) {
                    $sectionTotals['b2cl']['taxable_value'] = round($sectionTotals['b2cl']['taxable_value'] + $b['txval'], 2);
                    $sectionTotals['b2cl']['igst']     = round($sectionTotals['b2cl']['igst'] + $b['iamt'], 2);
                    $sectionTotals['b2cl']['cgst']     = round($sectionTotals['b2cl']['cgst'] + $b['camt'], 2);
                    $sectionTotals['b2cl']['sgst']     = round($sectionTotals['b2cl']['sgst'] + $b['samt'], 2);
                    $sectionTotals['b2cl']['tax_total']= round($sectionTotals['b2cl']['tax_total'] + $b['iamt'] + $b['camt'] + $b['samt'], 2);
                    $sectionTotals['b2cl']['cess']     = round($sectionTotals['b2cl']['cess'] + $b['csamt'], 2);
                    $sectionTotals['b2cl']['document_value'] = round($sectionTotals['b2cl']['document_value'] + $rec['val'], 2);
                }
            } else {
                // B2CS — remaining unregistered invoices — aggregate by (sply_ty, pos, rt).
                foreach ($taxableBuckets as $b) {
                    $splyTy = $rec['pos'] === $sellerPosKey ? 'INTRA' : 'INTER';
                    $key = $splyTy . '|' . $rec['pos'] . '|' . $b['rt'];
                    if (! isset($b2csRows[$key])) {
                        $b2csRows[$key] = [
                            'sply_ty' => $splyTy,
                            'pos'     => $rec['pos'],
                            'rt'      => $b['rt'],
                            'txval'   => 0.0,
                            'iamt'    => 0.0,
                            'camt'    => 0.0,
                            'samt'    => 0.0,
                            'csamt'   => 0.0,
                        ];
                    }
                    $b2csRows[$key]['txval'] = round($b2csRows[$key]['txval'] + $b['txval'], 2);
                    $b2csRows[$key]['iamt']  = round($b2csRows[$key]['iamt'] + $b['iamt'], 2);
                    $b2csRows[$key]['camt']  = round($b2csRows[$key]['camt'] + $b['camt'], 2);
                    $b2csRows[$key]['samt']  = round($b2csRows[$key]['samt'] + $b['samt'], 2);
                    $b2csRows[$key]['csamt'] = round($b2csRows[$key]['csamt'] + $b['csamt'], 2);
                    $sectionTotals['b2cs']['taxable_value'] = round($sectionTotals['b2cs']['taxable_value'] + $b['txval'], 2);
                    $sectionTotals['b2cs']['igst']     = round($sectionTotals['b2cs']['igst'] + $b['iamt'], 2);
                    $sectionTotals['b2cs']['cgst']     = round($sectionTotals['b2cs']['cgst'] + $b['camt'], 2);
                    $sectionTotals['b2cs']['sgst']     = round($sectionTotals['b2cs']['sgst'] + $b['samt'], 2);
                    $sectionTotals['b2cs']['tax_total']= round($sectionTotals['b2cs']['tax_total'] + $b['iamt'] + $b['camt'] + $b['samt'], 2);
                    $sectionTotals['b2cs']['cess']     = round($sectionTotals['b2cs']['cess'] + $b['csamt'], 2);
                    $sectionTotals['b2cs']['document_value'] = round($sectionTotals['b2cs']['document_value'] + $rec['val'], 2);
                }
            }
        }

        /* ----------------------------------------------------------------
         * Notes: CDNR / CDNUR.
         * ---------------------------------------------------------------- */
        $cdnrGroups = [];   // ctin => [nt => [...]]
        $cdnurRows  = [];   // flat list
        $notesValue = 0.0;

        foreach ($notes as $note) {
            $isCancelled = $this->isRecordCancelled($note);
            $isDraft = $this->isRecordDraft($note);
            if ($isDraft && ! $includeDraft) {
                continue;
            }
            $ntty = $note['source'] === 'voucher' && Voucher::find($note['id'])->voucher_type === 'credit-note' ? 'C' : 'D';
            $val  = round(abs((float) $note['val']), 2);
            $notesValue = round($notesValue + $val, 2);

            $orig = $originals[$note['id']] ?? null;
            $hasOrig = $orig !== null;

            // CDNR — registered notes (always emitted when registered & included).
            if ($note['is_registered']) {
                $nt = [
                    'ntty'   => $ntty,
                    'nt_num' => $note['inum'],
                    'nt_dt'  => $note['idt'],
                    'val'    => $val,
                    'pos'    => $note['pos'],
                    'rchrg'  => 'N',
                    'inv_typ'=> 'R',
                    'itms'   => $this->noteItemsToJson($note['buckets'], $warnings),
                ];
                if ($hasOrig && $this->inumValidForJson($orig['inum'] ?? null) && $orig['idt']) {
                    $nt['inum'] = $orig['inum'];
                    $nt['idt']  = $orig['idt'];
                }
                $ctin = $note['ctin'];
                if (! isset($cdnrGroups[$ctin])) {
                    $cdnrGroups[$ctin] = [];
                }
                $cdnrGroups[$ctin][] = $nt;

                foreach ($note['buckets'] as $b) {
                    if ($b['txval'] == 0) {
                        continue;
                    }
                    $sectionTotals['cdnr']['taxable_value'] = round($sectionTotals['cdnr']['taxable_value'] + $b['txval'], 2);
                    $sectionTotals['cdnr']['igst']     = round($sectionTotals['cdnr']['igst'] + $b['iamt'], 2);
                    $sectionTotals['cdnr']['cgst']     = round($sectionTotals['cdnr']['cgst'] + $b['camt'], 2);
                    $sectionTotals['cdnr']['sgst']     = round($sectionTotals['cdnr']['sgst'] + $b['samt'], 2);
                    $sectionTotals['cdnr']['tax_total']= round($sectionTotals['cdnr']['tax_total'] + $b['iamt'] + $b['camt'] + $b['samt'], 2);
                    $sectionTotals['cdnr']['cess']     = round($sectionTotals['cdnr']['cess'] + $b['csamt'], 2);
                }
                $sectionTotals['cdnr']['document_value'] = round($sectionTotals['cdnr']['document_value'] + $val, 2);

                // docs pool: credit note (5) / debit note (4) for registered customer.
                $docsPool[] = [
                    'doc_num'   => $ntty === 'C' ? 5 : 4,
                    'number'    => $note['inum'],
                    'cancelled' => $isCancelled,
                ];
            } else {
                // CDNUR — unregistered notes: only for B2CL-qualifying linked originals.
                $includeCdnur = $hasOrig
                    && ! $orig['is_registered']
                    && $orig['pos'] !== $sellerPos
                    && $orig['val'] > ($orig['dateCarbon'] ? ($orig['dateCarbon']->format('Y-m') >= $cutoffMonth ? config('gstr1.b2cl_threshold') : config('gstr1.b2cl_threshold_before_cutoff')) : $b2clThreshold);

                if ($includeCdnur) {
                    $nt = [
                        'typ'   => 'B2CL',
                        'ntty'  => $ntty,
                        'nt_num'=> $note['inum'],
                        'nt_dt' => $note['idt'],
                        'val'   => $val,
                        'pos'   => $note['pos'],
                        'itms'  => $this->noteItemsToJson($note['buckets'], $warnings),
                    ];
                    $cdnurRows[] = $nt;

                    foreach ($note['buckets'] as $b) {
                        if ($b['txval'] == 0) {
                            continue;
                        }
                        $sectionTotals['cdnur']['taxable_value'] = round($sectionTotals['cdnur']['taxable_value'] + $b['txval'], 2);
                        $sectionTotals['cdnur']['igst']     = round($sectionTotals['cdnur']['igst'] + $b['iamt'], 2);
                        $sectionTotals['cdnur']['cgst']     = round($sectionTotals['cdnur']['cgst'] + $b['camt'], 2);
                        $sectionTotals['cdnur']['sgst']     = round($sectionTotals['cdnur']['sgst'] + $b['samt'], 2);
                        $sectionTotals['cdnur']['tax_total']= round($sectionTotals['cdnur']['tax_total'] + $b['iamt'] + $b['camt'] + $b['samt'], 2);
                        $sectionTotals['cdnur']['cess']     = round($sectionTotals['cdnur']['cess'] + $b['csamt'], 2);
                    }
                    $sectionTotals['cdnur']['document_value'] = round($sectionTotals['cdnur']['document_value'] + $val, 2);

                    // docs pool: credit note (5) / debit note (4) for unregistered customer.
                    $docsPool[] = [
                        'doc_num'   => $ntty === 'C' ? 5 : 4,
                        'number'    => $note['inum'],
                        'cancelled' => $isCancelled,
                    ];
                } else {
                    if ($hasOrig) {
                        $warnings->add('warning', 'cdnur_unlinked_note',
                            "Unregistered credit/debit note {$note['inum']} ({$note['dateYmd']}, {$note['party_name']}, ₹{$val}) "
                            . 'is not linked to an inter-state B2CL-qualifying original invoice and is excluded from Table 9B (unregistered).',
                            [$note['inum'] . ' ' . $note['dateYmd'] . ' ' . $note['party_name'] . ' ₹' . number_format($val, 2)]);
                    } else {
                        $warnings->add('warning', 'cdnur_unlinked_note',
                            "Unregistered credit/debit note {$note['inum']} ({$note['dateYmd']}, {$note['party_name']}, ₹{$val}) has no linked original invoice and is excluded from Table 9B (unregistered).",
                            [$note['inum'] . ' ' . $note['dateYmd'] . ' ' . $note['party_name'] . ' ₹' . number_format($val, 2)]);
                    }
                }
            }
        }

        /* ----------------------------------------------------------------
         * HSN aggregation (sales invoices only).
         * ---------------------------------------------------------------- */
        $hsnB2b = [];  // (hsn_sc, uqc, rt) => aggregated
        $hsnB2c = [];
        foreach ($allInvoices as $rec) {
            if ($rec['source'] !== 'voucher') {
                continue;
            }
            $v = Voucher::find($rec['id']);
            if (! $v || in_array(strtolower((string) ($v->status ?? 'posted')), ['cancelled', 'cancel', 'draft'])) {
                continue;
            }
            if ($rec['source'] === 'voucher' && ($this->isRecordCancelled($rec) || ($this->isRecordDraft($rec) && ! $includeDraft))) {
                continue;
            }
            foreach ($rec['hsn_lines'] as $line) {
                if ($rec['is_registered']) {
                    $target = &$hsnB2b;
                } else {
                    $target = &$hsnB2c;
                }
                $key = $line['hsn_sc'] . '|' . $line['uqc_code'] . '|' . $line['rt'];
                if (! isset($target[$key])) {
                    $target[$key] = [
                        'hsn_sc' => $line['hsn_sc'],
                        'num'    => 0,
                        'desc'   => $line['desc'],
                        'uqc'    => $line['uqc_code'],
                        'qty'    => 0.0,
                        'rt'     => $line['rt'],
                        'txval'  => 0.0,
                        'val'    => 0.0,
                        'iamt'   => 0.0,
                        'camt'   => 0.0,
                        'samt'   => 0.0,
                        'csamt'  => 0.0,
                    ];
                }
                $agg = &$target[$key];
                $agg['num']  = (int) $agg['num'] + 1;
                $agg['qty']  = round($agg['qty'] + $line['qty'], 3);
                $agg['txval']= round($agg['txval'] + $line['txval'], 2);
                $agg['val']  = round($agg['val'] + $line['val'], 2);
                $agg['iamt'] = round($agg['iamt'] + $line['iamt'], 2);
                $agg['camt'] = round($agg['camt'] + $line['camt'], 2);
                $agg['samt'] = round($agg['samt'] + $line['samt'], 2);
                $agg['csamt']= round($agg['csamt'] + $line['csamt'], 2);
                if ($line['desc'] && (! $agg['desc'] || mb_strlen($agg['desc']) < mb_strlen($line['desc']))) {
                    $agg['desc'] = $line['desc'];
                }
                unset($agg);
                if ($rec['is_registered']) {
                    $sectionTotals['hsn_b2b']['taxable_value'] = round($sectionTotals['hsn_b2b']['taxable_value'] + $line['txval'], 2);
                    $sectionTotals['hsn_b2b']['igst']     = round($sectionTotals['hsn_b2b']['igst'] + $line['iamt'], 2);
                    $sectionTotals['hsn_b2b']['cgst']     = round($sectionTotals['hsn_b2b']['cgst'] + $line['camt'], 2);
                    $sectionTotals['hsn_b2b']['sgst']     = round($sectionTotals['hsn_b2b']['sgst'] + $line['samt'], 2);
                    $sectionTotals['hsn_b2b']['cess']     = round($sectionTotals['hsn_b2b']['cess'] + $line['csamt'], 2);
                    $sectionTotals['hsn_b2b']['document_value'] = round($sectionTotals['hsn_b2b']['document_value'] + $line['val'], 2);
                } else {
                    $sectionTotals['hsn_b2c']['taxable_value'] = round($sectionTotals['hsn_b2c']['taxable_value'] + $line['txval'], 2);
                    $sectionTotals['hsn_b2c']['igst']     = round($sectionTotals['hsn_b2c']['igst'] + $line['iamt'], 2);
                    $sectionTotals['hsn_b2c']['cgst']     = round($sectionTotals['hsn_b2c']['cgst'] + $line['camt'], 2);
                    $sectionTotals['hsn_b2c']['sgst']     = round($sectionTotals['hsn_b2c']['sgst'] + $line['samt'], 2);
                    $sectionTotals['hsn_b2c']['cess']     = round($sectionTotals['hsn_b2c']['cess'] + $line['csamt'], 2);
                    $sectionTotals['hsn_b2c']['document_value'] = round($sectionTotals['hsn_b2c']['document_value'] + $line['val'], 2);
                }
            }
        }

        /* ----------------------------------------------------------------
         * Docs / Table 13 series.
         * ---------------------------------------------------------------- */
        $docsRows = $this->buildDocsRows($docsPool, $warnings);
        $docsNetIssued = array_sum(array_column($docsRows, 'net_issue'));
        $docsCancelled = array_sum(array_column($docsRows, 'cancel'));
        $sectionTotals['docs']['docs_net_issued'] = $docsNetIssued;
        $sectionTotals['docs']['docs_cancelled'] = $docsCancelled;
        $grandTotals['docs_net_issued'] = $docsNetIssued;
        $grandTotals['docs_cancelled'] = $docsCancelled;

        /* ----------------------------------------------------------------
         * Assemble JSON (Offline Tool format).
         * ---------------------------------------------------------------- */
        $json = [];

        // Offline Tool envelope fields.
        $json['gstin'] = $company['gstin'];
        $json['fp'] = $fp;
        $json['version'] = 'GST3.2.4';

        // B2B.
        $b2bJson = [];
        ksort($b2bGroups);
        foreach ($b2bGroups as $ctin => $invs) {
            usort($invs, fn($a, $b) => $a['idt'] <=> $b['idt'] ?: strcmp($a['inum'], $b['inum']));
            $b2bJson[] = ['ctin' => $ctin, 'inv' => array_values($invs)];
        }
        if ($b2bJson) {
            $json['b2b'] = $b2bJson;
        }

        // B2CL.
        $b2clJson = [];
        ksort($b2clGroups);
        foreach ($b2clGroups as $pos => $invs) {
            $b2clJson[] = ['pos' => $pos, 'inv' => array_values($invs)];
        }
        if ($b2clJson) {
            $json['b2cl'] = $b2clJson;
        }

        // B2CS.
        $b2csJson = [];
        foreach ($b2csRows as $row) {
            $b2csJson[] = [
                'sply_ty' => $row['sply_ty'],
                'pos'     => $row['pos'],
                'typ'     => 'OE',
                'rt'      => (float) $row['rt'],
                'txval'   => (float) round($row['txval'], 2),
                'iamt'    => (float) round($row['iamt'], 2),
                'camt'    => (float) round($row['camt'], 2),
                'samt'    => (float) round($row['samt'], 2),
                'csamt'   => (float) round($row['csamt'], 2),
            ];
        }
        if ($b2csJson) {
            $json['b2cs'] = $b2csJson;
        }

        // CDNR.
        $cdnrJson = [];
        ksort($cdnrGroups);
        foreach ($cdnrGroups as $ctin => $nts) {
            $cdnrJson[] = ['ctin' => $ctin, 'nt' => array_values($nts)];
        }
        if ($cdnrJson) {
            $json['cdnr'] = $cdnrJson;
        }

        // CDNUR.
        if ($cdnurRows) {
            $json['cdnur'] = array_values($cdnurRows);
        }

        // Nil / Table 8 — only when total nil_amt > 0, all 4 sply_ty entries.
        $totalNil = array_sum(array_values($nilAmounts));
        $nilJson = [];
        if ($totalNil > 0) {
            if ($totalNil > 0) {
                $warnings->add('info', 'nil_rate_scope',
                    'Nil-rated value is present. The ERP only tracks the 0% GST rate here — verify the '
                    . 'exempt / non-GST split against your purchase register before filing Table 8.');
            }
            foreach (config('gstr1.exemp_rows') as $exemp) {
                $nilJson[] = [
                    'sply_ty'  => $exemp['sply_ty'],
                    'nil_amt'  => (float) round($nilAmounts[$exemp['sply_ty']] ?? 0.0, 2),
                    'expt_amt' => 0.0,
                    'ngsup_amt'=> 0.0,
                ];
            }
            $json['nil'] = ['inv' => $nilJson];
        }

        // HSN.
        $hsnJson = [];
        $hsnB2bArr = $this->hsnArray($hsnB2b);
        $hsnB2cArr = $this->hsnArray($hsnB2c);
        if ($hsnB2bArr) {
            $hsnJson['hsn_b2b'] = $hsnB2bArr;
        }
        if ($hsnB2cArr) {
            $hsnJson['hsn_b2c'] = $hsnB2cArr;
        }
        if ($hsnJson) {
            $json['hsn'] = $hsnJson;
        }

        // Docs / Table 13.
        $docIssue = $this->buildDocIssue($docsRows);
        if ($docIssue) {
            $json['doc_issue'] = $docIssue;
        }

        /* ----------------------------------------------------------------
         * Assemble Excel structures.
         * ---------------------------------------------------------------- */
        $configSheets = config('gstr1.sheets');
        $excelRows = [];
        $summaryValues = [];
        foreach ($configSheets as $sheetKey => $sheet) {
            $excelRows[$sheetKey] = [];
            $summaryValues[$sheetKey] = [];
            foreach ($sheet['summary_cols'] ?? [] as $col) {
                $summaryValues[$sheetKey][$col] = 0;
            }
        }

        // Help Instruction sheet.
        $excelRows['Help Instruction'] = $this->helpRows($company, $monthKey, $fp, $b2clThreshold);

        // B2B / B2CL / B2CS / CDNR / CDNUR rows (data from row 5).
        $rowCursor = []; // not needed; each sheet independent

        // b2b,sez,de
        $excelRows['b2b,sez,de'] = $this->excelB2b($b2bGroups, $warnings);
        // b2cl
        $excelRows['b2cl'] = $this->excelB2cl($b2clGroups, $warnings);
        // b2cs
        $excelRows['b2cs'] = $this->excelB2cs($b2csRows);
        // cdnr
        $excelRows['cdnr'] = $this->excelCdnr($cdnrGroups, $warnings);
        // cdnur
        $excelRows['cdnur'] = $this->excelCdnur($cdnurRows);

        // Amendment / export / advance / AT sheets: blank (rows 1-4 only).
        $blankSheets = ['b2ba','b2cla','b2csa','cdnra','cdnura','exp','expa','at','ata','atadj','atadja'];
        foreach ($blankSheets as $s) {
            $excelRows[$s] = [];
        }

        // exemp (Table 8) — always 4 rows.
        $excelRows['exemp'] = $this->excelExemp($nilAmounts);

        // hsn(b2b) / hsn(b2c)
        $excelRows['hsn(b2b)'] = $this->excelHsn($hsnB2b);
        $excelRows['hsn(b2c)'] = $this->excelHsn($hsnB2c);

        // docs (Table 13)
        $excelRows['docs'] = $this->excelDocs($docsRows);

        // Summary values for each sheet.
        $summaryValues['b2b,sez,de'] = $this->summaryB2b($b2bGroups);
        $summaryValues['b2cl'] = $this->summaryB2cl($b2clGroups);
        $summaryValues['b2cs'] = $this->summaryB2cs($b2csRows);
        $summaryValues['cdnr'] = $this->summaryCdnr($cdnrGroups);
        $summaryValues['cdnur'] = $this->summaryCdnur($cdnurRows);
        $summaryValues['exemp'] = $this->summaryExemp($nilAmounts);
        $summaryValues['hsn(b2b)'] = $this->summaryHsn($hsnB2b);
        $summaryValues['hsn(b2c)'] = $this->summaryHsn($hsnB2c);
        $summaryValues['docs'] = $this->summaryDocs($docsRows);

        /* ----------------------------------------------------------------
         * Preview structure.
         * ---------------------------------------------------------------- */
        $preview = [
            'b2b'   => $this->previewB2b($b2bGroups),
            'b2cl'  => $this->previewB2cl($b2clGroups),
            'b2cs'  => $this->previewB2cs($b2csRows),
            'cdnr'  => $this->previewCdnr($cdnrGroups),
            'cdnur' => $this->previewCdnur($cdnurRows),
            'nil'   => $this->previewNil($nilAmounts),
            'hsn_b2b'  => $this->previewHsn($hsnB2b, true),
            'hsn_b2c'  => $this->previewHsn($hsnB2c, false),
            'docs'  => $this->previewDocs($docsRows),
        ];

        /* ----------------------------------------------------------------
         * Totals.
         * ---------------------------------------------------------------- */
        $grandTotals['warning_count'] = count($warnings->all());
        $grandTotals['error_count'] = count(array_filter($warnings->all(), fn($w) => $w['level'] === 'error'));

        $sections = [
            ['key'=>'b2b',   'label'=>'B2B Invoices', 'table'=>'4A/4B', 'doc_count'=>count($b2bJson), 'row_count'=>count($excelRows['b2b,sez,de']) - 4, 'sheet'=>'b2b,sez,de'],
            ['key'=>'b2cl',  'label'=>'B2CL Invoices', 'table'=>'5', 'doc_count'=>count($b2clJson), 'row_count'=>count($excelRows['b2cl']) - 4, 'sheet'=>'b2cl'],
            ['key'=>'b2cs',  'label'=>'B2CS Invoices', 'table'=>'7', 'doc_count'=>count($b2csJson), 'row_count'=>count($excelRows['b2cs']) - 4, 'sheet'=>'b2cs'],
            ['key'=>'cdnr',  'label'=>'Credit/Debit Notes (Registered)', 'table'=>'9B', 'doc_count'=>count($cdnrJson), 'row_count'=>count($excelRows['cdnr']) - 4, 'sheet'=>'cdnr'],
            ['key'=>'cdnur', 'label'=>'Credit/Debit Notes (Unregistered)', 'table'=>'9B', 'doc_count'=>count($cdnurRows), 'row_count'=>count($excelRows['cdnur']) - 4, 'sheet'=>'cdnur'],
            ['key'=>'nil',   'label'=>'Nil Rated (Table 8)', 'table'=>'8', 'doc_count'=>count($nilJson), 'row_count'=>count($excelRows['exemp']) - 4, 'sheet'=>'exemp'],
            ['key'=>'hsn_b2b', 'label'=>'HSN (B2B)', 'table'=>'12', 'doc_count'=>count($hsnB2bArr), 'row_count'=>count($excelRows['hsn(b2b)']) - 4, 'sheet'=>'hsn(b2b)'],
            ['key'=>'hsn_b2c', 'label'=>'HSN (B2C)', 'table'=>'12', 'doc_count'=>count($hsnB2cArr), 'row_count'=>count($excelRows['hsn(b2c)']) - 4, 'sheet'=>'hsn(b2c)'],
            ['key'=>'docs',  'label'=>'Documents Issued', 'table'=>'13', 'doc_count'=>$docsNetIssued, 'row_count'=>count($excelRows['docs']) - 4, 'sheet'=>'docs'],
        ];

        return [
            'month'        => $monthKey,
            'fp'           => $fp,
            'start_date'   => $startYmd,
            'end_date'     => $endYmd,
            'company'      => $company,
            'options'      => [
                'include_draft'  => $includeDraft,
                'include_legacy' => $includeLegacy,
                'number_source'  => $numberSource,
                'b2cl_threshold' => $b2clThreshold,
            ],
            'is_valid_for_upload' => $isValidForUpload,
            'totals'       => $grandTotals,
            'sections'     => $sections,
            'warnings'     => $warnings->sorted(),
            'preview'      => $preview,
            'json'         => $json,
            'excel'        => [
                'rows'        => $excelRows,
                'summary_values'=> $summaryValues,
                'help_lines'  => $this->helpLines($company, $monthKey, $fp, $b2clThreshold),
            ],
        ];
    }

    /* ====================================================================
     *  Seller / company context
     * ==================================================================== */

    protected function buildCompany(?CompanySetting $setting, WarningCollector $warnings): array
    {
        $gstinRaw = $setting ? trim((string) ($setting->gst_number ?? '')) : '';
        $gstin    = strtoupper($gstinRaw);
        $name     = $setting ? (string) ($setting->company_name ?? '') : '';
        $address  = $setting ? (string) ($setting->address ?? '') : '';

        $gstinRegex = config('gstr1.gstin_regex');
        $gstinValid = (bool) ($gstin && preg_match($gstinRegex, $gstin)
            && isset(config('gstr1.gstin_state_codes')[substr($gstin, 0, 2)]));

        if ($gstin && ! $gstinValid) {
            $warnings->add('error', 'seller_gstin_invalid',
                "Seller GSTIN '{$gstin}' is missing or invalid — JSON export will be blocked until it is fixed (Excel still works).",
                [$gstin]);
        } elseif ($gstin) {
            // GSTIN check-digit algorithm (non-blocking).
            if (! $this->gstinChecksumValid($gstin)) {
                $warnings->add('warning', 'gstin_checksum',
                    "Seller GSTIN '{$gstin}' fails the GSTIN check-digit algorithm — verify it before filing.",
                    [$gstin]);
            }
        }

        $stateCode = substr($gstin, 0, 2);
        $stateLabel = '';
        $posCodes = config('gstr1.pos');
        $posExtra = config('gstr1.pos_extra');
        if (isset($posCodes[$stateCode])) {
            $stateLabel = $posCodes[$stateCode];
        } elseif (isset($posExtra[$stateCode])) {
            $stateLabel = $posExtra[$stateCode];
        }

        if (! $stateCode || ! $stateLabel) {
            $inferred = $this->inferPosFromAddress($address, $warnings, 'seller');
            $stateCode = $inferred['pos'];
            $stateLabel = $posCodes[$stateCode] ?? ($posExtra[$stateCode] ?? $posCodes['97']);
            $warnings->add('info', 'seller_state_defaulted',
                "Seller state could not be determined from GSTIN/address — defaulted to POS {$stateCode}.",
                [$address]);
        }

        return [
            'name'        => $name,
            'gstin'       => $gstin,
            'gstin_valid' => $gstinValid,
            'state_code'  => $stateCode,
            'state_label' => $stateLabel,
            'address'     => $address,
        ];
    }

    protected function gstinChecksumValid(string $gstin): bool
    {
        if (! preg_match('/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/', $gstin)) {
            return false;
        }
        $chars = str_split(substr($gstin, 0, -1));
        $map = [];
        for ($i = 0; $i < 10; $i++) {
            $map[(string) $i] = $i;
        }
        for ($i = 0; $i < 26; $i++) {
            $map[chr(ord('A') + $i)] = $i;
        }
        $sum = 0;
        $factor = 1;
        $code = 0;
        foreach (array_reverse($chars) as $ch) {
            $value = $map[$ch] ?? 0;
            $code = $factor * $value;
            $sum += (int) ($code / 10) + ($code % 10);
            $factor = $factor === 1 ? 2 : 1;
        }
        $checkDigit = (10 - ($sum % 10)) % 10;
        $last = substr($gstin, -1);
        if ($last === 'Z') {
            return $checkDigit === 0 && false; // Z never maps to a digit; keep simple
        }
        return (int) $last === $checkDigit;
    }

    /* ====================================================================
     *  POS resolution
     * ==================================================================== */

    protected function resolvePos(string $partyGstin, string $partyAddress, string $sellerPos, WarningCollector $warnings): array
    {
        $posCodes = config('gstr1.pos');
        $posExtra = config('gstr1.pos_extra');

        // Valid buyer GSTIN → registered, use its state prefix.
        if ($partyGstin && preg_match(config('gstr1.gstin_regex'), $partyGstin)
            && isset($posCodes[substr($partyGstin, 0, 2)])) {
            return ['pos' => substr($partyGstin, 0, 2), 'is_registered' => true];
        }

        // Non-empty invalid GSTIN → unregistered, warn.
        if ($partyGstin) {
            $warnings->add('warning', 'buyer_gstin_invalid',
                "Buyer GSTIN '{$partyGstin}' is invalid — treated as unregistered consumer.",
                [$partyGstin]);
            return ['pos' => $sellerPos, 'is_registered' => false];
        }

        // No GSTIN: try address → city → pincode → default.
        $inferred = $this->inferPosFromAddress($partyAddress, $warnings, 'buyer');
        if ($inferred['pos']) {
            return ['pos' => $inferred['pos'], 'is_registered' => false];
        }

        $warnings->add('warning', 'pos_defaulted',
            "Buyer state could not be determined — defaulted to seller POS {$sellerPos}.",
            [$partyAddress]);
        return ['pos' => $sellerPos, 'is_registered' => false];
    }

    protected function inferPosFromAddress(string $address, WarningCollector $warnings, string $who): array
    {
        $stateAliases = config('gstr1.state_aliases');
        $cityAliases  = config('gstr1.city_aliases');
        $pincodes     = config('gstr1.pincode_prefixes');

        $lower = mb_strtolower($address);

        // State aliases, longest first, word-boundary match.
        foreach ($stateAliases as $alias => $code) {
            if (preg_match('/(?<![a-z0-9])' . preg_quote($alias, '/') . '(?![a-z0-9])/iu', $lower)) {
                $warnings->add('info', 'pos_inferred_address',
                    "{$who} state inferred from address ('{$alias}') → POS {$code}.",
                    [$address]);
                return ['pos' => (string) $code];
            }
        }
        // City aliases.
        foreach ($cityAliases as $alias => $code) {
            if (preg_match('/(?<![a-z0-9])' . preg_quote($alias, '/') . '(?![a-z0-9])/iu', $lower)) {
                $warnings->add('info', 'pos_inferred_address',
                    "{$who} city inferred from address ('{$alias}') → POS {$code}.",
                    [$address]);
                return ['pos' => (string) $code];
            }
        }
        // 6-digit pincode → first 2 digits.
        if (preg_match('/(?<!\d)([1-9]\d{5})(?!\d)/', $address, $m)) {
            $prefix = substr($m[1], 0, 2);
            if (isset($pincodes[(int) $prefix])) {
                $warnings->add('info', 'pos_inferred_address',
                    "{$who} pincode {$m[1]} → POS {$pincodes[(int) $prefix]}.",
                    [$address]);
                return ['pos' => $pincodes[(int) $prefix]];
            }
        }

        return ['pos' => ''];
    }

    /* ====================================================================
     *  Document number
     * ==================================================================== */

    protected function docNumber($voucher, string $numberSource, WarningCollector $warnings): string
    {
        $voucherNo = (string) ($voucher->voucher_no ?? '');
        $reference = (string) ($voucher->reference_no ?? '');
        $chosen = $numberSource === 'reference_no' && $reference !== '' ? $reference : $voucherNo;

        if ($numberSource === 'reference_no' && $reference === '' && $voucherNo !== '') {
            $warnings->add('info', 'number_source_fallback',
                "Voucher {$voucherNo}: reference_no is empty — falling back to voucher_no.",
                [$voucherNo]);
        }

        $maxLen = config('gstr1.doc_number_max_length'); // 16
        $regex  = config('gstr1.doc_number_regex');      // /^[A-Za-z0-9\/\-]+$/

        if ($chosen === '' || strlen($chosen) > $maxLen || ! preg_match($regex, $chosen)) {
            $warnings->add('error', 'doc_number_invalid',
                "Document number '{$chosen}' is invalid (must be 1–{$maxLen} chars, letters/digits/-/ only). Row numbers will be truncated to 16 chars in docs, never silently elsewhere.",
                [$chosen]);
        }

        return $chosen;
    }

    /* ====================================================================
     *  Buckets (per-voucher tax buckets)
     * ==================================================================== */

    protected function buildBuckets($voucher, string $pos, string $sellerPos, $units, array $productUnitMap, WarningCollector $warnings): array
    {
        $rates = config('gstr1.rates');
        $items = $voucher->items;
        $buckets = [];

        if ($items->isEmpty()) {
            // No line items: synthesize one bucket from entries / header.
            $tax = 0.0;
            foreach ($voucher->entries as $e) {
                $name = mb_strtolower((string) ($e->ledger->name ?? ''));
                if (mb_strpos($name, 'cgst') !== false || mb_strpos($name, 'sgst') !== false || mb_strpos($name, 'igst') !== false) {
                    $tax = round($tax + abs((float) $e->amount), 2);
                }
            }
            if ($tax == 0.0) {
                $tax = abs((float) ($voucher->tax_total ?? 0));
            }
            $taxableTotal = max(0, round((float) ($voucher->taxable_total ?? 0) - (float) ($voucher->discount_total ?? 0), 2));
            $val = round((float) $voucher->amount, 2);
            $txval = $taxableTotal > 0 ? $taxableTotal : max(0, round($val - $tax, 2));
            $rt = round((float) ($voucher->tax_rate ?? 0), 2);
            if ($rt == 0 && $tax > 0 && $txval > 0) {
                $rt = round($tax / $txval * 100, 2);
            }
            $warnings->add('warning', 'no_line_items',
                "Voucher {$voucher->voucher_no} has no line items — one synthesized GST bucket used.",
                [$voucher->voucher_no]);
            return [$this->bucket($rt, $txval, $tax, $pos, $sellerPos, 0, 'OTH', '0000', $rates, $warnings)];
        }

        foreach ($items as $item) {
            $rt = round((float) ($item->tax_rate ?? 0), 2);
            $txval = abs((float) ($item->taxable_amount ?? 0));
            $rawTax = abs((float) ($item->cgst_amount ?? 0)) + abs((float) ($item->sgst_amount ?? 0)) + abs((float) ($item->igst_amount ?? 0));
            if ($rawTax == 0.0 && $rt > 0) {
                $rawTax = round($txval * $rt / 100, 2);
            }
            $qty = round((float) ($item->quantity ?? 0), 3);
            $hsn = $item->hsn_code ?? null;
            $uqc = $this->resolveUqc($item, $hsn, $units, $productUnitMap, $warnings);
            $hsnSc = $this->hsnSc($hsn, $warnings);

            $key = (string) $rt;
            if (! isset($buckets[$key])) {
                $buckets[$key] = ['rt' => $rt, 'txval' => 0.0, 'tax' => 0.0];
            }
            $buckets[$key]['txval'] = round($buckets[$key]['txval'] + $txval, 2);
            $buckets[$key]['tax']   = round($buckets[$key]['tax'] + $rawTax, 2);

            // Stash per-line HSN info on the bucket for later HSN aggregation.
            $buckets[$key]['_lines'][] = [
                'hsn_sc'   => $hsnSc,
                'uqc_code' => $uqc,
                'qty'      => $qty,
                'rt'       => $rt,
                'txval'    => round($txval, 2),
                'iamt'     => 0.0,
                'camt'     => 0.0,
                'samt'     => 0.0,
                'csamt'    => 0.0,
                'val'      => round($txval, 2),
                'desc'     => (string) ($item->item_description ?? ''),
            ];
        }

        $out = [];
        foreach ($buckets as $rtKey => $b) {
            $rt = (float) $rtKey;
            $tax = $b['tax'];
            // POS split.
            if ($pos !== $sellerPos) {
                $iamt = $tax;
                $camt = 0.0;
                $samt = 0.0;
            } else {
                $iamt = 0.0;
                $camt = round($tax / 2, 2);
                $samt = round($tax - $camt, 2);
            }
            $csamt = 0.0;
            $out[] = [
                'rt'   => $rt,
                'txval'=> round($b['txval'], 2),
                'iamt' => $iamt,
                'camt' => $camt,
                'samt' => $samt,
                'csamt'=> $csamt,
                '_lines' => $b['_lines'] ?? [],
            ];
        }

        usort($out, fn($a, $b) => $a['rt'] <=> $b['rt']);
        return $out;
    }

    protected function bucket(float $rt, float $txval, float $tax, string $pos, string $sellerPos, float $qty, string $uqc, string $hsnSc, array $rates, WarningCollector $warnings): array
    {
        if ($pos !== $sellerPos) {
            $iamt = $tax;
            $camt = 0.0;
            $samt = 0.0;
        } else {
            $iamt = 0.0;
            $camt = round($tax / 2, 2);
            $samt = round($tax - $camt, 2);
        }
        if (! in_array($rt, $rates, true)) {
            $warnings->add('warning', 'rate_not_standard',
                "Tax rate {$rt}% is not a standard GST slab.",
                [number_format($rt, 2) . '%']);
        }
        return [
            'rt'   => $rt,
            'txval'=> round($txval, 2),
            'iamt' => $iamt,
            'camt' => $camt,
            'samt' => $samt,
            'csamt'=> 0.0,
            '_lines' => [],
        ];
    }

    /* ====================================================================
     *  UQC resolution
     * ==================================================================== */

    protected function resolveUqc($item, ?string $hsn, $units, array $productUnitMap, WarningCollector $warnings): string
    {
        $uqcCodes = config('gstr1.uqc_codes');     // code => CODE-DESC
        $uqcAliases = config('gstr1.uqc_aliases'); // alias => code

        // Unit model (eager-loaded by id).
        $unitId = (int) ($item->unit_id ?? 0);
        if ($unitId && isset($units[$unitId])) {
            $unit = $units[$unitId];
            $code = (string) ($unit->code ?? '');
            $name = (string) ($unit->name ?? '');
            if (isset($uqcCodes[$code])) {
                return $code;
            }
            if (isset($uqcAliases[$code])) {
                return $uqcAliases[$code];
            }
            if (isset($uqcAliases[$name])) {
                return $uqcAliases[$name];
            }
        }

        // Product unit_id map (from products table).
        $pid = (int) ($item->product_id ?? 0);
        if ($pid && isset($productUnitMap[$pid])) {
            $uid = $productUnitMap[$pid];
            if (isset($units[$uid])) {
                $unit = $units[$uid];
                $code = (string) ($unit->code ?? '');
                $name = (string) ($unit->name ?? '');
                if (isset($uqcCodes[$code])) {
                    return $code;
                }
                if (isset($uqcAliases[$code])) {
                    return $uqcAliases[$code];
                }
                if (isset($uqcAliases[$name])) {
                    return $uqcAliases[$name];
                }
            }
        }

        // String 'unit' column on the item.
        $unitStr = (string) ($item->getAttributes()['unit'] ?? '');
        $unitStrTrimmed = trim($unitStr);
        if ($unitStrTrimmed !== '' && strtoupper($unitStrTrimmed) !== 'NA' && strtoupper($unitStrTrimmed) !== 'OTH') {
            if (isset($uqcCodes[$unitStrTrimmed])) {
                return $unitStrTrimmed;
            }
            if (isset($uqcAliases[$unitStrTrimmed])) {
                return $uqcAliases[$unitStrTrimmed];
            }
            $upper = strtoupper($unitStrTrimmed);
            if (isset($uqcAliases[$upper])) {
                return $uqcAliases[$upper];
            }
            $warnings->add('warning', 'unknown_uqc',
                "Unknown unit '{$unitStrTrimmed}' — defaulting to OTH.",
                [$unitStrTrimmed]);
        }

        // SAC (hsn starts with 99) → OTH, no warning.
        if ($hsn && preg_match('/^99/', preg_replace('/\D+/', '', $hsn))) {
            return 'OTH';
        }

        return 'OTH';
    }

    /* ====================================================================
     *  HSN helpers
     * ==================================================================== */

    protected function hsnSc(?string $hsn, WarningCollector $warnings): string
    {
        if (! $hsn) {
            $warnings->add('warning', 'missing_hsn',
                'HSN/SAC code is missing on a line — defaulting to 0000.',
                ['missing']);
            return '0000';
        }
        $digits = preg_replace('/\D+/', '', $hsn);
        if ($digits === '') {
            $warnings->add('warning', 'missing_hsn',
                'HSN/SAC code has no digits — defaulting to 0000.',
                [$hsn]);
            return '0000';
        }
        $sc = substr($digits, 0, 8);
        if (strlen($digits) > 0 && strlen($digits) < 4 && $sc !== '0000') {
            $warnings->add('info', 'short_hsn',
                "HSN '{$hsn}' is shorter than 4 digits — verify it.",
                [$hsn]);
        }
        return $sc;
    }

    protected function buildHsnLines($voucher, string $pos, string $sellerPos, $units, array $productUnitMap, WarningCollector $warnings): array
    {
        $lines = [];
        foreach ($voucher->items as $item) {
            $hsn = $item->hsn_code ?? null;
            $hsnSc = $this->hsnSc($hsn, $warnings);
            $uqc = $this->resolveUqc($item, $hsn, $units, $productUnitMap, $warnings);
            $qty = round((float) ($item->quantity ?? 0), 3);
            $rt  = round((float) ($item->tax_rate ?? 0), 2);
            $txval = round(abs((float) ($item->taxable_amount ?? 0)), 2);
            // Per-line POS-split taxes.
            $tax = abs((float) ($item->cgst_amount ?? 0)) + abs((float) ($item->sgst_amount ?? 0)) + abs((float) ($item->igst_amount ?? 0));
            if ($tax == 0.0 && $rt > 0) {
                $tax = round($txval * $rt / 100, 2);
            }
            if ($pos !== $sellerPos) {
                $iamt = $tax;
                $camt = 0.0;
                $samt = 0.0;
            } else {
                $iamt = 0.0;
                $camt = round($tax / 2, 2);
                $samt = round($tax - $camt, 2);
            }
            $csamt = 0.0;
            $val = round($txval + $iamt + $camt + $samt, 2);
            $lines[] = [
                'hsn_sc'   => $hsnSc,
                'uqc_code' => $uqc,
                'qty'      => $qty,
                'rt'       => $rt,
                'txval'    => $txval,
                'val'      => $val,
                'iamt'     => $iamt,
                'camt'     => $camt,
                'samt'     => $samt,
                'csamt'    => $csamt,
                'desc'     => (string) ($item->item_description ?? ''),
            ];
        }
        return $lines;
    }

    /* ====================================================================
     *  Legacy invoices
     * ==================================================================== */

    protected function loadLegacyInvoices(string $startYmd, string $endYmd, bool $includeDraft, bool $includeLegacy, string $sellerPos, $units, array $productUnitMap, WarningCollector $warnings, array &$legacyIds): array
    {
        $hasAccountingVoucherId = Schema::hasColumn('invoices', 'accounting_voucher_id');
        $hasIssueDate = Schema::hasColumn('invoices', 'issue_date');

        if ($hasAccountingVoucherId) {
            $migrated = DB::table('invoices')
                ->whereBetween('issue_date', [$startYmd, $endYmd])
                ->whereNotNull('accounting_voucher_id')
                ->count();
            if ($migrated > 0) {
                $warnings->add('info', 'legacy_already_migrated',
                    "{$migrated} legacy invoice(s) in this period already have an accounting voucher — reported only once via vouchers.",
                    [$startYmd . '–' . $endYmd]);
            }
            $query = DB::table('invoices')
                ->whereBetween('issue_date', [$startYmd, $endYmd])
                ->whereNull('accounting_voucher_id');
        } else {
            $query = DB::table('invoices')
                ->whereBetween('issue_date', [$startYmd, $endYmd]);
        }

        $rows = $hasIssueDate ? $query->orderBy('issue_date')->orderBy('id')->get() : collect();

        if ($rows->isEmpty() && $includeLegacy === false && Schema::hasTable('invoices')) {
            $unmigrated = DB::table('invoices')
                ->whereBetween('issue_date', [$startYmd, $endYmd])
                ->when($hasAccountingVoucherId, fn($q) => $q->whereNull('accounting_voucher_id'))
                ->count();
            if ($unmigrated > 0) {
                $warnings->add('info', 'legacy_excluded',
                    "{$unmigrated} unmigrated legacy invoice(s) in this period are excluded (include_legacy=false).",
                    [$startYmd . '–' . $endYmd]);
            }
        }

        if ($rows->isEmpty()) {
            return [];
        }

        $invoiceIds = $rows->pluck('id')->all();
        $itemsRows = DB::table('invoice_items')->whereIn('invoice_id', $invoiceIds)->get()->groupBy('invoice_id');

        // Party ledgers.
        $partyIds = $rows->pluck('customer_ledger_id')->filter()->all();
        $parties = [];
        if ($partyIds) {
            foreach (LedgerAccount::whereIn('id', array_unique($partyIds))->get() as $pl) {
                $parties[$pl->id] = $pl;
            }
        }

        $records = [];
        foreach ($rows as $row) {
            $status = strtolower((string) ($row->status ?? 'posted'));
            $isCancelled = in_array($status, ['cancelled', 'cancel']);
            $isDraft = $status === 'draft';
            if ($isDraft && ! $includeDraft) {
                continue;
            }

            $ledger = $parties[$row->customer_ledger_id] ?? null;
            $partyGstin = $ledger ? strtoupper(trim((string) ($ledger->gst_number ?? ''))) : '';
            $partyAddress = $ledger ? (string) ($ledger->address ?? '') : '';
            $partyName = $ledger ? (string) ($ledger->name ?? '') : '';
            $posResolution = $this->resolvePos($partyGstin, $partyAddress, $sellerPos, $warnings);
            $pos = $posResolution['pos'];
            $isRegistered = $posResolution['is_registered'];

            $inum = (string) ($row->invoice_number ?? '');
            $dateCarbon = $hasIssueDate && $row->issue_date
                ? Carbon::parse((string) $row->issue_date)
                : Carbon::parse((string) ($row->created_at ?? $startYmd));
            $dateYmd = $dateCarbon->format('Y-m-d');
            $idt = $dateCarbon->format('d-m-Y');

            $val = round((float) (($row->grand_total ?? 0) ?: ($row->total_amount ?? 0)), 2);
            $subtotal = (float) ($row->subtotal ?? 0);
            $taxTotal = round((float) ($row->cgst_total ?? 0) + (float) ($row->sgst_total ?? 0) + (float) ($row->igst_total ?? 0), 2);
            $gstRate = round((float) ($row->gst_rate ?? 0), 2);
            if ($gstRate == 0 && $subtotal > 0) {
                $gstRate = round($taxTotal / $subtotal * 100, 2);
            } elseif ($gstRate == 0 && $val > $taxTotal) {
                $gstRate = round($taxTotal / max(0.01, round($val - $taxTotal, 2)) * 100, 2);
            }
            $targetTaxable = $subtotal > 0 ? $subtotal : max(0, round($val - $taxTotal, 2));

            // Line-level split: scale each line's net to the target taxable, last line absorbs residual.
            $itemRows = $itemsRows->get((string) $row->id, collect());
            $lineCount = $itemRows->count();
            $lineNets = [];
            foreach ($itemRows as $ir) {
                $lineNets[] = max(0, round((float) ($ir->quantity ?? 0) * (float) ($ir->unit_price ?? 0) - (float) ($ir->discount ?? 0), 2));
            }
            $baseSum = round(array_sum($lineNets), 2);

            $buckets = [];
            $hsnLines = [];
            $i = 0;
            $runningTaxable = 0.0;
            foreach ($itemRows as $ir) {
                $i++;
                $net = $lineNets[$i - 1] ?? 0.0;
                if ($baseSum > 0) {
                    if ($i === $lineCount) {
                        $lineTxval = round($targetTaxable - $runningTaxable, 2);
                    } else {
                        $lineTxval = round($net * $targetTaxable / $baseSum, 2);
                        $runningTaxable = round($runningTaxable + $lineTxval, 2);
                    }
                } else {
                    $lineTxval = ($i === 1 && $lineCount === 1) ? $targetTaxable : 0.0;
                    if ($i === 1 && $lineCount > 1) {
                        $lineTxval = 0.0;
                    }
                    $runningTaxable = 0.0;
                }
                if ($lineTxval < 0) {
                    $lineTxval = 0.0;
                }
                $lineTax = round($lineTxval * $gstRate / 100, 2);
                if ($pos !== $sellerPos) {
                    $liamt = $lineTax; $lcamt = 0.0; $lsamt = 0.0;
                } else {
                    $liamt = 0.0; $lcamt = round($lineTax / 2, 2); $lsamt = round($lineTax - $lcamt, 2);
                }
                $lcsamt = 0.0;
                $lineLval = round($lineTxval + $liamt + $lcamt + $lsamt, 2);

                $hsnLines[] = [
                    'hsn_sc'   => $this->hsnSc($ir->hsn_code ?? null, $warnings),
                    'uqc_code' => $this->legacyUqc($ir, $units, $productUnitMap, $warnings),
                    'qty'      => round((float) ($ir->quantity ?? 0), 3),
                    'rt'       => $gstRate,
                    'txval'    => round($lineTxval, 2),
                    'val'      => $lineLval,
                    'iamt'     => $liamt,
                    'camt'     => $lcamt,
                    'samt'     => $lsamt,
                    'csamt'    => $lcsamt,
                    'desc'     => (string) ($ir->item_description ?? 'Item'),
                ];

                $key = (string) $gstRate;
                if (! isset($buckets[$key])) {
                    $buckets[$key] = ['rt' => $gstRate, 'txval' => 0.0, 'tax' => 0.0];
                }
                $buckets[$key]['txval'] = round($buckets[$key]['txval'] + $lineTxval, 2);
                $buckets[$key]['tax']   = round($buckets[$key]['tax'] + $lineTax, 2);
            }

            // Normalise buckets (POS split already done per line).
            $outBuckets = [];
            foreach ($buckets as $rtKey => $b) {
                $rt = (float) $rtKey;
                $tax = $b['tax'];
                if ($pos !== $sellerPos) {
                    $iamt = $tax; $camt = 0.0; $samt = 0.0;
                } else {
                    $iamt = 0.0; $camt = round($tax / 2, 2); $samt = round($tax - $camt, 2);
                }
                $outBuckets[] = [
                    'rt'   => $rt,
                    'txval'=> round($b['txval'], 2),
                    'iamt' => $iamt,
                    'camt' => $camt,
                    'samt' => $samt,
                    'csamt'=> 0.0,
                ];
            }
            usort($outBuckets, fn($a, $b) => $a['rt'] <=> $b['rt']);
            $taxableBuckets = array_filter($outBuckets, fn($b) => $b['rt'] > 0 && $b['txval'] != 0);

            // Nil txval.
            $nilTxval = 0.0;
            foreach ($outBuckets as $b) {
                if ($b['rt'] == 0 && $b['txval'] > 0) {
                    $nilTxval = round($nilTxval + $b['txval'], 2);
                }
            }

            if (abs($val - $targetTaxable - $taxTotal) > 5) {
                $warnings->add('info', 'legacy_non_item_value',
                    "Legacy invoice {$inum}: header value ({$val}) differs from taxable+tax by more than ₹5.",
                    [$inum]);
            }

            $records[] = [
                'source'         => 'legacy',
                'id'             => $row->id,
                '_cancelled'     => $isCancelled,
                '_draft'         => $isDraft,
                'inum'           => $inum,
                'dateYmd'        => $dateYmd,
                'idt'            => $idt,
                'dateCarbon'     => $dateCarbon,
                'val'            => $val,
                'ctin'           => $partyGstin,
                'is_registered'  => $isRegistered,
                'party_name'     => $partyName,
                'pos'            => $pos,
                'buckets'        => $outBuckets,
                'taxable_buckets'=> array_values($taxableBuckets),
                'nil_txval'      => $nilTxval,
                'hsn_lines'      => $hsnLines,
            ];
        }

        return $records;
    }

    protected function legacyUqc($ir, $units, array $productUnitMap, WarningCollector $warnings): string
    {
        // Minimal: no unit model on invoice_items; try product map then OTH.
        $pid = (int) ($ir->product_id ?? 0);
        if ($pid && isset($productUnitMap[$pid]) && isset($units[$productUnitMap[$pid]])) {
            $unit = $units[$productUnitMap[$pid]];
            $uqcCodes = config('gstr1.uqc_codes');
            $uqcAliases = config('gstr1.uqc_aliases');
            $code = (string) ($unit->code ?? '');
            if (isset($uqcCodes[$code])) {
                return $code;
            }
            if (isset($uqcAliases[$code])) {
                return $uqcAliases[$code];
            }
        }
        return 'OTH';
    }

    /* ====================================================================
     *  Note linked-originals
     * ==================================================================== */

    protected function preloadOriginals(array $notes, array $allInvoices, WarningCollector $warnings): array
    {
        $originals = [];
        if (empty($notes)) {
            return $originals;
        }

        $salesVoucherIds = [];
        $invoiceIds = [];
        $billNames = [];
        foreach ($notes as $note) {
            foreach ($note['buckets'] as $_) {} // no-op
            // billAllocations eager-loaded on the voucher model.
            $v = $note['source'] === 'voucher' ? \App\Models\Voucher::find($note['id']) : null;
            if (! $v) {
                continue;
            }
            foreach ($v->billAllocations as $ba) {
                if ($ba->bill_type === 'sales-voucher' && $ba->bill_id) {
                    $salesVoucherIds[$ba->bill_id] = $ba->bill_id;
                } elseif ($ba->bill_type === 'invoice' && $ba->bill_id) {
                    $invoiceIds[$ba->bill_id] = $ba->bill_id;
                }
                if ($ba->bill_name) {
                    $billNames[$ba->bill_name] = $ba->bill_name;
                }
            }
        }

        $salesVouchers = [];
        if ($salesVoucherIds) {
            $salesVouchers = \App\Models\Voucher::with('party')->whereIn('id', array_values(array_unique($salesVoucherIds)))->get()->keyBy('id');
        }
        $legacyInvoices = [];
        if ($invoiceIds) {
            // Reuse normalized records keyed by id where available.
            foreach ($allInvoices as $rec) {
                if ($rec['source'] === 'legacy' && in_array($rec['id'], array_values(array_unique($invoiceIds)))) {
                    $legacyInvoices[$rec['id']] = $rec;
                }
            }
            // Fallback: raw rows for any not yet normalized.
            $missing = array_values(array_diff(array_values(array_unique($invoiceIds)), array_keys($legacyInvoices)));
            if ($missing) {
                $rows = DB::table('invoices')->whereIn('id', $missing)->get();
                foreach ($rows as $row) {
                    $legacyInvoices[$row->id] = $row;
                }
            }
        }
        // Bill-name match: voucher_no / reference_no / invoice_number.
        $nameMatchVouchers = [];
        if ($billNames) {
            $nameMatchVouchers = \App\Models\Voucher::with('party')
                ->whereIn('voucher_no', array_values(array_unique($billNames)))
                ->orWhereIn('reference_no', array_values(array_unique($billNames)))
                ->get();
        }

        foreach ($notes as $note) {
            $v = $note['source'] === 'voucher' ? \App\Models\Voucher::find($note['id']) : null;
            if (! $v) {
                continue;
            }
            $found = null;
            foreach ($v->billAllocations as $ba) {
                if ($ba->bill_type === 'sales-voucher' && isset($salesVouchers[$ba->bill_id])) {
                    $sv = $salesVouchers[$ba->bill_id];
                    if ($sv->voucher_type === 'sales') {
                        $found = $this->originalInfoFromVoucher($sv);
                        break;
                    }
                } elseif ($ba->bill_type === 'invoice' && isset($legacyInvoices[$ba->bill_id])) {
                    $li = $legacyInvoices[$ba->bill_id];
                    $found = $this->originalInfoFromLegacy($li);
                    break;
                }
            }
            if (! $found && $billNames) {
                foreach ($v->billAllocations as $ba) {
                    if (! $ba->bill_name) {
                        continue;
                    }
                    foreach ($nameMatchVouchers as $nmv) {
                        if ($nmv->voucher_no === $ba->bill_name || $nmv->reference_no === $ba->bill_name) {
                            if ($nmv->voucher_type === 'sales') {
                                $found = $this->originalInfoFromVoucher($nmv);
                                break 2;
                            }
                        }
                    }
                }
            }
            $originals[$note['id']] = $found;
        }

        return $originals;
    }

    protected function originalInfoFromVoucher($v): array
    {
        $party = $v->party;
        $partyGstin = $party ? strtoupper(trim((string) ($party->gst_number ?? ''))) : '';
        $posCodes = config('gstr1.pos');
        $isRegistered = $partyGstin && preg_match(config('gstr1.gstin_regex'), $partyGstin) && isset($posCodes[substr($partyGstin, 0, 2)]);
        $pos = $isRegistered ? substr($partyGstin, 0, 2) : '';
        if (! $pos) {
            $pos = $this->inferPosFromAddress($party ? (string) ($party->address ?? '') : '', new WarningCollector(), 'buyer')['pos'] ?? '';
        }
        if (! $pos) {
            $pos = '27';
        }
        $dateCarbon = $v->voucher_date instanceof Carbon ? $v->voucher_date : Carbon::parse((string) $v->voucher_date);
        return [
            'inum'           => (string) ($v->voucher_no ?? ''),
            'idt'            => $dateCarbon->format('d-m-Y'),
            'val'            => round(abs((float) $v->amount), 2),
            'pos'            => $pos,
            'is_registered'  => $isRegistered,
            'dateCarbon'     => $dateCarbon,
        ];
    }

    protected function originalInfoFromLegacy($li): array
    {
        $gstin = strtoupper(trim((string) ($li->gst_number ?? '')));
        $posCodes = config('gstr1.pos');
        $isRegistered = $gstin && preg_match(config('gstr1.gstin_regex'), $gstin) && isset($posCodes[substr($gstin, 0, 2)]);
        $pos = $isRegistered ? substr($gstin, 0, 2) : '27';
        $dateCarbon = isset($li->issue_date) && $li->issue_date
            ? Carbon::parse((string) $li->issue_date)
            : Carbon::parse((string) ($li->created_at ?? '2000-01-01'));
        return [
            'inum'           => (string) ($li->invoice_number ?? ''),
            'idt'            => $dateCarbon->format('d-m-Y'),
            'val'            => round(abs((float) (($li->grand_total ?? 0) ?: ($li->total_amount ?? 0))), 2),
            'pos'            => $pos,
            'is_registered'  => $isRegistered,
            'dateCarbon'     => $dateCarbon,
        ];
    }

    /* ====================================================================
     *  JSON invoice / note builders
     * ==================================================================== */

    protected function invoiceToJsonInv($record, WarningCollector $warnings): array
    {
        $inv = [
            'inum'   => $record['inum'],
            'idt'    => $record['idt'],
            'val'    => (float) round($record['val'], 2),
            'pos'    => $record['pos'],
            'rchrg'  => 'N',
            'inv_typ'=> 'R',
            'itms'   => [],
        ];
        $num = 0;
        foreach ($record['taxable_buckets'] as $b) {
            $num++;
            $inv['itms'][] = [
                'num' => $num,
                'itm_det' => [
                    'rt'   => (float) $b['rt'],
                    'txval'=> (float) round($b['txval'], 2),
                    'iamt' => (float) round($b['iamt'], 2),
                    'camt' => (float) round($b['camt'], 2),
                    'samt' => (float) round($b['samt'], 2),
                    'csamt'=> (float) round($b['csamt'], 2),
                ],
            ];
        }
        return $inv;
    }

    protected function invoiceToJsonInvB2cl($record): array
    {
        $inv = [
            'inum'   => $record['inum'],
            'idt'    => $record['idt'],
            'val'    => (float) round($record['val'], 2),
            'itms'   => [],
        ];
        $num = 0;
        foreach ($record['taxable_buckets'] as $b) {
            $num++;
            $inv['itms'][] = [
                'num' => $num,
                'itm_det' => [
                    'rt'   => (float) $b['rt'],
                    'txval'=> (float) round($b['txval'], 2),
                    'iamt' => (float) round($b['iamt'], 2),
                    'camt' => (float) round($b['camt'], 2),
                    'samt' => (float) round($b['samt'], 2),
                    'csamt'=> (float) round($b['csamt'], 2),
                ],
            ];
        }
        return $inv;
    }

    protected function noteItemsToJson(array $buckets, WarningCollector $warnings): array
    {
        $itms = [];
        $num = 0;
        foreach ($buckets as $b) {
            if ($b['txval'] == 0) {
                continue;
            }
            $num++;
            $itms[] = [
                'num' => $num,
                'itm_det' => [
                    'rt'   => (float) $b['rt'],
                    'txval'=> (float) round(abs($b['txval']), 2),
                    'iamt' => (float) round(abs($b['iamt']), 2),
                    'camt' => (float) round(abs($b['camt']), 2),
                    'samt' => (float) round(abs($b['samt']), 2),
                    'csamt'=> (float) round(abs($b['csamt']), 2),
                ],
            ];
        }
        return $itms;
    }

    /* ====================================================================
     *  HSN / docs assembly helpers
     * ==================================================================== */

    protected function hsnArray(array $groups): array
    {
        ksort($groups);
        $out = [];
        $num = 0;
        foreach ($groups as $key => $g) {
            $num++;
            $out[] = [
                'hsn_sc' => $g['hsn_sc'],
                'num'    => (int) $num,
                'desc'   => mb_substr($g['desc'] ?? '', 0, 100),
                'uqc'    => $g['uqc'],
                'qty'    => (float) round($g['qty'], 3),
                'rt'     => (float) $g['rt'],
                'txval'  => (float) round($g['txval'], 2),
                'val'    => (float) round($g['val'], 2),
                'iamt'   => (float) round($g['iamt'], 2),
                'camt'   => (float) round($g['camt'], 2),
                'samt'   => (float) round($g['samt'], 2),
                'csamt'  => (float) round($g['csamt'], 2),
            ];
        }
        return $out;
    }

    protected function buildDocsRows(array $docsPool, WarningCollector $warnings): array
    {
        $groups = [];
        foreach ($docsPool as $entry) {
            $number = $entry['number'];
            if (preg_match('/^(.*?)(\d+)$/', $number, $m)) {
                $prefix = $m[1];
                $seq = (int) $m[2];
                $pad = strlen($m[2]);
                $groups[$prefix][] = ['seq' => $seq, 'pad' => $pad, 'number' => $number, 'cancelled' => $entry['cancelled'], 'doc_num' => $entry['doc_num']];
            } else {
                $groups[$number][] = ['seq' => 0, 'pad' => 0, 'number' => $number, 'cancelled' => $entry['cancelled'], 'doc_num' => $entry['doc_num']];
            }
        }
        ksort($groups);
        uksort($groups, 'strnatcasecmp');

        $rows = [];
        $num = 0;
        foreach ($groups as $prefix => $entries) {
            usort($entries, fn($a, $b) => $a['seq'] <=> $b['seq']);
            $seqList = array_column($entries, 'seq');
            $firstSeq = min($seqList);
            $lastSeq = max($seqList);
            $totnum = count($entries);
            $cancel = array_sum(array_column($entries, 'cancelled') ? array_map(fn($e) => (int) $e['cancelled'], $entries) : []);
            // Determine pad from longest seq.
            $pad = max(array_column($entries, 'pad'));
            $from = mb_substr($prefix . str_pad($firstSeq, $pad, '0', STR_PAD_LEFT), 0, 16);
            $to   = mb_substr($prefix . str_pad($lastSeq,  $pad, '0', STR_PAD_LEFT), 0, 16);
            if ($lastSeq - $firstSeq + 1 != $totnum) {
                $warnings->add('info', 'doc_series_gap',
                    "Document series '{$prefix}' has gaps ({$firstSeq}–{$lastSeq}, {$totnum} issued).",
                    [$prefix]);
            }
            $num++;
            $rows[] = [
                'num'     => $num,
                'doc_num' => $entries[0]['doc_num'],
                'from'    => $from,
                'to'      => $to,
                'totnum'  => $totnum,
                'cancel'  => $cancel,
                'net_issue'=> $totnum - $cancel,
            ];
        }
        return $rows;
    }

    protected function buildDocIssue(array $docsRows): ?array
    {
        if (empty($docsRows)) {
            return null;
        }
        // Group rows by doc_num.
        byDocNum:
        $byDocNum = [];
        foreach ($docsRows as $row) {
            $byDocNum[$row['doc_num']][] = $row;
        }
        $docDet = [];
        foreach ($byDocNum as $docNum => $rows) {
            $docs = [];
            $n = 0;
            foreach ($rows as $row) {
                $n++;
                $docs[] = [
                    'num'     => (int) $n,
                    'from'    => $row['from'],
                    'to'      => $row['to'],
                    'totnum'  => (int) $row['totnum'],
                    'cancel'  => (int) $row['cancel'],
                    'net_issue'=> (int) $row['net_issue'],
                ];
            }
            $docDet[] = [
                'doc_num' => (int) $docNum,
                'docs'    => $docs,
            ];
        }
        return ['doc_det' => $docDet];
    }

    /* ====================================================================
     *  Record status helpers
     * ==================================================================== */

    protected function isRecordCancelled($record): bool
    {
        if (isset($record['_cancelled'])) {
            return (bool) $record['_cancelled'];
        }
        if ($record['source'] === 'voucher') {
            $v = \App\Models\Voucher::find($record['id']);
            return $v ? in_array(strtolower((string) ($v->status ?? 'posted')), ['cancelled', 'cancel']) : false;
        }
        return false;
    }

    protected function isRecordDraft($record): bool
    {
        if (isset($record['_draft'])) {
            return (bool) $record['_draft'];
        }
        if ($record['source'] === 'voucher') {
            $v = \App\Models\Voucher::find($record['id']);
            return $v ? strtolower((string) ($v->status ?? 'posted')) === 'draft' : false;
        }
        return false;
    }

    /* ====================================================================
     *  Invalid-inum-for-JSON guard
     * ==================================================================== */

    protected function inumValidForJson(?string $inum): bool
    {
        if (! $inum) {
            return false;
        }
        $maxLen = config('gstr1.doc_number_max_length');
        $regex = config('gstr1.doc_number_regex');
        return strlen($inum) <= $maxLen && preg_match($regex, $inum);
    }

    /* ====================================================================
     *  Excel builders (positional row arrays)
     * ==================================================================== */

    protected function helpRows(array $company, string $monthKey, string $fp, float $b2clThreshold): array
    {
        $rows = [];
        $rows[] = ['Help Instructions'];
        $rows[] = ['1. The offline tool for generating the JSON file will not take the data available in the sheets exemp and docs.'];
        $rows[] = ['2. The values in these sheets are in the same order as in the portal.'];
        $rows[] = ['3. You can manually enter the data from these sheets directly into the GSTN portal.'];
        $rows[] = ['4. This Excel workbook works best with Microsoft Excel 2003 or later.'];
        $rows[] = ['5. We recommend that you do not modify the data in Excel after exporting from the RFI app.'];
        $rows[] = ['6. Use separate Excel workbooks for each month, with the month name as part of the file name. Multiple uploads for a month: use Part A, Part B, … in the file name.'];
        $rows[] = ['7. If any data exists in the offline tool when importing from Excel, all existing data will be overwritten.'];
        $rows[] = ['8. Seller GSTIN: ' . ($company['gstin'] ?: '(not set)') . '  |  State: ' . ($company['state_label'] ?: 'not set') . '  |  Valid for upload: ' . ($company['gstin_valid'] ? 'Yes' : 'No')];
        $rows[] = ['9. Period: ' . $monthKey . '  |  GST return period (fp): ' . $fp . '  |  B2CL threshold for this period: ₹' . number_format($b2clThreshold, 0)];
        $rows[] = ['10. Log into the Offline Tool with the same company GSTIN/state so recomputed tax matches. JSON keeps exact booked taxes.'];
        $rows[] = ['11. Table 8 (exemp) and Table 13 (docs) are ignored by the Excel import — use the JSON download for these.'];
        return $rows;
    }

    protected function helpLines(array $company, string $monthKey, string $fp, float $b2clThreshold): array
    {
        return array_map(fn($r) => $r[0] ?? '', $this->helpRows($company, $monthKey, $fp, $b2clThreshold));
    }

    protected function excelB2b(array $b2bGroups, WarningCollector $warnings): array
    {
        $rows = [];
        foreach ($b2bGroups as $ctin => $invs) {
            usort($invs, fn($a, $b) => $a['idt'] <=> $b['idt'] ?: strcmp($a['inum'], $b['inum']));
            foreach ($invs as $inv) {
                foreach ($inv['itms'] as $itm) {
                    $rows[] = [
                        $inv['ctin'] ?? $ctin,
                        '', // receiver name (not tracked)
                        $inv['inum'],
                        $inv['idt'],
                        $inv['val'],
                        $inv['pos'],
                        'N',
                        null,
                        'Regular B2B',
                        null,
                        $itm['itm_det']['rt'],
                        $itm['itm_det']['txval'],
                        $itm['itm_det']['csamt'],
                    ];
                }
            }
        }
        return $rows;
    }

    protected function excelB2cl(array $b2clGroups, WarningCollector $warnings): array
    {
        $rows = [];
        foreach ($b2clGroups as $pos => $invs) {
            foreach ($invs as $inv) {
                foreach ($inv['itms'] as $itm) {
                    $rows[] = [
                        $inv['inum'],
                        $inv['idt'],
                        $inv['val'],
                        $pos,
                        null,
                        $itm['itm_det']['rt'],
                        $itm['itm_det']['txval'],
                        $itm['itm_det']['csamt'],
                        null,
                    ];
                }
            }
        }
        return $rows;
    }

    protected function excelB2cs(array $b2csRows): array
    {
        $rows = [];
        foreach ($b2csRows as $row) {
            $rows[] = [
                'OE',
                $row['pos'],
                null,
                $row['rt'],
                $row['txval'],
                $row['csamt'],
                null,
            ];
        }
        return $rows;
    }

    protected function excelCdnr(array $cdnrGroups, WarningCollector $warnings): array
    {
        $rows = [];
        foreach ($cdnrGroups as $ctin => $nts) {
            foreach ($nts as $nt) {
                foreach ($nt['itms'] as $itm) {
                    $rows[] = [
                        $ctin,
                        '', // name
                        $nt['nt_num'],
                        $nt['nt_dt'],
                        $nt['ntty'],
                        $nt['pos'],
                        'N',
                        'Regular B2B',
                        $nt['val'],
                        null,
                        $itm['itm_det']['rt'],
                        $itm['itm_det']['txval'],
                        $itm['itm_det']['csamt'],
                    ];
                }
            }
        }
        return $rows;
    }

    protected function excelCdnur(array $cdnurRows): array
    {
        $rows = [];
        foreach ($cdnurRows as $nt) {
            foreach ($nt['itms'] as $itm) {
                $rows[] = [
                    'B2CL',
                    $nt['nt_num'],
                    $nt['nt_dt'],
                    $nt['ntty'],
                    $nt['pos'],
                    $nt['val'],
                    null,
                    $itm['itm_det']['rt'],
                    $itm['itm_det']['txval'],
                    $itm['itm_det']['csamt'],
                ];
            }
        }
        return $rows;
    }

    protected function excelExemp(array $nilAmounts): array
    {
        $rows = [];
        $order = ['INTRB2B', 'INTRAB2B', 'INTRB2C', 'INTRAB2C'];
        $descriptions = [];
        foreach (config('gstr1.exemp_rows') as $exemp) {
            $descriptions[$exemp['sply_ty']] = $exemp['description'];
        }
        foreach ($order as $splyTy) {
            $rows[] = [
                $descriptions[$splyTy] ?? ucfirst(strtolower($splyTy)),
                (float) round($nilAmounts[$splyTy] ?? 0.0, 2),
                0.0,
                0.0,
            ];
        }
        return $rows;
    }

    protected function excelHsn(array $groups): array
    {
        $rows = [];
        ksort($groups);
        foreach ($groups as $g) {
            $rows[] = [
                $g['hsn_sc'],
                $g['desc'],
                $g['uqc'],
                (float) round($g['qty'], 3),
                (float) round($g['val'], 2),
                (float) $g['rt'],
                (float) round($g['txval'], 2),
                (float) round($g['iamt'], 2),
                (float) round($g['camt'], 2),
                (float) round($g['samt'], 2),
                (float) round($g['csamt'], 2),
            ];
        }
        return $rows;
    }

    protected function excelDocs(array $docsRows): array
    {
        $rows = [];
        $natureMap = config('gstr1.doc_natures'); // 1,4,5
        foreach ($docsRows as $row) {
            $rows[] = [
                $natureMap[$row['doc_num']] ?? ('Doc ' . $row['doc_num']),
                $row['from'],
                $row['to'],
                $row['totnum'],
                $row['cancel'],
            ];
        }
        return $rows;
    }

    /* ====================================================================
     *  Summary values & preview builders
     * ==================================================================== */

    protected function summaryB2b(array $b2bGroups): array
    {
        $a = $c = $e = 0; $l = 0.0; $m = 0.0;
        $ctins = [];
        $inums = [];
        $vals = [];
        foreach ($b2bGroups as $ctin => $invs) {
            $ctins[$ctin] = true;
            foreach ($invs as $inv) {
                $inums[$inv['ctin'] ?? $ctin . '|' . $inv['inum']] = true;
                $vals[$inv['inum']] = $inv['val'];
                foreach ($inv['itms'] as $itm) {
                    $l = round($l + $itm['itm_det']['txval'], 2);
                    $m = round($m + $itm['itm_det']['csamt'], 2);
                }
            }
        }
        $e = array_sum(array_values($vals));
        return ['A' => count($ctins), 'C' => count($inums), 'E' => round($e, 2), 'L' => $l, 'M' => $m];
    }

    protected function summaryB2cl(array $b2clGroups): array
    {
        $a = 0; $c = 0; $g = 0.0; $h = 0.0;
        $inums = [];
        $vals = [];
        foreach ($b2clGroups as $pos => $invs) {
            foreach ($invs as $inv) {
                $inums[$inv['inum']] = true;
                $vals[$inv['inum']] = $inv['val'];
                foreach ($inv['itms'] as $itm) {
                    $g = round($g + $itm['itm_det']['txval'], 2);
                    $h = round($h + $itm['itm_det']['csamt'], 2);
                }
            }
        }
        return ['A' => count($inums), 'C' => round(array_sum(array_values($vals)), 2), 'G' => $g, 'H' => $h];
    }

    protected function summaryB2cs(array $b2csRows): array
    {
        $e = 0.0; $f = 0.0;
        foreach ($b2csRows as $row) {
            $e = round($e + $row['txval'], 2);
            $f = round($f + $row['csamt'], 2);
        }
        return ['E' => $e, 'F' => $f];
    }

    protected function summaryCdnr(array $cdnrGroups): array
    {
        $a = $c = 0; $i = 0.0; $l = 0.0; $m = 0.0;
        $ctins = [];
        $vals = [];
        foreach ($cdnrGroups as $ctin => $nts) {
            $ctins[$ctin] = true;
            foreach ($nts as $nt) {
                $vals[$nt['nt_num']] = $nt['val'];
                foreach ($nt['itms'] as $itm) {
                    $i = round($i + $itm['itm_det']['txval'], 2);
                    $l = round($l + $itm['itm_det']['txval'], 2);
                    $m = round($m + $itm['itm_det']['csamt'], 2);
                }
            }
        }
        return ['A' => count($ctins), 'C' => count($vals), 'I' => round(array_sum(array_values($vals)), 2), 'L' => $l, 'M' => $m];
    }

    protected function summaryCdnur(array $cdnurRows): array
    {
        $b = 0; $f = 0.0; $i = 0.0; $j = 0.0;
        $ntnums = [];
        $vals = [];
        foreach ($cdnurRows as $nt) {
            $ntnums[$nt['nt_num']] = true;
            $vals[$nt['nt_num']] = $nt['val'];
            foreach ($nt['itms'] as $itm) {
                $i = round($i + $itm['itm_det']['txval'], 2);
                $j = round($j + $itm['itm_det']['csamt'], 2);
            }
        }
        return ['B' => count($ntnums), 'F' => round(array_sum(array_values($vals)), 2), 'I' => $i, 'J' => $j];
    }

    protected function summaryExemp(array $nilAmounts): array
    {
        $order = ['INTRB2B', 'INTRAB2B', 'INTRB2C', 'INTRAB2C'];
        $b = $c = $d = 0.0;
        foreach ($order as $splyTy) {
            $b = round($b + ($nilAmounts[$splyTy] ?? 0.0), 2);
        }
        return ['B' => $b, 'C' => $c, 'D' => $d];
    }

    protected function summaryHsn(array $groups): array
    {
        $a = 0; $e = 0.0; $g = 0.0; $h = 0.0; $i = 0.0; $j = 0.0; $k = 0.0;
        foreach ($groups as $g2) {
            $a++;
            $e = round($e + $g2['val'], 2);
            $g = round($g + $g2['txval'], 2);
            $h = round($h + $g2['iamt'], 2);
            $i = round($i + $g2['camt'], 2);
            $j = round($j + $g2['samt'], 2);
            $k = round($k + $g2['csamt'], 2);
        }
        return ['A' => $a, 'E' => $e, 'G' => $g, 'H' => $h, 'I' => $i, 'J' => $j, 'K' => $k];
    }

    protected function summaryDocs(array $docsRows): array
    {
        $d = 0; $e = 0;
        foreach ($docsRows as $row) {
            $d += (int) $row['totnum'];
            $e += (int) $row['cancel'];
        }
        return ['D' => $d, 'E' => $e];
    }

    /* ---- preview builders ---- */

    protected function previewB2b(array $b2bGroups): array
    {
        $out = [];
        foreach ($b2bGroups as $ctin => $invs) {
            foreach ($invs as $inv) {
                foreach ($inv['itms'] as $itm) {
                    $out[] = [
                        'ctin' => $ctin,
                        'name' => '',
                        'inum' => $inv['inum'],
                        'date' => substr($inv['idt'], 6, 4) . '-' . substr($inv['idt'], 3, 2) . '-' . substr($inv['idt'], 0, 2),
                        'val' => $inv['val'],
                        'pos' => $inv['pos'],
                        'rate' => $itm['itm_det']['rt'],
                        'taxable_value' => $itm['itm_det']['txval'],
                        'cess' => $itm['itm_det']['csamt'],
                    ];
                }
            }
        }
        return $out;
    }

    protected function previewB2cl(array $b2clGroups): array
    {
        $out = [];
        foreach ($b2clGroups as $pos => $invs) {
            foreach ($invs as $inv) {
                foreach ($inv['itms'] as $itm) {
                    $out[] = [
                        'inum' => $inv['inum'],
                        'date' => substr($inv['idt'], 6, 4) . '-' . substr($inv['idt'], 3, 2) . '-' . substr($inv['idt'], 0, 2),
                        'val' => $inv['val'],
                        'pos' => $pos,
                        'rate' => $itm['itm_det']['rt'],
                        'taxable_value' => $itm['itm_det']['txval'],
                        'cess' => $itm['itm_det']['csamt'],
                    ];
                }
            }
        }
        return $out;
    }

    protected function previewB2cs(array $b2csRows): array
    {
        $out = [];
        foreach ($b2csRows as $row) {
            $out[] = [
                'sply_ty' => $row['sply_ty'],
                'pos' => $row['pos'],
                'typ' => 'OE',
                'rate' => $row['rt'],
                'taxable_value' => $row['txval'],
                'cess' => $row['csamt'],
                'integrated_tax' => $row['iamt'],
                'central_tax' => $row['camt'],
                'state_tax' => $row['samt'],
            ];
        }
        return $out;
    }

    protected function previewCdnr(array $cdnrGroups): array
    {
        $out = [];
        foreach ($cdnrGroups as $ctin => $nts) {
            foreach ($nts as $nt) {
                foreach ($nt['itms'] as $itm) {
                    $out[] = [
                        'ctin' => $ctin,
                        'ntty' => $nt['ntty'],
                        'nt_num' => $nt['nt_num'],
                        'date' => substr($nt['nt_dt'], 6, 4) . '-' . substr($nt['nt_dt'], 3, 2) . '-' . substr($nt['nt_dt'], 0, 2),
                        'val' => $nt['val'],
                        'pos' => $nt['pos'],
                        'rate' => $itm['itm_det']['rt'],
                        'taxable_value' => $itm['itm_det']['txval'],
                        'cess' => $itm['itm_det']['csamt'],
                    ];
                }
            }
        }
        return $out;
    }

    protected function previewCdnur(array $cdnurRows): array
    {
        $out = [];
        foreach ($cdnurRows as $nt) {
            foreach ($nt['itms'] as $itm) {
                $out[] = [
                    'typ' => $nt['typ'],
                    'ntty' => $nt['ntty'],
                    'nt_num' => $nt['nt_num'],
                    'date' => substr($nt['nt_dt'], 6, 4) . '-' . substr($nt['nt_dt'], 3, 2) . '-' . substr($nt['nt_dt'], 0, 2),
                    'val' => $nt['val'],
                    'pos' => $nt['pos'],
                    'rate' => $itm['itm_det']['rt'],
                    'taxable_value' => $itm['itm_det']['txval'],
                    'cess' => $itm['itm_det']['csamt'],
                ];
            }
        }
        return $out;
    }

    protected function previewNil(array $nilAmounts): array
    {
        $descriptions = [
            'INTRB2B' => 'Inter-State supplies to registered persons',
            'INTRAB2B' => 'Intra-State supplies to registered persons',
            'INTRB2C' => 'Inter-State supplies to unregistered persons',
            'INTRAB2C' => 'Intra-State supplies to unregistered persons',
        ];
        $out = [];
        foreach (['INTRB2B', 'INTRAB2B', 'INTRB2C', 'INTRAB2C'] as $splyTy) {
            $out[] = [
                'description' => $descriptions[$splyTy],
                'sply_ty' => $splyTy,
                'nil_amt' => round($nilAmounts[$splyTy] ?? 0.0, 2),
                'expt_amt' => 0.0,
                'ngsup_amt' => 0.0,
            ];
        }
        return $out;
    }

    protected function previewHsn(array $groups, bool $b2b): array
    {
        $out = [];
        ksort($groups);
        foreach ($groups as $g) {
            $out[] = [
                'hsn_sc' => $g['hsn_sc'],
                'desc' => $g['desc'],
                'uqc' => $g['uqc'],
                'qty' => round($g['qty'], 3),
                'rate' => $g['rt'],
                'taxable_value' => round($g['txval'], 2),
                'value' => round($g['val'], 2),
                'integrated_tax' => round($g['iamt'], 2),
                'central_tax' => round($g['camt'], 2),
                'state_tax' => round($g['samt'], 2),
                'cess' => round($g['csamt'], 2),
            ];
        }
        return $out;
    }

    protected function previewDocs(array $docsRows): array
    {
        $out = [];
        foreach ($docsRows as $row) {
            $out[] = [
                'nature' => $row['doc_num'],
                'from' => $row['from'],
                'to' => $row['to'],
                'totnum' => $row['totnum'],
                'cancel' => $row['cancel'],
                'net_issue' => $row['net_issue'],
            ];
        }
        return $out;
    }
}

/**
 * Collects warnings, groups by code, and sorts by severity.
 */
class WarningCollector
{
    protected array $items = [];
    protected array $byCode = [];

    public function add(string $level, string $code, string $message, array $examples = []): void
    {
        if (! isset($this->byCode[$code])) {
            $this->byCode[$code] = [
                'level' => $level,
                'code' => $code,
                'message' => $message,
                'count' => 0,
                'examples' => [],
            ];
            $this->items[] = &$this->byCode[$code];
        }
        $entry = &$this->byCode[$code];
        $entry['count']++;
        foreach ($examples as $ex) {
            if (! in_array($ex, $entry['examples'], true) && count($entry['examples']) < 8) {
                $entry['examples'][] = $ex;
            }
        }
    }

    public function all(): array
    {
        return array_values($this->byCode);
    }

    public function sorted(): array
    {
        $order = ['error' => 0, 'warning' => 1, 'info' => 2];
        $list = $this->all();
        usort($list, fn($a, $b) => ($order[$a['level']] ?? 9) <=> ($order[$b['level']] ?? 9));
        return $list;
    }
}
