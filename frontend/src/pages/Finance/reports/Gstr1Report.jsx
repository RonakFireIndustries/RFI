import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileText, AlertTriangle, ShieldAlert, Loader2 } from 'lucide-react';
import api from '../../../services/api';
import { formatMoney } from '../../../utils/finance';
import {
  INPUT, LABEL, BTN_PRIMARY, BTN_SECONDARY, Panel, Field, ErrorBanner,
  SummaryTiles, TableHead, Amount, Cell, firstError, formatDate,
} from './shared';

/*
 * GSTR-1 outward-supplies return.
 *
 * Builds the preview (sales / credit / debit notes for the period), then offers
 * two downloads:
 *   * .xlsx — Offline Tool-importable workbook (21 worksheets, official V2.2 layout).
 *   * .json   — raw Offline Tool / GST portal upload JSON (blocked when the seller
 *               GSTIN is missing or invalid → 422).
 *
 * The backend validates `month` (YYYY-MM), `include_draft`, `include_legacy`,
 * `number_source`. `api.getBlob` takes no config object — query strings are
 * appended to the URL.
 */

const SECTIONS = [
  { key: 'b2b', label: 'B2B Invoices', table: '4A / 4B' },
  { key: 'b2cl', label: 'B2CL Invoices', table: '5' },
  { key: 'b2cs', label: 'B2CS Invoices', table: '7' },
  { key: 'cdnr', label: 'CDN (Registered)', table: '9B' },
  { key: 'cdnur', label: 'CDN (Unregistered)', table: '9B' },
  { key: 'nil', label: 'Nil Rated', table: '8' },
  { key: 'hsn_b2b', label: 'HSN (B2B)', table: '12' },
  { key: 'hsn_b2c', label: 'HSN (B2C)', table: '12' },
  { key: 'docs', label: 'Documents Issued', table: '13' },
];

const SEVERITY_STYLE = {
  error: 'bg-red-50 text-red-800 border border-red-200',
  warning: 'bg-amber-50 text-amber-800 border border-amber-200',
  info: 'bg-blue-50 text-blue-800 border border-blue-200',
};

const defaultMonth = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
};

const fpFromMonth = (month) => {
  if (!month) return '';
  const [y, m] = month.split('-');
  return `${m}${y}`;
};

