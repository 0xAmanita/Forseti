import React, { useState, useCallback } from 'react';
import { api } from '../services/api';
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
  background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 6,
  padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
};

const buttonSecondary: React.CSSProperties = {
  background: '#1e293b', border: '1px solid #475569', borderRadius: 6,
  color: '#cbd5e1', padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
};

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
      style={{
        background: highlight ? '#0c2433' : '#1e293b',
        border: highlight ? '1px solid #0ea5e9' : '1px solid #334155',
        borderRadius: 10,
        padding: '16px 18px',
      }}
    >
      <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 8 }}>
        {label}
      </div>
      <div style={{ fontSize: 20, fontWeight: 700, color: highlight ? '#38bdf8' : '#f1f5f9' }}>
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
    <div style={{ color: '#f1f5f9' }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>Summary List of Sales & Purchases</h1>
        <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>
          Review and generate the BIR-compliant SLSP for a reporting period (quarter or month).
        </p>
      </div>

      {/* Controls */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20, marginBottom: 24 }}>
        <h3 style={{ margin: '0 0 16px 0', fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
          Reporting Period
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, marginBottom: 16 }}>
          <div>
            <label htmlFor="slsp-mode" style={labelStyle}>Period Type</label>
            <select id="slsp-mode" value={mode} onChange={(e) => switchMode(e.target.value as Mode)} style={inputStyle}>
              {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="slsp-period" style={labelStyle}>Period</label>
            <select id="slsp-period" value={period} onChange={(e) => setPeriod(e.target.value)} style={inputStyle}>
              {periodOptions(mode).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" onClick={handleGenerate} disabled={loading} style={loading ? { ...buttonPrimary, opacity: 0.6, cursor: 'not-allowed' } : buttonPrimary}>
            {generating ? 'Generating...' : 'Generate SLSP'}
          </button>
          <button type="button" onClick={handleView} disabled={loading} style={buttonSecondary}>
            View Existing
          </button>
        </div>
        {successNotice && (
          <div style={{ background: '#14532d', color: '#86efac', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginTop: 16 }}>
            {successNotice}
          </div>
        )}
      </div>

      {loadError && (
        <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '14px 16px', borderRadius: 8, marginBottom: 24 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>SLSP unavailable</div>
          <div style={{ fontSize: 13 }}>{loadError}</div>
        </div>
      )}

      {validationIssues && (
        <div style={{ background: '#78350f', color: '#fcd34d', padding: '14px 16px', borderRadius: 8, marginBottom: 24 }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>
            {validationIssues.some((i) => i.type === 'SALES') && validationIssues.some((i) => i.type === 'PURCHASE')
              ? 'Sales and purchase transactions need attention'
              : `${validationIssues[0]?.type === 'SALES' ? 'Sales' : 'Purchase'} transactions need attention`}
          </div>
          <div style={{ fontSize: 12, maxHeight: 180, overflowY: 'auto' }}>
            {validationIssues.map((issue, idx) => (
              <div key={idx} style={{ padding: '4px 0', borderBottom: '1px solid #92400e' }}>
                <span style={{ fontWeight: 600 }}>[{issue.type}]</span>{' '}
                {issue.transactionNumber} · <span style={{ color: '#fef3c7' }}>{issue.field}</span>: {issue.message}
              </div>
            ))}
          </div>
        </div>
      )}

      {loading && (
        <div role="status" style={{ textAlign: 'center', padding: 48, color: '#94a3b8' }}>
          Loading SLSP...
        </div>
      )}

      {report && (
        <>
          <section style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>Summary</h2>
              <span style={{ fontSize: 12, color: '#94a3b8' }}>
                {report.period} · {formatDate(report.periodStart)} → {formatDate(report.periodEnd)} · Generated {formatDate(report.generatedAt)}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              {summaryStats(report.summary).map((stat) => (
                <SummaryCard key={stat.label} label={stat.label} value={stat.value} highlight={stat.highlight} />
              ))}
            </div>
          </section>

          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                {(['sales', 'purchases'] as Side[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSide(s)}
                    style={side === s ? { ...buttonPrimary, padding: '8px 16px' } : { ...buttonSecondary, padding: '8px 16px' }}
                  >
                    {s === 'sales' ? `Sales (${report.salesRecords.length})` : `Purchases (${report.purchaseRecords.length})`}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => handleExport('csv')}
                  disabled={exporting !== null || !hasSideRows}
                  style={{ background: '#1e293b', border: '1px solid #22c55e', borderRadius: 6, color: '#4ade80', padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: !hasSideRows || exporting ? 'not-allowed' : 'pointer', opacity: !hasSideRows || exporting ? 0.5 : 1 }}
                >
                  {exporting === 'csv' ? 'Exporting...' : 'Export CSV'}
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('xlsx')}
                  disabled={exporting !== null || !hasSideRows}
                  style={{ background: '#1e293b', border: '1px solid #16a34a', borderRadius: 6, color: '#86efac', padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: !hasSideRows || exporting ? 'not-allowed' : 'pointer', opacity: !hasSideRows || exporting ? 0.5 : 1 }}
                >
                  {exporting === 'xlsx' ? 'Exporting...' : 'Export Excel'}
                </button>
              </div>
            </div>

            {!hasSideRows ? (
              <div style={{ textAlign: 'center', padding: 48, background: '#1e293b', borderRadius: 12, border: '1px solid #334155' }}>
                <p style={{ color: '#94a3b8', fontSize: 16, margin: 0, fontWeight: 600 }}>
                  No {side === 'sales' ? 'sales' : 'purchase'} records for {report.period}
                </p>
              </div>
            ) : (
              <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflowX: 'auto' }}>
                {side === 'sales' ? (
                  <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1000 }}>
                    <thead>
                      <tr style={{ background: '#0f172a' }}>
                        {['Doc #', 'Date', 'Customer TIN', 'Customer Name', 'Gross Sales', 'Taxable', 'Zero-Rated', 'Exempt', 'Output VAT'].map((h, i) => (
                          <th key={h} style={{ textAlign: i >= 4 ? 'right' : 'left', padding: '10px 12px', fontSize: 11, fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', borderBottom: '1px solid #334155' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {report.salesRecords.map((r) => (
                        <tr key={r.invoiceId}>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', fontWeight: 600, color: '#e2e8f0' }}>{r.invoiceNumber}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', color: '#94a3b8' }}>{formatDate(r.invoiceDate)}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', color: '#cbd5e1' }}>{r.customerTin}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', color: '#cbd5e1' }}>{r.customerName}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: '#38bdf8', fontWeight: 700 }}>{formatCurrency(r.grossSales)}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(r.taxableSales)}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: r.zeroRatedSales > 0 ? '#fbbf24' : '#94a3b8' }}>{formatCurrency(r.zeroRatedSales)}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: r.vatExemptSales > 0 ? '#fbbf24' : '#94a3b8' }}>{formatCurrency(r.vatExemptSales)}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: r.outputVat > 0 ? '#c084fc' : '#94a3b8' }}>{formatCurrency(r.outputVat)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 900 }}>
                    <thead>
                      <tr style={{ background: '#0f172a' }}>
                        {['Doc #', 'Date', 'Supplier TIN', 'Supplier Name', 'Gross Purchases', 'Input VAT'].map((h, i) => (
                          <th key={h} style={{ textAlign: i >= 4 ? 'right' : 'left', padding: '10px 12px', fontSize: 11, fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', borderBottom: '1px solid #334155' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {report.purchaseRecords.map((r) => (
                        <tr key={r.purchaseInvoiceId}>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', fontWeight: 600, color: '#e2e8f0' }}>{r.supplierInvoiceNumber}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', color: '#94a3b8' }}>{formatDate(r.invoiceDate)}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', color: '#cbd5e1' }}>{r.supplierTin}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', color: '#cbd5e1' }}>{r.supplierName}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: '#38bdf8', fontWeight: 700 }}>{formatCurrency(r.grossPurchases)}</td>
                          <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: r.inputVat > 0 ? '#c084fc' : '#94a3b8' }}>{formatCurrency(r.inputVat)}</td>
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