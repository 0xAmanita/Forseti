import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import Button from '../components/Button';
import { formatCurrency } from '../utils/reportExport';

type PeriodPreset = 'THIS_MONTH' | 'LAST_MONTH' | 'THIS_QUARTER' | 'YTD' | 'CUSTOM';

interface ArAgingBucket {
  key: string;
  label: string;
  count: number;
  totalOutstanding: number;
}

interface DashboardData {
  dateFrom: string;
  dateTo: string;
  generatedAt: string;
  totalSales: number;
  totalPurchases: number;
  outputVat: number;
  inputVat: number;
  netVatPayable: number;
  totalWithholdingTax: number;
  accountsReceivableBalance: number;
  accountsPayableBalance: number;
  taxBreakdown: {
    taxableSales: number;
    zeroRatedSales: number;
    vatExemptSales: number;
  };
  arAgingSummary: ArAgingBucket[];
  apAgingSummary: {
    current: number;
    days1To30: number;
    days31To60: number;
    days61To90: number;
    over90: number;
  };
}

function getPresetDates(preset: PeriodPreset): { dateFrom: string; dateTo: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  if (preset === 'THIS_MONTH') {
    const firstDay = new Date(year, month, 1).toISOString().slice(0, 10);
    const lastDay = new Date(year, month + 1, 0).toISOString().slice(0, 10);
    return { dateFrom: firstDay, dateTo: lastDay };
  }
  if (preset === 'LAST_MONTH') {
    const firstDay = new Date(year, month - 1, 1).toISOString().slice(0, 10);
    const lastDay = new Date(year, month, 0).toISOString().slice(0, 10);
    return { dateFrom: firstDay, dateTo: lastDay };
  }
  if (preset === 'THIS_QUARTER') {
    const qStartMonth = Math.floor(month / 3) * 3;
    const firstDay = new Date(year, qStartMonth, 1).toISOString().slice(0, 10);
    const lastDay = new Date(year, qStartMonth + 3, 0).toISOString().slice(0, 10);
    return { dateFrom: firstDay, dateTo: lastDay };
  }
  if (preset === 'YTD') {
    const firstDay = new Date(year, 0, 1).toISOString().slice(0, 10);
    const lastDay = now.toISOString().slice(0, 10);
    return { dateFrom: firstDay, dateTo: lastDay };
  }

  return { dateFrom: '', dateTo: '' };
}

const inputStyle =
  'bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100 text-xs';

const quickActionBtnStyle =
  'bg-slate-950 text-sky-400 border border-slate-700 rounded-md px-3.5 py-2.5 text-[13px] font-semibold text-left cursor-pointer';