const Gstr1Report = () => {
  const [filters, setFilters] = useState({
    month: defaultMonth(),
    include_draft: false,
    include_legacy: true,
    number_source: 'voucher_no',
  });
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('b2b');

  const params = useMemo(() => {
    const p = new URLSearchParams();
    if (filters.month) p.set('month', filters.month);
    // Laravel's `boolean` rule accepts 1/0/'1'/'0' — NOT the strings 'true'/'false'.
    p.set('include_draft', filters.include_draft ? '1' : '0');
    p.set('include_legacy', filters.include_legacy ? '1' : '0');
    p.set('number_source', filters.number_source);
    return p.toString();
  }, [filters.month, filters.include_draft, filters.include_legacy, filters.number_source]);

  const generatePreview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/gstr1/preview?${params}`);
      const data = res.data?.data ?? res.data;
      setPreview(data);
    } catch (err) {
      setPreview(null);
      setError(firstError(err));
    } finally {
      setLoading(false);
    }
  }, [params]);

  useEffect(() => {
    generatePreview();
  }, [generatePreview]);

  const company = preview?.company ?? null;
  const isValidForUpload = preview?.is_valid_for_upload ?? false;
  const totals = preview?.totals ?? {};
  const sections = preview?.sections ?? [];
  const warnings = preview?.warnings ?? [];
  const fp = preview?.fp ?? fpFromMonth(filters.month);

  const downloadExcel = async () => {
    setDownloading(true);
    try {
      const blob = await api.getBlob(`/gstr1/export/excel?${params}`);
      const gstin = (company?.gstin ?? '').replace(/[^A-Za-z0-9]/g, '');
      const filename = gstin ? `GSTR1_${gstin}_${fp}.xlsx` : `GSTR1_${fp}.xlsx`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err?.message || 'Excel download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const downloadJson = async () => {
    if (!isValidForUpload) {
      setError('Seller GSTIN is missing or invalid. Fix it in Company Settings before downloading the JSON.');
      return;
    }
    setDownloading(true);
    try {
      const blob = await api.getBlob(`/gstr1/export/json?${params}`);
      const gstin = (company?.gstin ?? '').replace(/[^A-Za-z0-9]/g, '');
      const filename = gstin ? `GSTR1_${gstin}_${fp}.json` : `GSTR1_${fp}.json`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err?.message || 'JSON download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const rowsForKey = (key) => {
    if (!preview?.preview) return [];
    return preview.preview[key] ?? [];
  };

  const severityCount = (level) => warnings.filter((w) => w.level === level).length;

  return (
    <div className="space-y-5">
      <ErrorBanner error={error} />

      {/* Filters + actions */}
      <Panel
        title="GSTR-1 — Outward Supplies Return"
        subtitle="Generate the GSTR-1 workbook and JSON for the GST Offline Tool / portal from sales, credit-note and debit-note data."
        right={
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Month (YYYY-MM)">
              <input
                type="month"
                value={filters.month}
                onChange={(e) => setFilters({ ...filters, month: e.target.value })}
                className={INPUT}
              />
            </Field>
            <Field label="Include draft">
              <input
                type="checkbox"
                checked={filters.include_draft}
                onChange={(e) => setFilters({ ...filters, include_draft: e.target.checked })}
                className="w-4 h-4 rounded border-gray-300 text-orange-500 focus:ring-orange-500"
              />
            </Field>
            <Field label="Include legacy invoices">
              <input
                type="checkbox"
                checked={filters.include_legacy}
                onChange={(e) => setFilters({ ...filters, include_legacy: e.target.checked })}
                className="w-4 h-4 rounded border-gray-300 text-orange-500 focus:ring-orange-500"
              />
            </Field>
            <Field label="Document number">
              <select
                value={filters.number_source}
                onChange={(e) => setFilters({ ...filters, number_source: e.target.value })}
                className={INPUT}
              >
                <option value="voucher_no">Voucher number</option>
                <option value="reference_no">Reference number</option>
              </select>
            </Field>
            <button
              type="button"
              onClick={generatePreview}
              disabled={loading}
              className={BTN_PRIMARY}
            >
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Generate preview
            </button>
          </div>
        }
      >
        {company && (
          <div className="px-5 pt-3 pb-5 border-t border-gray-100">
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <div>
                <div className="font-semibold text-gray-900">{company.name || 'Company'}</div>
                <div className="text-xs text-gray-500">
                  GSTIN: {company.gstin || '(not set)'} · {company.state_label || 'State not set'}
                </div>
              </div>
              <div className={`px-2 py-1 rounded text-xs font-semibold border ${
                isValidForUpload
                  ? 'bg-green-50 text-green-700 border-green-200'
                  : 'bg-red-50 text-red-700 border-red-200'
              }`}>
                {isValidForUpload ? 'Valid for JSON upload' : 'Fix GSTIN for JSON'}
              </div>
              <div className="text-xs text-gray-500">
                Period: {formatDate(`${filters.month}-01`)} ·{' '}
                {filters.month ? fpFromMonth(filters.month) : ''}
              </div>
              <div className="text-xs text-gray-500">
                B2CL threshold: ₹{Number(preview?.options?.b2cl_threshold ?? 0).toLocaleString()}
              </div>
            </div>
          </div>
        )}
        {/* Summary tiles */}
        <div className="px-5 pt-4 pb-5 grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-gray-50 rounded-lg p-3">
            <div className="text-[11px] uppercase tracking-wide opacity-70">Taxable value</div>
            <div className="text-lg font-semibold text-gray-900">{formatMoney(totals.taxable_value ?? 0)}</div>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <div className="text-[11px] uppercase tracking-wide opacity-70">Output tax</div>
            <div className="text-lg font-semibold text-gray-900">
              {formatMoney(((totals.igst ?? 0) + (totals.cgst ?? 0) + (totals.sgst ?? 0)))}
            </div>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <div className="text-[11px] uppercase tracking-wide opacity-70">Nil-rated value</div>
            <div className="text-lg font-semibold text-gray-900">{formatMoney(totals.nil_rated_value ?? 0)}</div>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <div className="text-[11px] uppercase tracking-wide opacity-70">Notes value</div>
            <div className="text-lg font-semibold text-gray-900">{formatMoney(totals.notes_value ?? 0)}</div>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <div className="text-[11px] uppercase tracking-wide opacity-70">Docs net issued</div>
            <div className="text-lg font-semibold text-gray-900">{totals.docs_net_issued ?? 0}</div>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <div className="text-[11px] uppercase tracking-wide opacity-70">Docs cancelled</div>
            <div className="text-lg font-semibold text-gray-900">{totals.docs_cancelled ?? 0}</div>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <div className="text-[11px] uppercase tracking-wide opacity-70">Invoices</div>
            <div className="text-lg font-semibold text-gray-900">{totals.invoice_count ?? 0}</div>
          </div>
          <div className="bg-gray-50 rounded-lg p-3">
            <div className="text-[11px] uppercase tracking-wide opacity-70">Warnings</div>
            <div className="text-lg font-semibold text-gray-900">{warnings.length}</div>
          </div>
        </div>

        {/* Section summary */}
        <div className="px-5 pb-5">
          <table className="w-full text-sm">
            <TableHead columns={[
              { label: 'Section', align: 'left' },
              { label: 'Table', align: 'left' },
              { label: 'Documents', align: 'right' },
              { label: 'Rows', align: 'right' },
            ]} />
            <tbody className="divide-y divide-gray-100">
              {sections.map((section) => (
                <tr key={section.key} className="text-sm">
                  <Cell className="font-medium text-gray-700">{section.label}</Cell>
                  <Cell className="text-gray-500">{section.table}</Cell>
                  <Amount value={section.doc_count ?? 0} />
                  <Amount value={section.row_count ?? 0} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Downloads */}
        <div className="px-5 pt-4 pb-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={downloadExcel}
            disabled={downloading || !preview}
            className={`${BTN_PRIMARY} ${!preview ? 'opacity-50' : ''}`}
          >
            <Download className="w-4 h-4 mr-2" /> Download Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={downloadJson}
            disabled={downloading || !preview || !isValidForUpload}
            className={`${BTN_SECONDARY} ${!preview || !isValidForUpload ? 'opacity-50' : ''}`}
          >
            <FileText className="w-4 h-4 mr-2" /> Download JSON (.json)
          </button>
          {!isValidForUpload && preview && (
            <span className="text-xs text-red-600 flex items-center gap-1">
              <ShieldAlert className="w-3 h-3" /> JSON blocked — seller GSTIN invalid
            </span>
          )}
        </div>

        {/* Guidance banner */}
        <div className="px-5 pt-3 pb-4 bg-amber-50 border border-amber-200 rounded-lg">
          <AlertTriangle className="w-4 h-4 mr-2 text-amber-600" />
          <span className="text-sm text-amber-700">
            The Offline Tool Excel import ignores Table 8 (exemp) and Table 13 (docs) — prefer the{' '}
            <strong>JSON download</strong> for those tables, or enter them manually after importing Excel. Log into the
            Offline Tool with the same company GSTIN/state so recomputed tax matches; JSON keeps the exact booked taxes.
            Excel group import overwrites any data already in the Offline Tool.
          </span>
        </div>
      </Panel>

      {/* Warnings */}
      {warnings.length > 0 && (
        <Panel title="Validation warnings" right={<span className="text-xs text-gray-400">{warnings.length} item(s)</span>}>
          <div className="px-5 pb-5 space-y-2">
            {warnings.map((w) => (
              <div
                key={w.code}
                className={`rounded-lg border p-3 text-sm ${SEVERITY_STYLE[w.level] ?? SEVERITY_STYLE.info}`}
              >
                <div className="flex items-start gap-2">
                  <div className="font-semibold">{w.code}</div>
                  <div className="flex-1">{w.message}</div>
                  <span className="text-xs font-bold">{w.count}</span>
                </div>
                {w.examples && w.examples.length > 0 && (
                  <div className="mt-1 text-xs text-gray-500 ml-8">
                    Examples: {w.examples.join('; ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Panel>
      )}

      {/* Preview tabs */}
      {preview && (
        <>
          <div className="border-b border-gray-200 overflow-x-auto">
            <nav className="flex gap-1 min-w-max">
              {SECTIONS.map((section) => (
                <button
                  key={section.key}
                  type="button"
                  onClick={() => setActiveTab(section.key)}
                  className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${
                    activeTab === section.key
                      ? 'border-orange-500 text-orange-600'
                      : 'border-transparent text-gray-500 hover:text-gray-800 hover:border-gray-300'
                  }`}
                >
                  {section.label}
                </button>
              ))}
            </nav>
          </div>
          <div key={activeTab}>
          {activeTab === 'b2b' && (
            <table className="w-full text-sm">
              <TableHead columns={[
                { label: 'GSTIN', align: 'left' },
                { label: 'Invoice no.', align: 'left' },
                { label: 'Date', align: 'left' },
                { label: 'Value', align: 'right' },
                { label: 'POS', align: 'left' },
                { label: 'Rate %', align: 'right' },
                { label: 'Taxable', align: 'right' },
                { label: 'Cess', align: 'right' },
              ]} />
              <tbody className="divide-y divide-gray-100">
                {rowsForKey('b2b').map((row, i) => (
                  <tr key={i}>
                    <Cell>{row.ctin}</Cell>
                    <Cell>{row.inum}</Cell>
                    <Cell>{formatDate(row.date)}</Cell>
                    <Amount value={row.val} />
                    <Cell>{row.pos}</Cell>
                    <Amount value={row.rate} />
                    <Amount value={row.taxable_value} />
                    <Amount value={row.cess} />
                  </tr>
                ))}
                {rowsForKey('b2b').length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-gray-500">
                      No B2B invoices.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {activeTab === 'b2cl' && (
            <table className="w-full text-sm">
              <TableHead columns={[
                { label: 'Invoice no.', align: 'left' },
                { label: 'Date', align: 'left' },
                { label: 'Value', align: 'right' },
                { label: 'POS', align: 'left' },
                { label: 'Rate %', align: 'right' },
                { label: 'Taxable', align: 'right' },
                { label: 'Cess', align: 'right' },
              ]} />
              <tbody className="divide-y divide-gray-100">
                {rowsForKey('b2cl').map((row, i) => (
                  <tr key={i}>
                    <Cell>{row.inum}</Cell>
                    <Cell>{formatDate(row.date)}</Cell>
                    <Amount value={row.val} />
                    <Cell>{row.pos}</Cell>
                    <Amount value={row.rate} />
                    <Amount value={row.taxable_value} />
                    <Amount value={row.cess} />
                  </tr>
                ))}
                {rowsForKey('b2cl').length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-gray-500">
                      No B2CL invoices.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {activeTab === 'b2cs' && (
            <table className="w-full text-sm">
              <TableHead columns={[
                { label: 'Supply type', align: 'left' },
                { label: 'POS', align: 'left' },
                { label: 'Rate %', align: 'right' },
                { label: 'Taxable', align: 'right' },
                { label: 'IGST', align: 'right' },
                { label: 'CGST', align: 'right' },
                { label: 'SGST', align: 'right' },
                { label: 'Cess', align: 'right' },
              ]} />
              <tbody className="divide-y divide-gray-100">
                {rowsForKey('b2cs').map((row, i) => (
                  <tr key={i}>
                    <Cell>{row.sply_ty}</Cell>
                    <Cell>{row.pos}</Cell>
                    <Amount value={row.rate} />
                    <Amount value={row.taxable_value} />
                    <Amount value={row.integrated_tax} />
                    <Amount value={row.central_tax} />
                    <Amount value={row.state_tax} />
                    <Amount value={row.cess} />
                  </tr>
                ))}
                {rowsForKey('b2cs').length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-gray-500">
                      No B2CS invoices.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {activeTab === 'cdnr' && (
            <table className="w-full text-sm">
              <TableHead columns={[
                { label: 'GSTIN', align: 'left' },
                { label: 'Note type', align: 'left' },
                { label: 'Note no.', align: 'left' },
                { label: 'Date', align: 'left' },
                { label: 'Value', align: 'right' },
                { label: 'POS', align: 'left' },
                { label: 'Rate %', align: 'right' },
                { label: 'Taxable', align: 'right' },
                { label: 'Cess', align: 'right' },
              ]} />
              <tbody className="divide-y divide-gray-100">
                {rowsForKey('cdnr').map((row, i) => (
                  <tr key={i}>
                    <Cell>{row.ctin}</Cell>
                    <Cell>{row.ntty}</Cell>
                    <Cell>{row.nt_num}</Cell>
                    <Cell>{formatDate(row.date)}</Cell>
                    <Amount value={row.val} />
                    <Cell>{row.pos}</Cell>
                    <Amount value={row.rate} />
                    <Amount value={row.taxable_value} />
                    <Amount value={row.cess} />
                  </tr>
                ))}
                {rowsForKey('cdnr').length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center text-gray-500">
                      No registered credit/debit notes.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {activeTab === 'cdnur' && (
            <table className="w-full text-sm">
              <TableHead columns={[
                { label: 'Note type', align: 'left' },
                { label: 'Note no.', align: 'left' },
                { label: 'Date', align: 'left' },
                { label: 'Value', align: 'right' },
                { label: 'POS', align: 'left' },
                { label: 'Rate %', align: 'right' },
                { label: 'Taxable', align: 'right' },
                { label: 'Cess', align: 'right' },
              ]} />
              <tbody className="divide-y divide-gray-100">
                {rowsForKey('cdnur').map((row, i) => (
                  <tr key={i}>
                    <Cell>{row.ntty}</Cell>
                    <Cell>{row.nt_num}</Cell>
                    <Cell>{formatDate(row.date)}</Cell>
                    <Amount value={row.val} />
                    <Cell>{row.pos}</Cell>
                    <Amount value={row.rate} />
                    <Amount value={row.taxable_value} />
                    <Amount value={row.cess} />
                  </tr>
                ))}
                {rowsForKey('cdnur').length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-gray-500">
                      No unregistered credit/debit notes.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {activeTab === 'nil' && (
            <table className="w-full text-sm">
              <TableHead columns={[
                { label: 'Description', align: 'left' },
                { label: 'Supply type', align: 'left' },
                { label: 'Nil rated', align: 'right' },
                { label: 'Exempted', align: 'right' },
                { label: 'Non-GST', align: 'right' },
              ]} />
              <tbody className="divide-y divide-gray-100">
                {rowsForKey('nil').map((row, i) => (
                  <tr key={i}>
                    <Cell>{row.description}</Cell>
                    <Cell>{row.sply_ty}</Cell>
                    <Amount value={row.nil_amt} />
                    <Amount value={row.expt_amt} />
                    <Amount value={row.ngsup_amt} />
                  </tr>
                ))}
                {rowsForKey('nil').length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-gray-500">
                      No nil-rated supplies.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {activeTab === 'hsn_b2b' && (
            <table className="w-full text-sm">
              <TableHead columns={[
                { label: 'HSN', align: 'left' },
                { label: 'Description', align: 'left' },
                { label: 'UQC', align: 'left' },
                { label: 'Qty', align: 'right' },
                { label: 'Rate %', align: 'right' },
                { label: 'Taxable', align: 'right' },
                { label: 'Value', align: 'right' },
                { label: 'IGST', align: 'right' },
                { label: 'CGST', align: 'right' },
                { label: 'SGST', align: 'right' },
                { label: 'Cess', align: 'right' },
              ]} />
              <tbody className="divide-y divide-gray-100">
                {rowsForKey('hsn_b2b').map((row, i) => (
                  <tr key={i}>
                    <Cell>{row.hsn_sc}</Cell>
                    <Cell>{row.desc}</Cell>
                    <Cell>{row.uqc}</Cell>
                    <Amount value={row.qty} />
                    <Amount value={row.rate} />
                    <Amount value={row.taxable_value} />
                    <Amount value={row.value} />
                    <Amount value={row.integrated_tax} />
                    <Amount value={row.central_tax} />
                    <Amount value={row.state_tax} />
                    <Amount value={row.cess} />
                  </tr>
                ))}
                {rowsForKey('hsn_b2b').length === 0 && (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-gray-500">
                      No B2B HSN lines.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {activeTab === 'hsn_b2c' && (
            <table className="w-full text-sm">
              <TableHead columns={[
                { label: 'HSN', align: 'left' },
                { label: 'Description', align: 'left' },
                { label: 'UQC', align: 'left' },
                { label: 'Qty', align: 'right' },
                { label: 'Rate %', align: 'right' },
                { label: 'Taxable', align: 'right' },
                { label: 'Value', align: 'right' },
                { label: 'IGST', align: 'right' },
                { label: 'CGST', align: 'right' },
                { label: 'SGST', align: 'right' },
                { label: 'Cess', align: 'right' },
              ]} />
              <tbody className="divide-y divide-gray-100">
                {rowsForKey('hsn_b2c').map((row, i) => (
                  <tr key={i}>
                    <Cell>{row.hsn_sc}</Cell>
                    <Cell>{row.desc}</Cell>
                    <Cell>{row.uqc}</Cell>
                    <Amount value={row.qty} />
                    <Amount value={row.rate} />
                    <Amount value={row.taxable_value} />
                    <Amount value={row.value} />
                    <Amount value={row.integrated_tax} />
                    <Amount value={row.central_tax} />
                    <Amount value={row.state_tax} />
                    <Amount value={row.cess} />
                  </tr>
                ))}
                {rowsForKey('hsn_b2c').length === 0 && (
                  <tr>
                    <td colSpan={11} className="px-4 py-10 text-center text-gray-500">
                      No B2C HSN lines.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {activeTab === 'docs' && (
            <table className="w-full text-sm">
              <TableHead columns={[
                { label: 'Nature', align: 'left' },
                { label: 'From', align: 'left' },
                { label: 'To', align: 'left' },
                { label: 'Total', align: 'right' },
                { label: 'Cancelled', align: 'right' },
                { label: 'Net issued', align: 'right' },
              ]} />
              <tbody className="divide-y divide-gray-100">
                {rowsForKey('docs').map((row, i) => (
                  <tr key={i}>
                    <Cell>{row.nature}</Cell>
                    <Cell>{row.from}</Cell>
                    <Cell>{row.to}</Cell>
                    <Amount value={row.totnum} />
                    <Amount value={row.cancel} />
                    <Amount value={row.net_issue} />
                  </tr>
                ))}
                {rowsForKey('docs').length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-gray-500">
                      No documents issued.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </>)}
    </div>
  );

};





export default Gstr1Report;
