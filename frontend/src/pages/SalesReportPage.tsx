import { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import CustomerAutocomplete from '../components/CustomerAutocomplete';
import type { CustomerItem } from '../components/CustomerAutocomplete';
import Button from '../components/Button';
import {
  formatCurrency,
  formatDate,
  exportSalesReportCsv,
  exportSalesReportXlsx,
} from '../utils/reportExport';
import type { SalesReport, ReportInvoiceStatus } from '../utils/reportExport';

type StatusFilter = 'ALL' | ReportInvoiceStatus;

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'ISSUED', label: 'Issued' },
  { value: 'VOID', label: 'Void' },
];

const statusColors: Record<ReportInvoiceStatus, string> = {
  DRAFT: '#854d0e',
  ISSUED: '#065f46',
  VOID: '#7f1d1d',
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

export default function SalesReportPage() {
  const today = new Date();
  const [dateFrom, setDateFrom] = useState<string>(
    new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10)
  );
  const [dateTo, setDateTo] = useState<string>(today.toISOString().slice(0, 10));
  const [customerName, setCustomerName] = useState<string>('');
  const [status, setStatus] = useState<StatusFilter>('ALL');

  const [fieldErrors, setFieldErrors] = useState<{ dateFrom?: string; dateTo?: string }>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [report, setReport] = useState<SalesReport | null>(null);
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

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

  const buildParams = (): Record<string, string> => {
    const params: Record<string, string> = {};
    if (dateFrom) params.dateFrom = dateFrom;
    if (dateTo) params.dateTo = dateTo;
    if (customerName.trim()) params.customerName = customerName.trim();
    if (status !== 'ALL') params.status = status;
    return params;
  };

  const runReport = useCallback(async (params: Record<string, string>) => {
    setLoading(true);
    setLoadError(null);
    setReport(null);
    setExportNotice(null);
    try {
      const res = await api.getSalesReport(params);
      if (res.success && res.data) {
        setReport(res.data);
      } else {
        setLoadError(res.error || 'Unable to load sales report.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load sales report.');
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
    setCustomerName('');
    setStatus('ALL');
    setFieldErrors({});
    setLoadError(null);
    setReport(null);
    setExportNotice(null);
    await runReport(defaults);
  };

  const handleClearCustomer = () => {
    setCustomerName('');
  };

  const handleSelectCustomer = (customer: CustomerItem) => {
    setCustomerName(customer.customerName);
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    if (!report) return;
    setExporting(format);
    setExportNotice(null);
    try {
      if (format === 'csv') {
        exportSalesReportCsv(report);
      } else {
        exportSalesReportXlsx(report);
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
        { label: 'Total Sales', value: report.summary.totalSales, highlight: true },
        { label: 'Taxable Sales', value: report.summary.taxableSales },
        { label: 'VATable Sales', value: report.summary.vatableSales },
        { label: 'Zero-Rated Sales', value: report.summary.zeroRatedSales },
        { label: 'VAT-Exempt Sales', value: report.summary.vatExemptSales },
        { label: 'Output VAT', value: report.summary.outputVat },
      ]
    : [];

  const vatBreakdown = hasData
    ? [
        { label: 'Taxable Sales', value: report.summary.taxableSales },
        { label: 'VATable Sales', value: report.summary.vatableSales },
        { label: 'Zero-Rated Sales', value: report.summary.zeroRatedSales },
        { label: 'VAT-Exempt Sales', value: report.summary.vatExemptSales },
        { label: 'Output VAT', value: report.summary.outputVat },
      ]
    : [];

  return (
    <div className="text-slate-100">
      <div className="mb-6">
        <h1 className="m-0 mb-1 text-2xl font-bold text-slate-50">Sales Report</h1>
        <p className="m-0 text-sm text-slate-400">
          Review sales transactions and VAT information for a selected reporting period.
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
            <label htmlFor="rep-dateFrom" className={labelStyle}>Date From</label>
            <input
              id="rep-dateFrom"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className={inputStyle}
            />
            {fieldErrors.dateFrom && <div className={fieldErrorStyle}>{fieldErrors.dateFrom}</div>}
          </div>
          <div>
            <label htmlFor="rep-dateTo" className={labelStyle}>Date To</label>
            <input
              id="rep-dateTo"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className={inputStyle}
            />
            {fieldErrors.dateTo && <div className={fieldErrorStyle}>{fieldErrors.dateTo}</div>}
          </div>
          <div>
            <div className="flex items-start gap-1.5">
              <div className="flex-1">
                <CustomerAutocomplete
                  value={customerName}
                  onSelectCustomer={handleSelectCustomer}
                  placeholder="All Customers (search to filter)"
                  label="Customer"
                />
              </div>
              {customerName && (
                <button
                  type="button"
                  onClick={handleClearCustomer}
                  title="Clear customer filter"
                  className="mt-5 cursor-pointer rounded border border-slate-600 bg-slate-700 px-2.5 py-2 text-slate-200"
                >
                  &times;
                </button>
              )}
            </div>
          </div>
          <div>
            <label htmlFor="rep-status" className={labelStyle}>Invoice Status</label>
            <select id="rep-status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} className={inputStyle}>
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
          <div className="mb-1 font-bold">Unable to load sales report</div>
          <div className="mb-3 text-[13px]">
            Something went wrong while retrieving the sales report. Please try again.
          </div>
          <Button variant="danger" size="sm" type="button" onClick={handleApply}>
            Try Again
          </Button>
        </div>
      )}

      {loading && (
        <div role="status" className="p-12 text-center text-slate-400">
          Loading sales report...
        </div>
      )}

      {hasData && (
        <>
          {/* Sales summary */}
          <section className="mb-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="m-0 text-base font-bold text-slate-50">Sales Summary</h2>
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

          {/* VAT Breakdown */}
          <section className="mb-6">
            <h2 className="m-0 mb-3 text-base font-bold text-slate-50">VAT Breakdown</h2>
            <div className="overflow-hidden rounded-[10px] border border-slate-700 bg-slate-900">
              {vatBreakdown.map((row, idx) => (
                <div
                  key={row.label}
                  className={`flex justify-between px-[18px] py-3 text-[13px] ${
                    idx < vatBreakdown.length - 1 ? 'border-b border-slate-700' : ''
                  }`}
                >
                  <span className="text-slate-300">{row.label}</span>
                  <span className="font-semibold text-slate-100">{formatCurrency(row.value)}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Transactions */}
          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="m-0 text-base font-bold text-slate-50">Sales Transactions</h2>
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
                <p className="m-0 mb-2 text-base font-semibold text-slate-400">No sales transactions found</p>
                <p className="m-0 text-[13px] text-slate-500">
                  There are no sales transactions matching the selected reporting period and filters.
                </p>
                <p className="m-0 mt-2 text-[13px] text-slate-600">Try adjusting your filters or selecting another date range.</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-[10px] border border-slate-700 bg-slate-900">
                <table className="w-full min-w-[1000px] border-collapse">
                  <thead>
                    <tr className="bg-slate-950">
                      {['Invoice #', 'Date', 'Customer', 'Total Sales', 'Taxable Sales', 'VATable Sales', 'Zero-Rated', 'VAT-Exempt', 'Output VAT', 'Status'].map((h, i) => (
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
                      <tr key={t.invoiceId} className="transition-colors duration-150">
                        <td className="border-b border-slate-900 p-3 text-[13px] font-semibold text-slate-200">
                          {t.invoiceNumber}
                        </td>
                        <td className="border-b border-slate-900 p-3 text-[13px] text-slate-400">
                          {formatDate(t.invoiceDate)}
                        </td>
                        <td className="border-b border-slate-900 p-3 text-[13px] text-slate-300">
                          {t.customerName}
                        </td>
                        <td className="border-b border-slate-900 p-3 text-right text-[13px] font-bold text-sky-400">
                          {formatCurrency(t.totalSales)}
                        </td>
                        <td className="border-b border-slate-900 p-3 text-right text-[13px] text-slate-200">
                          {formatCurrency(t.taxableSales)}
                        </td>
                        <td className="border-b border-slate-900 p-3 text-right text-[13px] text-slate-200">
                          {formatCurrency(t.vatableSales)}
                        </td>
                        <td className={`border-b border-slate-900 p-3 text-right text-[13px] ${t.zeroRatedSales > 0 ? 'text-[#fbbf24]' : 'text-slate-400'}`}>
                          {formatCurrency(t.zeroRatedSales)}
                        </td>
                        <td className={`border-b border-slate-900 p-3 text-right text-[13px] ${t.vatExemptSales > 0 ? 'text-[#fbbf24]' : 'text-slate-400'}`}>
                          {formatCurrency(t.vatExemptSales)}
                        </td>
                        <td className={`border-b border-slate-900 p-3 text-right text-[13px] ${t.outputVat > 0 ? 'text-[#c084fc]' : 'text-slate-400'}`}>
                          {formatCurrency(t.outputVat)}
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