import { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';
import type { ApAgingReport } from '../types';
import {
  formatCurrency,
  exportApAgingReportCsv,
  exportApAgingReportXlsx,
} from '../utils/reportExport';

function todayInManila(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
}

export default function ApAgingReportPage() {
  const [asOfDate, setAsOfDate] = useState<string>(todayInManila);
  const [supplierId, setSupplierId] = useState<string>('');
  const [suppliers, setSuppliers] = useState<Array<{ supplierId: string; name: string }>>([]);
  const [report, setReport] = useState<ApAgingReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');

  useEffect(() => {
    api.listSuppliers({ isActive: true, limit: 100 }).then((res) => {
      if (res.success && Array.isArray(res.data)) {
        setSuppliers(res.data);
      }
    }).catch(() => {});
  }, []);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getApAgingReport({
        asOfDate: asOfDate || undefined,
        supplierId: supplierId || undefined,
      });
      if (res.success && res.data) {
        setReport(res.data);
      } else {
        setError(res.error || 'Failed to retrieve AP Aging report');
      }
    } catch (err: any) {
      setError(err?.message || 'Network error fetching AP Aging report');
    } finally {
      setLoading(false);
    }
  }, [asOfDate, supplierId]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const filteredGroups = (report?.bySupplier || []).filter((sup) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      sup.supplierName.toLowerCase().includes(term) ||
      (sup.supplierTin && sup.supplierTin.includes(term))
    );
  });

  const totals = report?.summaryTotals;

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-6">
      {/* Header & Controls */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="m-0 text-2xl font-bold text-slate-50">
            Accounts Payable (AP) Aging Report
          </h1>
          <p className="m-0 mt-1 text-[13px] text-slate-400">
            Statutory breakdown of unpaid vendor invoices and supplier payables
          </p>
        </div>

        {/* Filters & Export Actions */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5">
            <span className="text-xs font-semibold text-slate-400">Supplier:</span>
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className={selectStyle}
            >
              <option value="">All Suppliers</option>
              {suppliers.map((s) => (
                <option key={s.supplierId} value={s.supplierId}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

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

          {report && report.bySupplier.length > 0 && (
            <>
              <Button variant="success" onClick={() => exportApAgingReportCsv(report)}>
                Export CSV
              </Button>
              <Button variant="success" onClick={() => exportApAgingReportXlsx(report)}>
                Export Excel
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-[85px] animate-pulse rounded-[10px] border border-slate-700 bg-slate-900 p-[18px]" />
          ))}
        </div>
      )}

      {/* Error State Banner */}
      {!loading && error && (
        <div className="mb-6 rounded-[10px] border border-red-500 bg-[#451a1a] p-5 text-red-300">
          <div className="mb-1 text-[15px] font-bold">Error Loading AP Aging Report</div>
          <div className="mb-3 text-[13px]">{error}</div>
          <Button variant="danger" size="sm" onClick={fetchReport}>Try Again</Button>
        </div>
      )}

      {!loading && !error && totals && (
        <>
          {/* KPI Summary Cards Grid */}
          <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3.5">
            <div className="rounded-[10px] border border-[#c084fc] bg-[#3b0764] p-4">
              <div className="mb-1 text-[11px] uppercase tracking-[0.5px] text-[#e9d5ff]">
                Total AP Balance
              </div>
              <div className="text-xl font-bold text-[#f0abfc]">
                {formatCurrency(totals.grandTotalOutstanding)}
              </div>
              <div className="mt-1 text-[11px] text-[#d8b4fe]">
                {totals.totalUnpaidInvoices} Unpaid Purchase Invoices
              </div>
            </div>

            <div className="rounded-[10px] border border-[#047857] bg-slate-900 p-4">
              <div className="mb-1 text-[11px] uppercase tracking-[0.5px] text-slate-400">
                Current (0-30 Days)
              </div>
              <div className="text-lg font-bold text-[#6ee7b7]">
                {formatCurrency(totals.totalCurrent)}
              </div>
            </div>

            <div className="rounded-[10px] border border-[#35aeae] bg-slate-900 p-4">
              <div className="mb-1 text-[11px] uppercase tracking-[0.5px] text-slate-400">
                1 - 30 Days Past Due
              </div>
              <div className="text-lg font-bold text-[#9aeaea]">
                {formatCurrency(totals.totalDays1To30)}
              </div>
            </div>

            <div className="rounded-[10px] border border-[#a16207] bg-slate-900 p-4">
              <div className="mb-1 text-[11px] uppercase tracking-[0.5px] text-slate-400">
                31 - 60 Days Past Due
              </div>
              <div className="text-lg font-bold text-[#fde047]">
                {formatCurrency(totals.totalDays31To60)}
              </div>
            </div>

            <div className="rounded-[10px] border border-[#c2410c] bg-slate-900 p-4">
              <div className="mb-1 text-[11px] uppercase tracking-[0.5px] text-slate-400">
                61 - 90 Days Past Due
              </div>
              <div className="text-lg font-bold text-[#fdba74]">
                {formatCurrency(totals.totalDays61To90)}
              </div>
            </div>

            <div className="rounded-[10px] border border-red-600 bg-slate-900 p-4">
              <div className="mb-1 text-[11px] uppercase tracking-[0.5px] text-slate-400">
                Over 90 Days Past Due
              </div>
              <div className="text-lg font-bold text-red-300">
                {formatCurrency(totals.totalDays90Plus)}
              </div>
            </div>
          </div>

          {/* Search Bar */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              placeholder="Search supplier name, TIN..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className={`${inputStyle} w-[280px]`}
            />
            <div className="text-xs text-slate-400">
              Showing {filteredGroups.length} of {(report?.bySupplier || []).length} suppliers
            </div>
          </div>

          {/* Supplier AP Breakdown Table */}
          {filteredGroups.length === 0 ? (
            <div className="rounded-[10px] border border-slate-700 bg-slate-900 p-8 text-center text-slate-400">
              No accounts payable records found matching current criteria.
            </div>
          ) : (
            <div className="overflow-hidden rounded-[10px] border border-slate-700 bg-slate-900">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-slate-700 bg-slate-950 text-[11px] uppercase tracking-[0.5px] text-slate-400">
                    <th className={thStyle}>Supplier Name</th>
                    <th className={thStyle}>Supplier TIN</th>
                    <th className={`${thStyle} text-center`}>Unpaid Invoices</th>
                    <th className={`${thStyle} text-right`}>Current (0-30d)</th>
                    <th className={`${thStyle} text-right`}>1 - 30d Past Due</th>
                    <th className={`${thStyle} text-right`}>31 - 60d Past Due</th>
                    <th className={`${thStyle} text-right`}>61 - 90d Past Due</th>
                    <th className={`${thStyle} text-right`}>90+ Days Past Due</th>
                    <th className={`${thStyle} text-right`}>Total Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredGroups.map((sup) => (
                    <tr key={sup.supplierId} className="border-b border-slate-700 text-slate-100">
                      <td className={`${tdStyle} font-semibold text-[#c084fc]`}>{sup.supplierName}</td>
                      <td className={`${tdStyle} text-slate-400`}>{sup.supplierTin || '-'}</td>
                      <td className={`${tdStyle} text-center`}>{sup.invoiceCount}</td>
                      <td className={`${tdStyle} text-right ${sup.current > 0 ? 'text-[#6ee7b7]' : 'text-slate-500'}`}>
                        {formatCurrency(sup.current)}
                      </td>
                      <td className={`${tdStyle} text-right ${sup.days1To30 > 0 ? 'text-[#9aeaea]' : 'text-slate-500'}`}>
                        {formatCurrency(sup.days1To30)}
                      </td>
                      <td className={`${tdStyle} text-right ${sup.days31To60 > 0 ? 'text-[#fde047]' : 'text-slate-500'}`}>
                        {formatCurrency(sup.days31To60)}
                      </td>
                      <td className={`${tdStyle} text-right ${sup.days61To90 > 0 ? 'text-[#fdba74]' : 'text-slate-500'}`}>
                        {formatCurrency(sup.days61To90)}
                      </td>
                      <td className={`${tdStyle} text-right ${sup.days90Plus > 0 ? 'text-red-300' : 'text-slate-500'}`}>
                        {formatCurrency(sup.days90Plus)}
                      </td>
                      <td className={`${tdStyle} text-right font-bold text-slate-50`}>
                        {formatCurrency(sup.totalOutstanding)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const selectStyle =
  'rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100';

const inputStyle =
  'rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100';

const btnSecondaryStyle =
  'cursor-pointer rounded-md border-none bg-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-50';

const thStyle = 'px-3.5 py-3 font-semibold';

const tdStyle = 'px-3.5 py-3';