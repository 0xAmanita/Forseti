import { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';
import type { ArAgingReport, ArAgingBucketKey } from '../types';
import {
  formatCurrency,
  formatDate,
  exportArAgingReportCsv,
  exportArAgingReportXlsx,
} from '../utils/reportExport';

function todayInManila(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
}

const BUCKET_COLORS: Record<ArAgingBucketKey, { bg: string; color: string; border: string }> = {
  current: { bg: '#064e3b', color: '#6ee7b7', border: '#047857' },
  days1To30: { bg: '#004b49', color: '#63c4bf', border: '#2b8a87' },
  days31To60: { bg: '#713f12', color: '#fde047', border: '#a16207' },
  days61To90: { bg: '#7c2d12', color: '#fdba74', border: '#c2410c' },
  over90: { bg: '#451a1a', color: '#fca5a5', border: '#dc2626' },
};

export default function ArAgingReportPage() {
  const [asOfDate, setAsOfDate] = useState<string>(todayInManila);
  const [report, setReport] = useState<ArAgingReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedBucket, setSelectedBucket] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getArAgingReport({ asOf: asOfDate || undefined });
      if (res.success && res.data) {
        setReport(res.data);
      } else {
        setError(res.error || 'Failed to retrieve AR Aging report');
      }
    } catch (err: any) {
      setError(err?.message || 'Network error fetching AR Aging report');
    } finally {
      setLoading(false);
    }
  }, [asOfDate]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const filteredInvoices = (report?.invoices || []).filter((inv) => {
    const matchesBucket = selectedBucket === 'ALL' || inv.bucket === selectedBucket;
    const matchesSearch =
      searchTerm.trim() === '' ||
      inv.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inv.invoiceNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inv.customerTin.includes(searchTerm);
    return matchesBucket && matchesSearch;
  });

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6">
      {/* Header & Controls */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-bold text-slate-50">
            Accounts Receivable (AR) Aging Report
          </h1>
          <p className="m-0 mt-1 text-[13px] text-slate-400">
            Statutory breakdown of unpaid customer invoices by age buckets
          </p>
        </div>

        {/* Date Filter & Export Triggers */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5">
            <span className="text-xs font-semibold text-slate-400">As-of Date:</span>
            <input
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              className={inputStyle}
            />
          </div>

          <button onClick={fetchReport} disabled={loading} className={btnSecondaryStyle}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>

          {report && report.invoices.length > 0 && (
            <>
              <Button variant="success" onClick={() => exportArAgingReportCsv(report)}>
                Export CSV
              </Button>
              <Button variant="success" onClick={() => exportArAgingReportXlsx(report)}>
                Export Excel
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-[85px] animate-pulse rounded-[10px] border border-slate-700 bg-slate-900 p-[18px]" />
          ))}
        </div>
      )}

      {/* Error Banner */}
      {!loading && error && (
        <div className="mb-6 rounded-[10px] border border-red-500 bg-[#451a1a] p-5 text-red-300">
          <div className="mb-1 text-[15px] font-bold">Error Loading AR Aging Report</div>
          <div className="mb-3 text-[13px]">{error}</div>
          <Button variant="danger" size="sm" onClick={fetchReport}>Try Again</Button>
        </div>
      )}

      {!loading && !error && report && (
        <>
          {/* Top KPI Cards Grid */}
          <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3.5">
            <div className="rounded-[10px] border border-sky-500 bg-[#043f3d] p-4">
              <div className="mb-1 text-[11px] uppercase tracking-[0.5px] text-slate-400">
                Total AR Balance
              </div>
              <div className="text-xl font-bold text-sky-400">
                {formatCurrency(report.totalOutstanding)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {report.totalInvoiceCount} Unpaid Invoices
              </div>
            </div>

            {(report.buckets || []).map((b) => {
              const colorInfo = BUCKET_COLORS[b.key] || { bg: '#1e293b', color: '#f8fafc', border: '#334155' };
              const isSelected = selectedBucket === b.key;
              return (
                <div
                  key={b.key}
                  onClick={() => setSelectedBucket(isSelected ? 'ALL' : b.key)}
                  className="cursor-pointer rounded-[10px] p-4 transition-all duration-150"
                  style={{
                    background: isSelected ? colorInfo.bg : '#1e293b',
                    border: `1px solid ${isSelected ? colorInfo.border : '#334155'}`,
                  }}
                >
                  <div className="mb-1 text-[11px] uppercase tracking-[0.5px] text-slate-400">
                    {b.label}
                  </div>
                  <div className="text-lg font-bold" style={{ color: colorInfo.color }}>
                    {formatCurrency(b.totalOutstanding)}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    {b.count} {b.count === 1 ? 'invoice' : 'invoices'}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Search & Filter Bar */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Search customer, invoice #, TIN..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={`${inputStyle} w-[260px]`}
              />
              {selectedBucket !== 'ALL' && (
                <Button variant="secondary" size="sm" onClick={() => setSelectedBucket('ALL')}>Clear Bucket Filter</Button>
              )}
            </div>

            <div className="text-xs text-slate-400">
              Showing {filteredInvoices.length} of {report.invoices.length} invoices
            </div>
          </div>

          {/* Invoice Breakdown Table */}
          {filteredInvoices.length === 0 ? (
            <div className="rounded-[10px] border border-slate-700 bg-slate-900 p-8 text-center text-slate-400">
              No accounts receivable invoices found matching current criteria.
            </div>
          ) : (
            <div className="overflow-hidden rounded-[10px] border border-slate-700 bg-slate-900">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-slate-700 bg-slate-950 text-[11px] uppercase tracking-[0.5px] text-slate-400">
                    <th className={thStyle}>Invoice Number</th>
                    <th className={thStyle}>Customer Name</th>
                    <th className={thStyle}>Customer TIN</th>
                    <th className={thStyle}>Invoice Date</th>
                    <th className={thStyle}>Due Date</th>
                    <th className={`${thStyle} text-right`}>Grand Total</th>
                    <th className={`${thStyle} text-right`}>Outstanding</th>
                    <th className={`${thStyle} text-center`}>Past Due</th>
                    <th className={`${thStyle} text-center`}>Aging Category</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvoices.map((inv) => {
                    const c = BUCKET_COLORS[inv.bucket] || { bg: '#1e293b', color: '#f8fafc', border: '#334155' };
                    return (
                      <tr key={inv.invoiceId} className="border-b border-slate-700 text-slate-100">
                        <td className={`${tdStyle} font-semibold text-sky-400`}>{inv.invoiceNumber}</td>
                        <td className={tdStyle}>{inv.customerName}</td>
                        <td className={`${tdStyle} text-slate-400`}>{inv.customerTin || '-'}</td>
                        <td className={tdStyle}>{formatDate(inv.invoiceDate)}</td>
                        <td className={tdStyle}>{formatDate(inv.dueDate)}</td>
                        <td className={`${tdStyle} text-right`}>{formatCurrency(inv.grandTotal)}</td>
                        <td className={`${tdStyle} text-right font-bold text-slate-50`}>
                          {formatCurrency(inv.outstandingBalance)}
                        </td>
                        <td className={`${tdStyle} text-center ${inv.daysPastDue > 0 ? 'text-red-300' : 'text-[#6ee7b7]'}`}>
                          {inv.daysPastDue > 0 ? `${inv.daysPastDue} days` : 'Current'}
                        </td>
                        <td className={`${tdStyle} text-center`}>
                          <span
                            className="rounded-xl px-2.5 py-0.5 text-[11px] font-semibold capitalize"
                            style={{
                              background: c.bg,
                              color: c.color,
                              border: `1px solid ${c.border}`,
                            }}
                          >
                            {inv.bucket}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const inputStyle =
  'rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100';

const btnSecondaryStyle =
  'cursor-pointer rounded-md border-none bg-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-50';

const thStyle = 'px-3.5 py-3 font-semibold';

const tdStyle = 'px-3.5 py-3';