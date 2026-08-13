import { useState, useCallback } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';
import { formatCurrency, formatDate } from '../utils/reportExport';
import {
  exportSlspSalesCsv,
  exportSlspSalesXlsx,
  exportSlspPurchasesCsv,
  exportSlspPurchasesXlsx,
} from '../utils/reportExport';
import type { SlspReportData } from '../utils/reportExport';
import type { SlspReport, SlspReportSummary, SlspValidationIssue } from '../types';

const MODES = ['Quarter', 'Month'] as const;
type Mode = (typeof MODES)[number];
type Side = 'sales' | 'purchases';

const inputStyle =
  'w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-[13px] box-border text-slate-100';

const labelStyle = 'mb-1 block text-[11px] font-medium text-slate-400';

const buttonPrimary =
  'cursor-pointer rounded-md border-none bg-blue-500 px-5 py-2.5 text-sm font-semibold text-white';

const buttonSecondary =
  'cursor-pointer rounded-md border border-slate-600 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-300';

function periodOptions(mode: Mode): string[] {
  const currentYear = new Date().getFullYear();
  const options: string[] = [];
  if (mode === 'Quarter') {
    for (let year = currentYear; year >= currentYear - 2; year--) {
      for (let q = 4; q >= 1; q--) options.push(`${year}-Q${q}`);
    }
  } else {
    for (let year = currentYear; year >= currentYear - 2; year--) {
      for (let m = 12; m >= 1; m--) options.push(`${year}-${String(m).padStart(2, '0')}`);
    }
  }
  return options;
}

