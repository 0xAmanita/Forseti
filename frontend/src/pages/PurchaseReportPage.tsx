import { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';
import {
  formatCurrency,
  formatDate,
  exportPurchaseReportCsv,
  exportPurchaseReportXlsx,
} from '../utils/reportExport';
import type { PurchaseReport, ReportPurchaseInvoiceStatus } from '../utils/reportExport';

type StatusFilter = 'ALL' | ReportPurchaseInvoiceStatus;

interface SupplierOption {
  supplierId: string;
  name: string;
  registeredName: string;
}

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'POSTED', label: 'Posted' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const statusColors: Record<ReportPurchaseInvoiceStatus, string> = {
  DRAFT: '#854d0e',
  POSTED: '#065f46',
  CANCELLED: '#991b1b',
};

interface SummaryStat {
  label: string;
  value: number;
  highlight?: boolean;
}

function SummaryCard({ stat }: { stat: SummaryStat }) {
  return (
    <div
      className={`rounded-[10px] px-[18px] py-4 ${
        stat.highlight ? 'border border-sky-500 bg-[#0c2433]' : 'border border-slate-700 bg-slate-900'
      }`}
    >
      <div className="mb-2 text-[11px] uppercase tracking-[0.5px] text-slate-400">
        {stat.label}
      </div>
      <div className={`text-xl font-bold ${stat.highlight ? 'text-sky-400' : 'text-slate-100'}`}>
        {formatCurrency(stat.value)}
      </div>
    </div>
  );
}

const inputStyle =
  'w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-[13px] box-border text-slate-100';

const labelStyle = 'mb-1 block text-[11px] font-medium text-slate-400';

const fieldErrorStyle = 'mt-1 text-[11px] text-[#f87171]';

export default function PurchaseReportPage() {
  const today = new Date();
  const [dateFrom, setDateFrom] = useState<string>(
    new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10)
  );
  const [dateTo, setDateTo] = useState<string>(today.toISOString().slice(0, 10));
  const [supplierId, setSupplierId] = useState<string>('');
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [status, setStatus] = useState<StatusFilter>('ALL');

  const [fieldErrors, setFieldErrors] = useState<{ dateFrom?: string; dateTo?: string }>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [report, setReport] = useState<PurchaseReport | null>(null);
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const fetchSuppliers = useCallback(async () => {
    try {
      const res = await api.listSuppliers({ isActive: true, limit: 100 });
      const items = res.success && res.data?.items ? res.data.items : [];
      setSuppliers(
        items.map((s: SupplierOption) => ({
          supplierId: s.supplierId,
          name: s.registeredName || s.name,
        }))
      );
    } catch {
      setSuppliers([]);
    }
  }, []);

  useEffect(() => {
    fetchSuppliers();
  }, [fetchSuppliers]);

  const buildParams = (): Record<string, string> => {
    const params: Record<string, string> = {};
    if (dateFrom) params.dateFrom = dateFrom;
    if (dateTo) params.dateTo = dateTo;
    if (supplierId) params.supplierId = supplierId;
    if (status !== 'ALL') params.status = status;
    return params;
  };

  const runReport = useCallback(async (params: Record<string, string>) => {
    setLoading(true);
    setLoadError(null);
    setReport(null);
    setExportNotice(null);
    try {
      const res = await api.getPurchaseReport(params);
      if (res.success && res.data) {
        setReport(res.data);
      } else {
        setLoadError(res.error || 'Unable to load purchase report.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load purchase report.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Load the report immediately with the default reporting period (current
  // month-to-date) without requiring the user to click Apply Filters first.
  useEffect(() => {
    runReport({ dateFrom, dateTo });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const validate = (): boolean => {
    const errors: { dateFrom?: string; dateTo?: string } = {};
    if (!dateFrom) errors.dateFrom = 'Start date is required.';
    if (!dateTo) errors.dateTo = 'End date is required.';
    if (dateFrom && isNaN(new Date(dateFrom).getTime())) errors.dateFrom = 'Start date is invalid.';
    if (dateTo && isNaN(new Date(dateTo).getTime())) errors.dateTo = 'End date is invalid.';
    if (dateFrom && dateTo && !errors.dateFrom && !errors.dateTo && dateFrom > dateTo) {
      errors.dateTo = 'End date must be on or after the start date.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleApply = async () => {
    if (!validate()) return;
    await runReport(buildParams());
  };

  const handleReset = async () => {
    const defaults = {
      dateFrom: new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10),
      dateTo: today.toISOString().slice(0, 10),
    };
    setDateFrom(defaults.dateFrom);
    setDateTo(defaults.dateTo);
    setSupplierId('');
    setStatus('ALL');
    setFieldErrors({});
    setLoadError(null);
    setReport(null);
    setExportNotice(null);
    await runReport(defaults);
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    if (!report) return;
    setExporting(format);
    setExportNotice(null);
    try {
      if (format === 'csv') {
        exportPurchaseReportCsv(report);
      } else {
        exportPurchaseReportXlsx(report);
      }
      setExportNotice(`Report exported as ${format === 'csv' ? 'CSV' : 'Excel'}.`);
      setTimeout(() => setExportNotice(null), 4000);
    } catch {
      setExportNotice('Export failed. Please try again.');
      setTimeout(() => setExportNotice(null), 4000);
    } finally {
      setExporting(null);
    }
  };

  const hasData = report !== null;
  const noTransactions = hasData && report.transactions.length === 0;

  const summaryStats: SummaryStat[] = hasData
    ? [
        { label: 'Total Purchases', value: report.summary.totalPurchases, highlight: true },
        { label: 'Taxable Purchases', value: report.summary.taxablePurchases },
        { label: 'Input VAT', value: report.summary.inputVat },
        { label: 'Claimable Input VAT', value: report.summary.claimableInputVat },
        { label: 'Expanded Withholding Tax', value: report.summary.expandedWithholdingTax },
        { label: 'Net Payable', value: report.summary.netPayable },
      ]
    : [];

  return (
    <div className="text-slate-100">
      <div className="mb-6">
        <h1 className="m-0 mb-1 text-2xl font-bold text-slate-50">Purchase Report</h1>
        <p className="m-0 text-sm text-slate-400">
          Review supplier purchases, Input VAT, and withholding tax (EWT) for a selected reporting period.
        </p>
      </div>

      {/* Filters */}
      <div className="mb-6 rounded-[10px] border border-slate-700 bg-slate-900 p-5">
        <h3 className="m-0 mb-4 text-xs uppercase tracking-[0.5px] text-slate-400">
          Reporting Filters
        </h3>
        <div
          className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4"
        >
          <div>
            <label htmlFor="pur-dateFrom" className={labelStyle}>Date From</label>
            <input
              id="pur-dateFrom"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className={inputStyle}
            />
            {fieldErrors.dateFrom && <div className={fieldErrorStyle}>{fieldErrors.dateFrom}</div>}
          </div>
          <div>
            <label htmlFor="pur-dateTo" className={labelStyle}>Date To</label>
            <input
              id="pur-dateTo"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className={inputStyle}
            />
            {fieldErrors.dateTo && <div className={fieldErrorStyle}>{fieldErrors.dateTo}</div>}
          </div>
          <div>
            <label htmlFor="pur-supplier" className={labelStyle}>Supplier</label>
            <select
              id="pur-supplier"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className={inputStyle}
            >
              <option value="">All Suppliers</option>
              {suppliers.map((s) => (
                <option key={s.supplierId} value={s.supplierId}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="pur-status" className={labelStyle}>Invoice Status</label>
            <select id="pur-status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className={inputStyle}>
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="primary" type="button" onClick={handleApply} disabled={loading}>
            {loading ? 'Loading...' : 'Apply Filters'}
          </Button>
          <Button variant="secondary" type="button" onClick={handleReset} disabled={loading}>
            Reset
          </Button>
        </div>
      </div>

      {loadError && (
        <div className="mb-6 rounded-lg bg-red-900 px-4 py-3.5 text-red-300">
          <div className="mb-1 font-bold">Unable to load purchase report</div>
          <div className="mb-3 text-[13px]">
            Something went wrong while retrieving the purchase report. Please try again.
          </div>
          <Button variant="danger" size="sm" type="button" onClick={handleApply}>
            Try Again
          </Button>
        </div>
      )}

      {loading && (
        <div role="status" className="p-12 text-center text-slate-400">
          Loading purchase report...
        </div>
      )}

      {hasData && (
        <>
          {/* Purchase summary */}
          <section className="mb-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="m-0 text-base font-bold text-slate-50">Purchase Summary</h2>
              <span className="text-xs text-slate-400">
                {report.transactions.length} transaction(s) · {formatDate(report.dateFrom)} → {formatDate(report.dateTo)}
              </span>
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
              {summaryStats.map((stat) => (
                <SummaryCard key={stat.label} stat={stat} />
              ))}
            </div>
          </section>

          {/* Input VAT summary */}
          <section className="mb-6">
            <h2 className="m-0 mb-3 text-base font-bold text-slate-50">Input VAT Summary</h2>
            <div className="overflow-hidden rounded-[10px] border border-slate-700 bg-slate-900">
              <div className="flex justify-between border-b border-slate-700 px-[18px] py-3 text-[13px]">
                <span className="text-slate-300">Input VAT</span>
                <span className="font-semibold text-slate-100">{formatCurrency(report.summary.inputVat)}</span>
              </div>
              <div className="flex justify-between px-[18px] py-3 text-[13px]">
                <span className="text-slate-300">Claimable Input VAT</span>
                <span className="font-semibold text-slate-100">{formatCurrency(report.summary.claimableInputVat)}</span>
              </div>
            </div>
          </section>

          {/* Transactions */}
          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="m-0 text-base font-bold text-slate-50">Purchase Transactions</h2>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="success"
                  onClick={() => handleExport('csv')}
                  disabled={exporting !== null || report.transactions.length === 0}
                >
                  {exporting === 'csv' ? 'Exporting...' : 'Export CSV'}
                </Button>
                <Button
                  type="button"
                  variant="success"
                  onClick={() => handleExport('xlsx')}
                  disabled={exporting !== null || report.transactions.length === 0}
                >
                  {exporting === 'xlsx' ? 'Exporting...' : 'Export Excel'}
                </Button>
              </div>
            </div>

            {exportNotice && (
              <div className="mb-3 rounded-md bg-[#14532d] px-4 py-2.5 text-[13px] text-green-300">
                {exportNotice}
              </div>
            )}

            {noTransactions ? (
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-12 text-center">
                <p className="m-0 mb-2 text-base font-semibold text-slate-400">No purchase transactions found</p>
                <p className="m-0 text-[13px] text-slate-500">
                  There are no purchases matching the selected reporting period and filters.
                </p>
                <p className="m-0 mt-2 text-[13px] text-slate-600">Try adjusting your filters or selecting another date range.</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-[10px] border border-slate-700 bg-slate-900">
                <table className="w-full min-w-[1080px] border-collapse">
                  <thead>
                    <tr className="bg-slate-950">
                      {['Invoice', 'Date', 'Supplier', 'Total Purchases', 'Taxable Purchases', 'Input VAT', 'Claimable VAT', 'EWT', 'Net Payable', 'Status'].map((h, i) => (
                        <th
                          key={h}
                          className={`border-b border-slate-700 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.5px] text-slate-500 ${
                            i >= 3 ? 'text-right' : 'text-left'
                          }`}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.transactions.map((t) => (
                      <tr key={t.purchaseInvoiceId} className="transition-colors duration-150">
                        <td className="border-b border-slate-900 p-3 text-[13px] font-semibold text-slate-200">
                          {t.invoiceNumber}
                        </td>
                        <td className="border-b border-slate-900 p-3 text-[13px] text-slate-400">
                          {formatDate(t.invoiceDate)}
                        </td>
                        <td className="border-b border-slate-900 p-3 text-[13px] text-slate-300">
                          {t.supplierName}
                        </td>
                        <td className="border-b border-slate-900 p-3 text-right text-[13px] font-bold text-sky-400">
                          {formatCurrency(t.totalPurchases)}
                        </td>
                        <td className="border-b border-slate-900 p-3 text-right text-[13px] text-slate-200">
                          {formatCurrency(t.taxablePurchases)}
                        </td>
                        <td className={`border-b border-slate-900 p-3 text-right text-[13px] ${t.inputVat > 0 ? 'text-[#c084fc]' : 'text-slate-400'}`}>
                          {formatCurrency(t.inputVat)}
                        </td>
                        <td className={`border-b border-slate-900 p-3 text-right text-[13px] ${t.claimableInputVat > 0 ? 'text-emerald-400' : 'text-slate-400'}`}>
                          {formatCurrency(t.claimableInputVat)}
                        </td>
                        <td className={`border-b border-slate-900 p-3 text-right text-[13px] ${t.expandedWithholdingTax > 0 ? 'text-[#fbbf24]' : 'text-slate-400'}`}>
                          {formatCurrency(t.expandedWithholdingTax)}
                        </td>
                        <td className="border-b border-slate-900 p-3 text-right text-[13px] text-slate-200">
                          {formatCurrency(t.netPayable)}
                        </td>
                        <td className="border-b border-slate-900 p-3 text-left text-[13px]">
                          <span style={{ background: statusColors[t.status] }} className="rounded px-2 py-0.5 text-[11px] font-semibold text-white">
                            {t.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}