export default function DashboardPage() {
  const navigate = useNavigate();

  const [preset, setPreset] = useState<PeriodPreset>('THIS_MONTH');
  const [dateFrom, setDateFrom] = useState<string>(() => getPresetDates('THIS_MONTH').dateFrom);
  const [dateTo, setDateTo] = useState<string>(() => getPresetDates('THIS_MONTH').dateTo);

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const res = await api.getDashboardSummary({
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });

      if (res.success && res.data) {
        setData(res.data);
      } else {
        setError(res.error || 'Failed to retrieve dashboard data');
      }
    } catch (err: any) {
      setError(err?.message || 'Network error occurred while fetching dashboard');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const handlePresetChange = (newPreset: PeriodPreset) => {
    setPreset(newPreset);
    if (newPreset !== 'CUSTOM') {
      const dates = getPresetDates(newPreset);
      setDateFrom(dates.dateFrom);
      setDateTo(dates.dateTo);
    }
  };

  const isDataEmpty =
    !data ||
    (data.totalSales === 0 &&
      data.totalPurchases === 0 &&
      data.accountsReceivableBalance === 0 &&
      data.accountsPayableBalance === 0);

  return (
    <div className="max-w-[1200px] mx-auto px-4 py-6">
      {/* Header & Title */}
      <div className="flex justify-between items-center mb-6 flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-50 m-0">Executive Landing Dashboard</h1>
          <p className="text-[13px] text-slate-400 mt-1">
            Real-time Philippine VAT tax compliance, sales, purchases, and cashflow summary
          </p>
        </div>

        {/* Period Selector Bar */}
        <div className="flex gap-2 items-center flex-wrap">
          <div className="flex bg-slate-950 rounded-md p-0.5 border border-slate-700">
            {(['THIS_MONTH', 'LAST_MONTH', 'THIS_QUARTER', 'YTD', 'CUSTOM'] as PeriodPreset[]).map((p) => (
              <button
                key={p}
                onClick={() => handlePresetChange(p)}
                className={[
                  'border-none rounded px-3 py-1.5 text-xs font-semibold cursor-pointer',
                  preset === p ? 'bg-sky-500 text-white' : 'bg-transparent text-slate-400',
                ].join(' ')}
              >
                {p === 'THIS_MONTH' && 'This Month'}
                {p === 'LAST_MONTH' && 'Last Month'}
                {p === 'THIS_QUARTER' && 'This Quarter'}
                {p === 'YTD' && 'YTD'}
                {p === 'CUSTOM' && 'Custom'}
              </button>
            ))}
          </div>

          {preset === 'CUSTOM' && (
            <div className="flex gap-1.5 items-center">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className={inputStyle}
              />
              <span className="text-slate-500 text-xs">to</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className={inputStyle}
              />
            </div>
          )}

          <Button
            variant="secondary"
            onClick={fetchDashboard}
            disabled={loading}
            title="Refresh dashboard data"
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </Button>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4 mb-6">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="bg-slate-900 border border-slate-700 rounded-[10px] p-5 h-[90px] animate-pulse" />
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="bg-[#451a1a] border border-red-500 rounded-[10px] p-5 mb-6 text-red-300">
          <div className="font-bold text-[15px] mb-1">Unable to Load Dashboard Data</div>
          <div className="text-[13px] mb-3">{error}</div>
          <Button variant="danger" size="sm" onClick={fetchDashboard}>
            Try Again
          </Button>
        </div>
      )}

      {/* Empty State Banner */}
      {!loading && !error && isDataEmpty && (
        <div className="bg-slate-950 border border-slate-700 rounded-[10px] p-6 text-center mb-6">
          <h3 className="text-base text-slate-50 mb-2">No Transaction Data for Selected Period</h3>
          <p className="text-[13px] text-slate-400 mb-4">
            There are no issued sales invoices or posted purchase invoices recorded within this date range.
          </p>
          <div className="flex gap-3 justify-center">
            <Button variant="primary" onClick={() => navigate('/invoices')}>Create Sales Invoice</Button>
            <Button variant="secondary" onClick={() => navigate('/purchase-invoices/create')}>Record Purchase Invoice</Button>
          </div>
        </div>
      )}

      {/* Main Dashboard Metrics */}
      {!loading && !error && data && (
        <>
          {/* Top KPI Cards Grid */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-4 mb-6">
            <KpiCard
              label="Total Gross Sales"
              value={data.totalSales}
              subtitle="All finalized sales invoices"
              color="#38bdf8"
              onClick={() => navigate('/reports/sales')}
            />
            <KpiCard
              label="Total Purchases"
              value={data.totalPurchases}
              subtitle="All posted purchase invoices"
              color="#a855f7"
              onClick={() => navigate('/reports/purchases')}
            />
            <KpiCard
              label="Net Output VAT Payable"
              value={data.netVatPayable}
              subtitle={`Output ₱${data.outputVat.toLocaleString(undefined, { minimumFractionDigits: 2 })} - Input ₱${data.inputVat.toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
              color={data.netVatPayable > 0 ? '#f59e0b' : '#10b981'}
              highlight
            />
            <KpiCard
              label="Withholding Tax (EWT)"
              value={data.totalWithholdingTax}
              subtitle="BIR Form 2307 EWT Total"
              color="#ec4899"
              onClick={() => navigate('/withholding-tax/2307')}
            />
            <KpiCard
              label="Accounts Receivable (AR)"
              value={data.accountsReceivableBalance}
              subtitle="Total unpaid customer balance"
              color="#0ea5e9"
              onClick={() => navigate('/reports/ar-aging')}
            />
            <KpiCard
              label="Accounts Payable (AP)"
              value={data.accountsPayableBalance}
              subtitle="Total unpaid supplier balance"
              color="#6366f1"
              onClick={() => navigate('/reports/ap-aging')}
            />
          </div>

          {/* BIR Form 2550Q Tax Breakdown & Quick Actions Grid */}
          <div className="grid grid-cols-[2fr_1fr] gap-5 mb-6">
            {/* BIR Form 2550Q Tax Breakdown Box */}
            <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-5">
              <h2 className="text-[15px] font-bold text-slate-50 mb-4">
                BIR Form 2550Q / VAT Preview Summary
              </h2>
              <div className="grid grid-cols-3 gap-3 mb-4">
                <TaxSummaryBox label="Taxable Sales (12%)" value={data.taxBreakdown.taxableSales} color="#38bdf8" />
                <TaxSummaryBox label="Zero-Rated Sales" value={data.taxBreakdown.zeroRatedSales} color="#94a3b8" />
                <TaxSummaryBox label="VAT Exempt Sales" value={data.taxBreakdown.vatExemptSales} color="#64748b" />
              </div>
              <div className="bg-slate-950 rounded-lg p-3.5 flex justify-between items-center">
                <div>
                  <div className="text-xs text-slate-400">Net VAT Liability for Period</div>
                  <div
                    className="text-lg font-bold"
                    style={{ color: data.netVatPayable > 0 ? '#f59e0b' : '#10b981' }}
                  >
                    {formatCurrency(data.netVatPayable)}
                  </div>
                </div>
                <Button variant="secondary" onClick={() => navigate('/reports/sales')}>
                  View Detailed Sales & VAT Report
                </Button>
              </div>
            </div>

            {/* Quick Actions Card */}
            <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-5 flex flex-col justify-between">
              <div>
                <h2 className="text-[15px] font-bold text-slate-50 mb-3">Quick Navigation</h2>
                <p className="text-xs text-slate-400 mb-4">
                  Execute primary invoicing, customer management, and tax register operations
                </p>
              </div>
              <div className="flex flex-col gap-2.5">
                <button onClick={() => navigate('/invoices')} className={quickActionBtnStyle}>
                  Sales Invoices
                </button>
                <button onClick={() => navigate('/purchase-invoices/create')} className={quickActionBtnStyle}>
                  Record Purchase Invoice
                </button>
                <button onClick={() => navigate('/customers')} className={quickActionBtnStyle}>
                  Customer Master Data
                </button>
                <button onClick={() => navigate('/invoice-series')} className={quickActionBtnStyle}>
                  BIR Invoice Series Registers
                </button>
              </div>
            </div>
          </div>

          {/* AR & AP Aging Breakdown Cards */}
          <div className="grid grid-cols-2 gap-5">
            {/* AR Aging Card */}
            <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-5">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-[15px] font-bold text-slate-50 m-0">Accounts Receivable Aging</h3>
                <button onClick={() => navigate('/reports/ar-aging')} className="bg-transparent border-none text-sky-400 text-xs cursor-pointer">
                  Full Report &rarr;
                </button>
              </div>
              <div className="flex flex-col gap-2.5">
                {data.arAgingSummary && data.arAgingSummary.length > 0 ? (
                  data.arAgingSummary.map((b) => (
                    <AgingRow key={b.key} label={b.label} count={b.count} amount={b.totalOutstanding} />
                  ))
                ) : (
                  <div className="text-xs text-slate-500">No outstanding AR balances.</div>
                )}
              </div>
            </div>

            {/* AP Aging Card */}
            <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-5">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-[15px] font-bold text-slate-50 m-0">Accounts Payable Aging</h3>
                <button onClick={() => navigate('/reports/ap-aging')} className="bg-transparent border-none text-sky-400 text-xs cursor-pointer">
                  Full Report &rarr;
                </button>
              </div>
              <div className="flex flex-col gap-2.5">
                <AgingRow label="Current" count={0} amount={data.apAgingSummary.current} />
                <AgingRow label="1-30 Days" count={0} amount={data.apAgingSummary.days1To30} />
                <AgingRow label="31-60 Days" count={0} amount={data.apAgingSummary.days31To60} />
                <AgingRow label="61-90 Days" count={0} amount={data.apAgingSummary.days61To90} />
                <AgingRow label="Over 90 Days" count={0} amount={data.apAgingSummary.over90} />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function KpiCard({ label, value, subtitle, color, highlight, onClick }: { label: string; value: number; subtitle: string; color: string; highlight?: boolean; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={[
        'rounded-[10px] p-5',
        highlight ? 'bg-[#0c2433] border border-sky-500' : 'bg-slate-900 border border-slate-700',
        onClick ? 'cursor-pointer' : 'cursor-default',
      ].join(' ')}
    >
      <div className="text-xs text-slate-400 uppercase tracking-[0.5px] mb-1.5">
        {label}
      </div>
      <div className="text-2xl font-bold mb-1" style={{ color: color || '#f8fafc' }}>
        {formatCurrency(value)}
      </div>
      <div className="text-[11px] text-slate-500">{subtitle}</div>
    </div>
  );
}

function TaxSummaryBox({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="bg-slate-950 rounded-md p-3 border border-slate-700">
      <div className="text-[11px] text-slate-400 mb-1">{label}</div>
      <div className="text-[15px] font-bold" style={{ color }}>{formatCurrency(value)}</div>
    </div>
  );
}

function AgingRow({ label, count, amount }: { label: string; count?: number; amount: number }) {
  return (
    <div className="flex justify-between items-center bg-slate-950 px-3 py-2.5 rounded-md">
      <span className="text-[13px] text-slate-300">
        {label} {typeof count === 'number' && count > 0 ? `(${count})` : ''}
      </span>
      <span className={['text-[13px] font-semibold', amount > 0 ? 'text-slate-50' : 'text-slate-500'].join(' ')}>
        {formatCurrency(amount)}
      </span>
    </div>
  );
}