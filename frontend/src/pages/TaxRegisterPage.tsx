import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import {
  formatCurrency,
  formatDate,
  exportTaxRegisterCsv,
  exportTaxRegisterXlsx,
} from '../utils/reportExport';
import type { TaxRegisterReport, TaxType } from '../types';

type PeriodPreset = 'THIS_MONTH' | 'LAST_MONTH' | 'THIS_QUARTER' | 'YTD' | 'CUSTOM';
type TaxTypeFilter = 'ALL' | TaxType;

const TAX_TYPE_OPTIONS: { value: TaxTypeFilter; label: string }[] = [
  { value: 'ALL', label: 'All Tax Types' },
  { value: 'OUTPUT_VAT', label: 'Output VAT (Sales)' },
  { value: 'INPUT_VAT', label: 'Input VAT (Purchases)' },
  { value: 'EWT', label: 'Expanded Withholding Tax' },
];

const taxTypeBadgeStyles: Record<TaxType, { bg: string; color: string; label: string }> = {
  OUTPUT_VAT: { bg: '#0c4a6e', color: '#38bdf8', label: 'Output VAT' },
  INPUT_VAT: { bg: '#065f46', color: '#34d399', label: 'Input VAT' },
  EWT: { bg: '#701a75', color: '#f0abfc', label: 'EWT' },
};

function getPresetDates(preset: PeriodPreset): { dateFrom: string; dateTo: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  const toYMD = (d: Date) => d.toISOString().split('T')[0];

  switch (preset) {
    case 'THIS_MONTH': {
      const first = new Date(year, month, 1);
      const last = new Date(year, month + 1, 0);
      return { dateFrom: toYMD(first), dateTo: toYMD(last) };
    }
    case 'LAST_MONTH': {
      const first = new Date(year, month - 1, 1);
      const last = new Date(year, month, 0);
      return { dateFrom: toYMD(first), dateTo: toYMD(last) };
    }
    case 'THIS_QUARTER': {
      const qStartMonth = Math.floor(month / 3) * 3;
      const first = new Date(year, qStartMonth, 1);
      const last = new Date(year, qStartMonth + 3, 0);
      return { dateFrom: toYMD(first), dateTo: toYMD(last) };
    }
    case 'YTD': {
      const first = new Date(year, 0, 1);
      return { dateFrom: toYMD(first), dateTo: toYMD(now) };
    }
    case 'CUSTOM':
    default:
      return { dateFrom: '', dateTo: '' };
  }
}

const inputStyle: React.CSSProperties = {
  background: '#0f172a',
  border: '1px solid #334155',
  borderRadius: 4,
  padding: '8px 12px',
  color: '#f1f5f9',
  fontSize: 13,
  width: '100%',
  boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  color: '#94a3b8',
  marginBottom: 4,
  fontWeight: 500,
};

