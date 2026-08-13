import { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';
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
  OUTPUT_VAT: { bg: '#006d6b', color: '#4fb0ac', label: 'Output VAT' },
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

const inputStyle =
  'w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-[13px] box-border text-slate-100';

const labelStyle = 'mb-1 block text-[11px] font-medium text-slate-400';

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
    <div className="mx-auto max-w-[1200px]">
      {/* Header & Title */}
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="m-0 text-2xl font-bold text-slate-50">
            Consolidated Tax Register
          </h1>
          <p className="m-0 mt-1 text-sm text-slate-400">
            Review Output VAT, Input VAT, Net VAT Payable, and EWT transactions for BIR audit reporting.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="success" onClick={handleExportCsv} disabled={!report || report.items.length === 0}>
            Export CSV
          </Button>
          <Button variant="success" onClick={handleExportXlsx} disabled={!report || report.items.length === 0}>
            Export Excel
          </Button>
        </div>
      </div>

      {/* Preset & Filters Bar */}
      <div className="mb-6 rounded-[10px] border border-slate-700 bg-slate-900 p-4">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] items-end gap-4">
          <div>
            <label className={labelStyle}>Period Preset</label>
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value as PeriodPreset)}
              className={inputStyle}
            >
              <option value="THIS_MONTH">This Month</option>
              <option value="LAST_MONTH">Last Month</option>
              <option value="THIS_QUARTER">This Quarter</option>
              <option value="YTD">Year to Date (YTD)</option>
              <option value="CUSTOM">Custom Range</option>
            </select>
          </div>

          <div>
            <label className={labelStyle}>Date From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => { setDateFrom(e.target.value); setPreset('CUSTOM'); }}
              className={inputStyle}
            />
          </div>

          <div>
            <label className={labelStyle}>Date To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => { setDateTo(e.target.value); setPreset('CUSTOM'); }}
              className={inputStyle}
            />
          </div>

          <div>
            <label className={labelStyle}>Tax Type Filter</label>
            <select
              value={taxTypeFilter}
              onChange={(e) => setTaxTypeFilter(e.target.value as TaxTypeFilter)}
              className={inputStyle}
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
        <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
          <div className="rounded-[10px] border border-[#2b8a87] bg-sky-900 px-[18px] py-4">
            <div className="mb-1.5 text-[11px] font-semibold uppercase text-[#bae6fd]">
              Total Output VAT
            </div>
            <div className="text-[22px] font-bold text-[#f0f9ff]">
              {formatCurrency(report.summary.outputVat)}
            </div>
            <div className="mt-1 text-[11px] text-[#7dd3fc]">
              Base: {formatCurrency(report.summary.totalTaxableSales)}
            </div>
          </div>

          <div className="rounded-[10px] border border-emerald-600 bg-emerald-900 px-[18px] py-4">
            <div className="mb-1.5 text-[11px] font-semibold uppercase text-[#a7f3d0]">
              Total Input VAT
            </div>
            <div className="text-[22px] font-bold text-[#ecfdf5]">
              {formatCurrency(report.summary.inputVat)}
            </div>
            <div className="mt-1 text-[11px] text-[#6ee7b7]">
              Base: {formatCurrency(report.summary.totalTaxablePurchases)}
            </div>
          </div>

          <div className={`rounded-[10px] border border-sky-400 px-[18px] py-4 ${report.summary.netVatPayable >= 0 ? 'bg-slate-950' : 'bg-[#043f3d]'}`}>
            <div className="mb-1.5 text-[11px] font-semibold uppercase text-sky-400">
              Net VAT Payable
            </div>
            <div className={`text-[22px] font-bold ${report.summary.netVatPayable >= 0 ? 'text-sky-400' : 'text-[#4ade80]'}`}>
              {formatCurrency(report.summary.netVatPayable)}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Output VAT - Input VAT
            </div>
          </div>

          <div className="rounded-[10px] border border-[#c026d3] bg-[#701a75] px-[18px] py-4">
            <div className="mb-1.5 text-[11px] font-semibold uppercase text-[#f5d0fe]">
              Total EWT Withheld
            </div>
            <div className="text-[22px] font-bold text-[#fdf4ff]">
              {formatCurrency(report.summary.totalEwt)}
            </div>
            <div className="mt-1 text-[11px] text-[#f0abfc]">
              BIR Form 1601-EQ / 2307
            </div>
          </div>
        </div>
      )}

      {/* Loading State */}
      {loading && (
        <div className="rounded-[10px] border border-slate-700 bg-slate-900 p-10 text-center text-slate-400">
          Loading consolidated tax register data...
        </div>
      )}

      {/* Error State */}
      {error && !loading && (
        <div className="mb-6 rounded-[10px] border border-[#f87171] bg-[#451a1a] p-5 text-red-300">
          {error}
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && report && report.items.length === 0 && (
        <div className="rounded-[10px] border border-slate-700 bg-slate-900 p-10 text-center text-slate-400">
          No finalized tax transactions found for the selected reporting period.
        </div>
      )}

      {/* Transactions Audit Table */}
      {!loading && !error && report && report.items.length > 0 && (
        <div className="overflow-hidden rounded-[10px] border border-slate-700 bg-slate-900">
          <table className="w-full border-collapse text-[13px] text-slate-300">
            <thead>
              <tr className="border-b border-slate-700 bg-slate-950 text-[11px] uppercase text-slate-400">
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Doc #</th>
                <th className="px-4 py-3 text-left">Tax Type</th>
                <th className="px-4 py-3 text-left">Counterparty</th>
                <th className="px-4 py-3 text-right">Net Base</th>
                <th className="px-4 py-3 text-right">VAT Amount</th>
                <th className="px-4 py-3 text-right">EWT Amount</th>
                <th className="px-4 py-3 text-right">Gross Total</th>
              </tr>
            </thead>
            <tbody>
              {report.items.map((item, idx) => {
                const badge = taxTypeBadgeStyles[item.taxType];
                return (
                  <tr key={`${item.transactionId}-${item.taxType}-${idx}`} className="border-b border-slate-700">
                    <td className="px-4 py-3 text-slate-400">{formatDate(item.transactionDate)}</td>
                    <td className="px-4 py-3 font-semibold text-slate-50">{item.documentNumber}</td>
                    <td className="px-4 py-3">
                      <span style={{ background: badge.bg, color: badge.color }} className="rounded px-2 py-[3px] text-[11px] font-semibold">
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-300">{item.counterpartyName}</td>
                    <td className="px-4 py-3 text-right">{formatCurrency(item.netAmount)}</td>
                    <td className={`px-4 py-3 text-right ${item.vatAmount > 0 ? 'text-sky-400' : 'text-slate-500'}`}>
                      {formatCurrency(item.vatAmount)}
                    </td>
                    <td className={`px-4 py-3 text-right ${item.ewtAmount > 0 ? 'text-[#f0abfc]' : 'text-slate-500'}`}>
                      {formatCurrency(item.ewtAmount)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-50">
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