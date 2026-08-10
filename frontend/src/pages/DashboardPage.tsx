import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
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
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: '24px 16px' }}>
      {/* Header & Title */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc', margin: 0 }}>Executive Landing Dashboard</h1>
          <p style={{ fontSize: 13, color: '#94a3b8', margin: '4px 0 0 0' }}>
            Real-time Philippine VAT tax compliance, sales, purchases, and cashflow summary
          </p>
        </div>

        {/* Period Selector Bar */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', background: '#0f172a', borderRadius: 6, padding: 3, border: '1px solid #334155' }}>
            {(['THIS_MONTH', 'LAST_MONTH', 'THIS_QUARTER', 'YTD', 'CUSTOM'] as PeriodPreset[]).map((p) => (
              <button
                key={p}
                onClick={() => handlePresetChange(p)}
                style={{
                  background: preset === p ? '#0ea5e9' : 'transparent',
                  color: preset === p ? '#ffffff' : '#94a3b8',
                  border: 'none',
                  borderRadius: 4,
                  padding: '6px 12px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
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
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                style={inputStyle}
              />
              <span style={{ color: '#64748b', fontSize: 12 }}>to</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                style={inputStyle}
              />
            </div>
          )}

          <button
            onClick={fetchDashboard}
            disabled={loading}
            style={actionBtnStyle}
            title="Refresh dashboard data"
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, marginBottom: 24 }}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20, height: 90, animation: 'pulse 1.5s infinite' }} />
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div style={{ background: '#451a1a', border: '1px solid #ef4444', borderRadius: 10, padding: 20, marginBottom: 24, color: '#fca5a5' }}>
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Unable to Load Dashboard Data</div>
          <div style={{ fontSize: 13, marginBottom: 12 }}>{error}</div>
          <button onClick={fetchDashboard} style={{ background: '#ef4444', color: '#fff', border: 'none', borderRadius: 4, padding: '6px 14px', fontSize: 12, cursor: 'pointer' }}>
            Try Again
          </button>
        </div>
      )}

      {/* Empty State Banner */}
      {!loading && !error && isDataEmpty && (
        <div style={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 10, padding: 24, textAlign: 'center', marginBottom: 24 }}>
          <h3 style={{ fontSize: 16, color: '#f8fafc', margin: '0 0 8px 0' }}>No Transaction Data for Selected Period</h3>
          <p style={{ fontSize: 13, color: '#94a3b8', margin: '0 0 16px 0' }}>
            There are no issued sales invoices or posted purchase invoices recorded within this date range.
          </p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
            <button onClick={() => navigate('/invoices')} style={primaryBtnStyle}>Create Sales Invoice</button>
            <button onClick={() => navigate('/purchase-invoices/create')} style={secondaryBtnStyle}>Record Purchase Invoice</button>
          </div>
        </div>
      )}

      {/* Main Dashboard Metrics */}
      {!loading && !error && data && (
        <>
          {/* Top KPI Cards Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, marginBottom: 24 }}>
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
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 20, marginBottom: 24 }}>
            {/* BIR Form 2550Q Tax Breakdown Box */}
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20 }}>
              <h2 style={{ fontSize: 15, fontWeight: 700, color: '#f8fafc', margin: '0 0 16px 0' }}>
                BIR Form 2550Q / VAT Preview Summary
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 16 }}>
                <TaxSummaryBox label="Taxable Sales (12%)" value={data.taxBreakdown.taxableSales} color="#38bdf8" />
                <TaxSummaryBox label="Zero-Rated Sales" value={data.taxBreakdown.zeroRatedSales} color="#94a3b8" />
                <TaxSummaryBox label="VAT Exempt Sales" value={data.taxBreakdown.vatExemptSales} color="#64748b" />
              </div>
              <div style={{ background: '#0f172a', borderRadius: 8, padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: 12, color: '#94a3b8' }}>Net VAT Liability for Period</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: data.netVatPayable > 0 ? '#f59e0b' : '#10b981' }}>
                    {formatCurrency(data.netVatPayable)}
                  </div>
                </div>
                <button onClick={() => navigate('/reports/sales')} style={secondaryBtnStyle}>
                  View Detailed Sales & VAT Report
                </button>
              </div>
            </div>

            {/* Quick Actions Card */}
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <h2 style={{ fontSize: 15, fontWeight: 700, color: '#f8fafc', margin: '0 0 12px 0' }}>Quick Navigation</h2>
                <p style={{ fontSize: 12, color: '#94a3b8', margin: '0 0 16px 0' }}>
                  Execute primary invoicing, customer management, and tax register operations
                </p>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <button onClick={() => navigate('/invoices')} style={quickActionBtnStyle}>
                  Sales Invoices
                </button>
                <button onClick={() => navigate('/purchase-invoices/create')} style={quickActionBtnStyle}>
                  Record Purchase Invoice
                </button>
                <button onClick={() => navigate('/customers')} style={quickActionBtnStyle}>
                  Customer Master Data
                </button>
                <button onClick={() => navigate('/invoice-series')} style={quickActionBtnStyle}>
                  BIR Invoice Series Registers
                </button>
              </div>
            </div>
          </div>

          {/* AR & AP Aging Breakdown Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
            {/* AR Aging Card */}
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <h3 style={{ fontSize: 15, fontWeight: 700, color: '#f8fafc', margin: 0 }}>Accounts Receivable Aging</h3>
                <button onClick={() => navigate('/reports/ar-aging')} style={{ background: 'transparent', border: 'none', color: '#38bdf8', fontSize: 12, cursor: 'pointer' }}>
                  Full Report &rarr;
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data.arAgingSummary && data.arAgingSummary.length > 0 ? (
                  data.arAgingSummary.map((b) => (
                    <AgingRow key={b.key} label={b.label} count={b.count} amount={b.totalOutstanding} />
                  ))
                ) : (
                  <div style={{ fontSize: 12, color: '#64748b' }}>No outstanding AR balances.</div>
                )}
              </div>
            </div>

            {/* AP Aging Card */}
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <h3 style={{ fontSize: 15, fontWeight: 700, color: '#f8fafc', margin: 0 }}>Accounts Payable Aging</h3>
                <button onClick={() => navigate('/reports/ap-aging')} style={{ background: 'transparent', border: 'none', color: '#38bdf8', fontSize: 12, cursor: 'pointer' }}>
                  Full Report &rarr;
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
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
      style={{
        background: highlight ? '#0c2433' : '#1e293b',
        border: highlight ? '1px solid #0ea5e9' : '1px solid #334155',
        borderRadius: 10,
        padding: 20,
        cursor: onClick ? 'pointer' : 'default',
        transition: 'transform 0.1s ease',
      }}
    >
      <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 6 }}>
        {label}
      </div>
      <div style={{ fontSize: 24, fontWeight: 700, color: color || '#f8fafc', marginBottom: 4 }}>
        {formatCurrency(value)}
      </div>
      <div style={{ fontSize: 11, color: '#64748b' }}>{subtitle}</div>
    </div>
  );
}