function defaultPeriod(mode: Mode): string {
  const now = new Date();
  const year = now.getFullYear();
  if (mode === 'Month') {
    return `${year}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  return `${year}-Q${Math.floor(now.getMonth() / 3) + 1}`;
}

function SummaryCard({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <div
      className={`rounded-[10px] px-[18px] py-4 ${
        highlight ? 'border border-sky-500 bg-[#043f3d]' : 'border border-slate-700 bg-slate-900'
      }`}
    >
      <div className="mb-2 text-[11px] uppercase tracking-[0.5px] text-slate-400">
        {label}
      </div>
      <div className={`text-xl font-bold ${highlight ? 'text-sky-400' : 'text-slate-100'}`}>
        {formatCurrency(value)}
      </div>
    </div>
  );
}

function toReportData(report: SlspReport): SlspReportData {
  return {
    period: report.period,
    periodStart: report.periodStart,
    periodEnd: report.periodEnd,
    salesRecords: report.salesRecords,
    purchaseRecords: report.purchaseRecords,
  };
}

function summaryStats(summary: SlspReportSummary) {
  return [
    { label: 'Total Gross Sales', value: summary.totalGrossSales, highlight: true },
    { label: 'Output VAT', value: summary.totalOutputVat },
    { label: 'Total Gross Purchases', value: summary.totalGrossPurchases },
    { label: 'Input VAT', value: summary.totalInputVat },
  ];
}

export default function SlspPage() {
  const [mode, setMode] = useState<Mode>('Quarter');
  const [period, setPeriod] = useState<string>(defaultPeriod('Quarter'));
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [validationIssues, setValidationIssues] = useState<SlspValidationIssue[] | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [report, setReport] = useState<SlspReport | null>(null);
  const [side, setSide] = useState<Side>('sales');
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);

  const switchMode = (next: Mode) => {
    setMode(next);
    setPeriod(defaultPeriod(next));
    setReport(null);
    setValidationIssues(null);
    setLoadError(null);
  };

  const loadPeriod = useCallback(async (target: string, generateFirst: boolean) => {
    setLoading(true);
    setLoadError(null);
    setValidationIssues(null);
    setSuccessNotice(null);
    try {
      if (generateFirst) {
        const genRes = await api.generateSlsp(target);
        if (!genRes.success) {
          const err = genRes.error || 'Unable to generate the SLSP.';
          const issues = (genRes.details?.errors as SlspValidationIssue[] | undefined) ?? null;
          setValidationIssues(issues);
          setReport(null);
          setLoadError(issues ? `${err} No report was generated because one or more transactions need attention.` : err);
          return;
        }
        setSuccessNotice(`SLSP generated for ${target}.`);
        setReport(genRes.data as SlspReport);
        return;
      }
      const res = await api.getSlsp(target);
      if (!res.success && res.code === 'NOT_FOUND') {
        setReport(null);
        setLoadError(`No SLSP exists for ${target}. Generate it to create the report.`);
        return;
      }
      if (!res.success) {
        setLoadError(res.error || 'Unable to load the SLSP.');
        return;
      }
      setReport(res.data as SlspReport);
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load the SLSP.');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleView = async () => {
    await loadPeriod(period, false);
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      await loadPeriod(period, true);
    } finally {
      setGenerating(false);
    }
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    if (!report) return;
    const data = toReportData(report);
    const hasRows = side === 'sales' ? report.salesRecords.length > 0 : report.purchaseRecords.length > 0;
    if (!hasRows) return;
    setExporting(format);
    try {
      if (side === 'sales') {
        if (format === 'csv') exportSlspSalesCsv(data);
        else exportSlspSalesXlsx(data);
      } else {
        if (format === 'csv') exportSlspPurchasesCsv(data);
        else exportSlspPurchasesXlsx(data);
      }
    } finally {
      setExporting(null);
    }
  };

  const hasSideRows = report
    ? side === 'sales'
      ? report.salesRecords.length > 0
      : report.purchaseRecords.length > 0
    : false;

  return (
    <div className="text-slate-100">
      <div className="mb-6">
        <h1 className="m-0 mb-1 text-2xl font-bold text-slate-50">Summary List of Sales & Purchases</h1>
        <p className="m-0 text-sm text-slate-400">
          Review and generate the BIR-compliant SLSP for a reporting period (quarter or month).
        </p>
      </div>

      {/* Controls */}
      <div className="mb-6 rounded-[10px] border border-slate-700 bg-slate-900 p-5">
        <h3 className="m-0 mb-4 text-xs uppercase tracking-[0.5px] text-slate-400">
          Reporting Period
        </h3>
        <div className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4">
          <div>
            <label htmlFor="slsp-mode" className={labelStyle}>Period Type</label>
            <select id="slsp-mode" value={mode} onChange={(e) => switchMode(e.target.value as Mode)} className={inputStyle}>
              {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="slsp-period" className={labelStyle}>Period</label>
            <select id="slsp-period" value={period} onChange={(e) => setPeriod(e.target.value)} className={inputStyle}>
              {periodOptions(mode).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="primary" type="button" onClick={handleGenerate} disabled={loading}>
            {generating ? 'Generating...' : 'Generate SLSP'}
          </Button>
          <Button variant="secondary" type="button" onClick={handleView} disabled={loading}>
            View Existing
          </Button>
        </div>
        {successNotice && (
          <div className="mt-4 rounded-md bg-[#14532d] px-4 py-2.5 text-[13px] text-green-300">
            {successNotice}
          </div>
        )}
      </div>

      {loadError && (
        <div className="mb-6 rounded-lg bg-red-900 px-4 py-3.5 text-red-300">
          <div className="mb-1 font-bold">SLSP unavailable</div>
          <div className="text-[13px]">{loadError}</div>
        </div>
      )}

      {validationIssues && (
        <div className="mb-6 rounded-lg bg-[#78350f] px-4 py-3.5 text-[#fcd34d]">
          <div className="mb-2 font-bold">
            {validationIssues.some((i) => i.type === 'SALES') && validationIssues.some((i) => i.type === 'PURCHASE')
              ? 'Sales and purchase transactions need attention'
              : `${validationIssues[0]?.type === 'SALES' ? 'Sales' : 'Purchase'} transactions need attention`}
          </div>
          <div className="max-h-[180px] overflow-y-auto text-xs">
            {validationIssues.map((issue, idx) => (
              <div key={idx} className="border-b border-[#92400e] py-1">
                <span className="font-semibold">[{issue.type}]</span>{' '}
                {issue.transactionNumber} · <span className="text-[#fef3c7]">{issue.field}</span>: {issue.message}
              </div>
            ))}
          </div>
        </div>
      )}

      {loading && (
        <div role="status" className="p-12 text-center text-slate-400">
          Loading SLSP...
        </div>
      )}

      {report && (
        <>
          <section className="mb-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="m-0 text-base font-bold text-slate-50">Summary</h2>
              <span className="text-xs text-slate-400">
                {report.period} · {formatDate(report.periodStart)} → {formatDate(report.periodEnd)} · Generated {formatDate(report.generatedAt)}
              </span>
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
              {summaryStats(report.summary).map((stat) => (
                <SummaryCard key={stat.label} label={stat.label} value={stat.value} highlight={stat.highlight} />
              ))}
            </div>
          </section>

          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                {(['sales', 'purchases'] as Side[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSide(s)}
                    className={side === s ? `${buttonPrimary} px-4 py-2` : `${buttonSecondary} px-4 py-2`}
                  >
                    {s === 'sales' ? `Sales (${report.salesRecords.length})` : `Purchases (${report.purchaseRecords.length})`}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="success" onClick={() => handleExport('csv')} disabled={exporting !== null || !hasSideRows}>
                  {exporting === 'csv' ? 'Exporting...' : 'Export CSV'}
                </Button>
                <Button variant="success" onClick={() => handleExport('xlsx')} disabled={exporting !== null || !hasSideRows}>
                  {exporting === 'xlsx' ? 'Exporting...' : 'Export Excel'}
                </Button>
              </div>
            </div>

            {!hasSideRows ? (
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-12 text-center">
                <p className="m-0 text-base font-semibold text-slate-400">
                  No {side === 'sales' ? 'sales' : 'purchase'} records for {report.period}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-[10px] border border-slate-700 bg-slate-900">
                {side === 'sales' ? (
                  <table className="w-full min-w-[1000px] border-collapse">
                    <thead>
                      <tr className="bg-slate-950">
                        {['Doc #', 'Date', 'Customer TIN', 'Customer Name', 'Gross Sales', 'Taxable', 'Zero-Rated', 'Exempt', 'Output VAT'].map((h, i) => (
                          <th key={h} className={`border-b border-slate-700 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.5px] text-slate-500 ${i >= 4 ? 'text-right' : 'text-left'}`}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {report.salesRecords.map((r) => (
                        <tr key={r.invoiceId}>
                          <td className="border-b border-slate-900 p-3 text-[13px] font-semibold text-slate-200">{r.invoiceNumber}</td>
                          <td className="border-b border-slate-900 p-3 text-[13px] text-slate-400">{formatDate(r.invoiceDate)}</td>
                          <td className="border-b border-slate-900 p-3 text-[13px] text-slate-300">{r.customerTin}</td>
                          <td className="border-b border-slate-900 p-3 text-[13px] text-slate-300">{r.customerName}</td>
                          <td className="border-b border-slate-900 p-3 text-right text-[13px] font-bold text-sky-400">{formatCurrency(r.grossSales)}</td>
                          <td className="border-b border-slate-900 p-3 text-right text-[13px] text-slate-200">{formatCurrency(r.taxableSales)}</td>
                          <td className={`border-b border-slate-900 p-3 text-right text-[13px] ${r.zeroRatedSales > 0 ? 'text-[#fbbf24]' : 'text-slate-400'}`}>{formatCurrency(r.zeroRatedSales)}</td>
                          <td className={`border-b border-slate-900 p-3 text-right text-[13px] ${r.vatExemptSales > 0 ? 'text-[#fbbf24]' : 'text-slate-400'}`}>{formatCurrency(r.vatExemptSales)}</td>
                          <td className={`border-b border-slate-900 p-3 text-right text-[13px] ${r.outputVat > 0 ? 'text-[#c084fc]' : 'text-slate-400'}`}>{formatCurrency(r.outputVat)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full min-w-[900px] border-collapse">
                    <thead>
                      <tr className="bg-slate-950">
                        {['Doc #', 'Date', 'Supplier TIN', 'Supplier Name', 'Gross Purchases', 'Input VAT'].map((h, i) => (
                          <th key={h} className={`border-b border-slate-700 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-[0.5px] text-slate-500 ${i >= 4 ? 'text-right' : 'text-left'}`}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {report.purchaseRecords.map((r) => (
                        <tr key={r.purchaseInvoiceId}>
                          <td className="border-b border-slate-900 p-3 text-[13px] font-semibold text-slate-200">{r.supplierInvoiceNumber}</td>
                          <td className="border-b border-slate-900 p-3 text-[13px] text-slate-400">{formatDate(r.invoiceDate)}</td>
                          <td className="border-b border-slate-900 p-3 text-[13px] text-slate-300">{r.supplierTin}</td>
                          <td className="border-b border-slate-900 p-3 text-[13px] text-slate-300">{r.supplierName}</td>
                          <td className="border-b border-slate-900 p-3 text-right text-[13px] font-bold text-sky-400">{formatCurrency(r.grossPurchases)}</td>
                          <td className={`border-b border-slate-900 p-3 text-right text-[13px] ${r.inputVat > 0 ? 'text-[#c084fc]' : 'text-slate-400'}`}>{formatCurrency(r.inputVat)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}