const buttonPrimary: React.CSSProperties = {
  background: '#3b82f6',
  color: '#fff',
  border: 'none',
  borderRadius: 6,
  padding: '8px 16px',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

const buttonSecondary: React.CSSProperties = {
  background: '#1e293b',
  border: '1px solid #475569',
  borderRadius: 6,
  color: '#cbd5e1',
  padding: '8px 16px',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

export default function TaxRegisterPage() {
  const [preset, setPreset] = useState<PeriodPreset>('THIS_MONTH');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [taxTypeFilter, setTaxTypeFilter] = useState<TaxTypeFilter>('ALL');

  const [report, setReport] = useState<TaxRegisterReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Initialize date range from preset
  useEffect(() => {
    if (preset !== 'CUSTOM') {
      const dates = getPresetDates(preset);
      setDateFrom(dates.dateFrom);
      setDateTo(dates.dateTo);
    }
  }, [preset]);

  const loadTaxRegister = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getTaxRegisterReport({
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        taxType: taxTypeFilter !== 'ALL' ? taxTypeFilter : undefined,
      });

      if (res.success && res.data) {
        setReport(res.data);
      } else {
        setError(res.error || 'Failed to fetch tax register data');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch tax register data');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, taxTypeFilter]);

  useEffect(() => {
    loadTaxRegister();
  }, [loadTaxRegister]);

  const handleExportCsv = () => {
    if (!report) return;
    exportTaxRegisterCsv(report.items, `tax-register_${dateFrom}_to_${dateTo}.csv`);
  };

  const handleExportXlsx = () => {
    if (!report) return;
    exportTaxRegisterXlsx(report.items, `tax-register_${dateFrom}_to_${dateTo}.xlsx`);
  };

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto' }}>
      {/* Header & Title */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h1 style={{ color: '#f8fafc', fontSize: 24, fontWeight: 700, margin: 0 }}>
            Consolidated Tax Register
          </h1>
          <p style={{ color: '#94a3b8', fontSize: 14, marginTop: 4, margin: 0 }}>
            Review Output VAT, Input VAT, Net VAT Payable, and EWT transactions for BIR audit reporting.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={handleExportCsv} disabled={!report || report.items.length === 0} style={buttonSecondary}>
            Export CSV
          </button>
          <button onClick={handleExportXlsx} disabled={!report || report.items.length === 0} style={buttonPrimary}>
            Export Excel
          </button>
        </div>
      </div>

      {/* Preset & Filters Bar */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 16, marginBottom: 24 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, alignItems: 'end' }}>
          <div>
            <label style={labelStyle}>Period Preset</label>
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as PeriodPreset)}
              style={inputStyle}
            >
              <option value="THIS_MONTH">This Month</option>
              <option value="LAST_MONTH">Last Month</option>
              <option value="THIS_QUARTER">This Quarter</option>
              <option value="YTD">Year to Date (YTD)</option>
              <option value="CUSTOM">Custom Range</option>
            </select>
          </div>

          <div>
            <label style={labelStyle}>Date From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => { setDateFrom(e.target.value); setPreset('CUSTOM'); }}
              style={inputStyle}
            />
          </div>

          <div>
            <label style={labelStyle}>Date To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => { setDateTo(e.target.value); setPreset('CUSTOM'); }}
              style={inputStyle}
            />
          </div>

          <div>
            <label style={labelStyle}>Tax Type Filter</label>
            <select
              value={taxTypeFilter}
              onChange={(e) => setTaxTypeFilter(e.target.value as TaxTypeFilter)}
              style={inputStyle}
            >
              {TAX_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* KPI Summary Cards */}
      {report && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginBottom: 24 }}>
          <div style={{ background: '#0c4a6e', border: '1px solid #0284c7', borderRadius: 10, padding: '16px 18px' }}>
            <div style={{ fontSize: 11, color: '#bae6fd', textTransform: 'uppercase', fontWeight: 600, marginBottom: 6 }}>
              Total Output VAT
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#f0f9ff' }}>
              {formatCurrency(report.summary.outputVat)}
            </div>
            <div style={{ fontSize: 11, color: '#7dd3fc', marginTop: 4 }}>
              Base: {formatCurrency(report.summary.totalTaxableSales)}
            </div>
          </div>

          <div style={{ background: '#065f46', border: '1px solid #059669', borderRadius: 10, padding: '16px 18px' }}>
            <div style={{ fontSize: 11, color: '#a7f3d0', textTransform: 'uppercase', fontWeight: 600, marginBottom: 6 }}>
              Total Input VAT
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#ecfdf5' }}>
              {formatCurrency(report.summary.inputVat)}
            </div>
            <div style={{ fontSize: 11, color: '#6ee7b7', marginTop: 4 }}>
              Base: {formatCurrency(report.summary.totalTaxablePurchases)}
            </div>
          </div>

          <div style={{ background: report.summary.netVatPayable >= 0 ? '#0f172a' : '#0c2433', border: '1px solid #38bdf8', borderRadius: 10, padding: '16px 18px' }}>
            <div style={{ fontSize: 11, color: '#38bdf8', textTransform: 'uppercase', fontWeight: 600, marginBottom: 6 }}>
              Net VAT Payable
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: report.summary.netVatPayable >= 0 ? '#38bdf8' : '#4ade80' }}>
              {formatCurrency(report.summary.netVatPayable)}
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
              Output VAT - Input VAT
            </div>
          </div>

          <div style={{ background: '#701a75', border: '1px solid #c026d3', borderRadius: 10, padding: '16px 18px' }}>
            <div style={{ fontSize: 11, color: '#f5d0fe', textTransform: 'uppercase', fontWeight: 600, marginBottom: 6 }}>
              Total EWT Withheld
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: '#fdf4ff' }}>
              {formatCurrency(report.summary.totalEwt)}
            </div>
            <div style={{ fontSize: 11, color: '#f0abfc', marginTop: 4 }}>
              BIR Form 1601-EQ / 2307
            </div>
          </div>
        </div>
      )}

      {/* Loading State */}
      {loading && (
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 40, textAlign: 'center', color: '#94a3b8' }}>
          Loading consolidated tax register data...
        </div>
      )}

      {/* Error State */}
      {error && !loading && (
        <div style={{ background: '#451a1a', border: '1px solid #f87171', borderRadius: 10, padding: 20, color: '#fca5a5', marginBottom: 24 }}>
          {error}
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && report && report.items.length === 0 && (
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 40, textAlign: 'center', color: '#94a3b8' }}>
          No finalized tax transactions found for the selected reporting period.
        </div>
      )}

      {/* Transactions Audit Table */}
      {!loading && !error && report && report.items.length > 0 && (
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, color: '#cbd5e1' }}>
            <thead>
              <tr style={{ background: '#0f172a', borderBottom: '1px solid #334155', textTransform: 'uppercase', fontSize: 11, color: '#94a3b8' }}>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Date</th>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Doc #</th>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Tax Type</th>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Counterparty</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Net Base</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>VAT Amount</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>EWT Amount</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Gross Total</th>
              </tr>
            </thead>
            <tbody>
              {report.items.map((item, idx) => {
                const badge = taxTypeBadgeStyles[item.taxType];
                return (
                  <tr key={`${item.transactionId}-${item.taxType}-${idx}`} style={{ borderBottom: '1px solid #334155' }}>
                    <td style={{ padding: '12px 16px', color: '#94a3b8' }}>{formatDate(item.transactionDate)}</td>
                    <td style={{ padding: '12px 16px', fontWeight: 600, color: '#f8fafc' }}>{item.documentNumber}</td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{ background: badge.bg, color: badge.color, fontSize: 11, padding: '3px 8px', borderRadius: 4, fontWeight: 600 }}>
                        {badge.label}
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px', color: '#cbd5e1' }}>{item.counterpartyName}</td>
                    <td style={{ padding: '12px 16px', textAlign: 'right' }}>{formatCurrency(item.netAmount)}</td>
                    <td style={{ padding: '12px 16px', textAlign: 'right', color: item.vatAmount > 0 ? '#38bdf8' : '#64748b' }}>
                      {formatCurrency(item.vatAmount)}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right', color: item.ewtAmount > 0 ? '#f0abfc' : '#64748b' }}>
                      {formatCurrency(item.ewtAmount)}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 600, color: '#f8fafc' }}>
                      {formatCurrency(item.totalAmount)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