function TaxSummaryBox({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div style={{ background: '#0f172a', borderRadius: 6, padding: 12, border: '1px solid #334155' }}>
      <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 700, color }}>{formatCurrency(value)}</div>
    </div>
  );
}

function AgingRow({ label, count, amount }: { label: string; count?: number; amount: number }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#0f172a', padding: '10px 12px', borderRadius: 6 }}>
      <span style={{ fontSize: 13, color: '#cbd5e1' }}>
        {label} {typeof count === 'number' && count > 0 ? `(${count})` : ''}
      </span>
      <span style={{ fontSize: 13, fontWeight: 600, color: amount > 0 ? '#f8fafc' : '#64748b' }}>
        {formatCurrency(amount)}
      </span>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  background: '#0f172a',
  border: '1px solid #334155',
  borderRadius: 4,
  padding: '6px 10px',
  color: '#f1f5f9',
  fontSize: 12,
};

const actionBtnStyle: React.CSSProperties = {
  background: '#0ea5e9',
  color: '#ffffff',
  border: 'none',
  borderRadius: 4,
  padding: '6px 14px',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const primaryBtnStyle: React.CSSProperties = {
  background: '#0ea5e9',
  color: '#ffffff',
  border: 'none',
  borderRadius: 6,
  padding: '8px 16px',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

const secondaryBtnStyle: React.CSSProperties = {
  background: '#334155',
  color: '#f8fafc',
  border: 'none',
  borderRadius: 6,
  padding: '8px 16px',
  fontSize: 13,
  fontWeight: 500,
  cursor: 'pointer',
};

const quickActionBtnStyle: React.CSSProperties = {
  background: '#0f172a',
  color: '#38bdf8',
  border: '1px solid #334155',
  borderRadius: 6,
  padding: '10px 14px',
  fontSize: 13,
  fontWeight: 600,
  textAlign: 'left',
  cursor: 'pointer',
};
