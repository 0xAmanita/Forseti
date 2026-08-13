import { useState, useCallback } from 'react';
import type { CSSProperties } from 'react';
import { api } from '../services/api';
import { useRBAC } from '../hooks/useRBAC';
import { formatCurrency, formatDate } from '../utils/reportExport';
import type {
  AtcGroup,
  GetWorksheetResult,
  MonthlyRemittanceLine,
  WithholdingFormType,
  WithholdingTransaction,
  WithholdingWarning,
  WithholdingWorksheet,
} from '../types';

const FORM_TYPES: { value: WithholdingFormType; label: string; caption: string }[] = [
  { value: '0619E', label: 'BIR Form No. 0619-E', caption: 'Monthly' },
  { value: '1601EQ', label: 'BIR Form No. 1601-EQ', caption: 'Quarterly' },
];

const inputStyle: CSSProperties = {
  background: '#0f172a',
  border: '1px solid #334155',
  borderRadius: 4,
  padding: '8px 12px',
  color: '#f1f5f9',
  fontSize: 13,
  width: '100%',
  boxSizing: 'border-box',
};

const labelStyle: CSSProperties = {
  display: 'block',
  fontSize: 11,
  color: '#94a3b8',
  marginBottom: 4,
  fontWeight: 500,
};

const buttonPrimary: CSSProperties = {
  background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 6,
  padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
};

const buttonSecondary: CSSProperties = {
  background: '#1e293b', border: '1px solid #475569', borderRadius: 6,
  color: '#cbd5e1', padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
};

const thStyle: CSSProperties = {
  padding: '10px 12px',
  fontSize: 11,
  fontWeight: 600,
  color: '#64748b',
  textTransform: 'uppercase',
  letterSpacing: '0.5px',
  borderBottom: '1px solid #334155',
  textAlign: 'left',
  whiteSpace: 'nowrap',
};

const tdStyle: CSSProperties = {
  padding: '12px',
  fontSize: 13,
  borderBottom: '1px solid #1e293b',
  color: '#e2e8f0',
};

function periodOptions(formType: WithholdingFormType): string[] {
  const currentYear = new Date().getFullYear();
  const options: string[] = [];
  if (formType === '1601EQ') {
    for (let year = currentYear; year >= currentYear - 2; year--) {
      for (let q = 4; q >= 1; q--) options.push(`${year}-Q${q}`);
    }
  } else {
    // 0619-E is only filed for months 1 and 2 of a quarter (month 3 is illegal).
    for (let year = currentYear; year >= currentYear - 2; year--) {
      for (let m = 12; m >= 1; m--) {
        if (m % 3 === 0) continue;
        options.push(`${year}-${String(m).padStart(2, '0')}`);
      }
    }
  }
  return options;
}

function defaultPeriod(formType: WithholdingFormType): string {
  const now = new Date();
  if (formType === '1601EQ') {
    const d = new Date(now.getFullYear(), now.getMonth() - 3, 1);
    return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
  }
  let d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  while ((d.getMonth() + 1) % 3 === 0) {
    d = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formLabel(formType: WithholdingFormType): string {
  return FORM_TYPES.find((f) => f.value === formType)?.label ?? formType;
}

function SummaryCard({ label, value, sub, highlight }: { label: string; value: string; sub?: string; highlight?: boolean }) {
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
        {value}
      </div>
      {sub && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const content = [headers, ...rows].map((r) => r.map(escape).join(',')).join('\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

function warningLabel(w: WithholdingWarning): string {
  switch (w.code) {
    case 'NO_WITHHOLDING_TRANSACTIONS':
      return 'No transactions';
    case 'MISSING_ATC':
      return 'Missing ATC';
    case 'MISSING_PAYEE_TIN':
      return 'Missing payee TIN';
    case 'RATE_MISMATCH':
      return 'Rate mismatch';
    case 'ZERO_TAX_BASE':
      return 'Zero tax base';
    case 'SUPPLIER_NOT_FOUND':
      return 'Supplier not found';
    case 'ATC_RATE_NOT_CONFIGURED':
      return 'ATC rate not configured';
    case 'MONTHLY_REMITTANCE_MISMATCH':
      return 'Monthly remittance mismatch';
    default:
      return w.code;
  }
}

function formatRate(rate: number): string {
  return `${(rate * 100).toFixed(2)}%`;
}

function atcRows(atcGroups: AtcGroup[]): (string | number)[][] {
  return atcGroups.map((g) => [
    g.atcCode,
    formatRate(g.taxRate),
    g.natureOfIncomePayment,
    g.taxBase,
    g.taxWithheld,
    g.transactionCount,
    g.payeeCount,
  ]);
}

function transactionRows(transactions: WithholdingTransaction[]): (string | number)[][] {
  return transactions.map((t) => [
    t.supplierInvoiceNumber,
    t.invoiceDate,
    t.payeeName,
    t.payeeTin,
    t.atcCode,
    formatRate(t.taxRate),
    t.taxBase,
    t.taxWithheld,
  ]);
}

export default function WithholdingWorksheetPage() {
  const { canPrepareReturns, canReadReturns } = useRBAC();

  const [formType, setFormType] = useState<WithholdingFormType>('0619E');
  const [period, setPeriod] = useState<string>(() => defaultPeriod('0619E'));
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [showRegenerate, setShowRegenerate] = useState(false);
  const [worksheet, setWorksheet] = useState<WithholdingWorksheet | null>(null);
  const [related, setRelated] = useState<GetWorksheetResult['related']>(undefined);

  const switchFormType = (next: WithholdingFormType) => {
    setFormType(next);
    setPeriod(defaultPeriod(next));
    setWorksheet(null);
    setRelated(undefined);
    setLoadError(null);
    setSuccessNotice(null);
    setShowRegenerate(false);
  };

  const handleGenerate = useCallback(async (force = false) => {
    setGenerating(true);
    setLoadError(null);
    setSuccessNotice(null);
    setWorksheet(null);
    setRelated(undefined);
    try {
      const res = await api.generateWithholdingWorksheet({
        period,
        formType,
        includeTransactions: true,
        regenerate: force,
      });
      if (!res.success) {
        if (!force && res.code === 'WORKSHEET_ALREADY_EXISTS') {
          setLoadError(`${res.error} Replace the existing worksheet to generate a new revision.`);
          setShowRegenerate(true);
          return;
        }
        setLoadError(res.error || 'Unable to generate the withholding worksheet.');
        return;
      }
      setShowRegenerate(false);
      setSuccessNotice(`${formLabel(formType)} generated for ${period}${force ? ' (revision regenerated)' : ''}.`);
      setWorksheet(res.data as WithholdingWorksheet);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Unable to generate the withholding worksheet.');
    } finally {
      setGenerating(false);
    }
  }, [period, formType]);

  const handleView = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setSuccessNotice(null);
    setShowRegenerate(false);
    try {
      const res = await api.getWithholdingWorksheet(period, formType, { includeTransactions: true });
      if (!res.success) {
        if (res.code === 'NOT_FOUND') {
          setLoadError(`No ${formLabel(formType)} worksheet has been generated for ${period}. Generate it to create the worksheet.`);
          return;
        }
        setLoadError(res.error || 'Unable to load the withholding worksheet.');
        return;
      }
      const data = res.data as GetWorksheetResult;
      setWorksheet(data.worksheet);
      setRelated(data.related);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load the withholding worksheet.');
    } finally {
      setLoading(false);
    }
  }, [period, formType]);

  const busy = loading || generating;
  const w = worksheet;
  const summary = w?.summary;

  const exportAtcSchedule = () => {
    if (!w) return;
    downloadCsv(
      `withholding_${w.formType}_${w.periodCode}_atc.csv`,
      ['ATC', 'Rate', 'Nature of Income Payment', 'Tax Base', 'Tax Withheld', 'Transactions', 'Payees'],
      atcRows(w.atcGroups)
    );
  };

  const exportTransactions = () => {
    if (!w || !w.transactions) return;
    downloadCsv(
      `withholding_${w.formType}_${w.periodCode}_transactions.csv`,
      ['Supplier Invoice #', 'Invoice Date', 'Payee', 'Payee TIN', 'ATC', 'Rate', 'Tax Base', 'Tax Withheld'],
      transactionRows(w.transactions)
    );
  };

  return (
    <div style={{ color: '#f1f5f9' }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>
          Withholding Tax Worksheets
        </h1>
        <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>
          Generate and review BIR withholding tax returns for an ended reporting period.
        </p>
      </div>

      {/* Controls */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20, marginBottom: 24 }}>
        <h3 style={{ margin: '0 0 16px 0', fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
          Reporting Period
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 16 }}>
          <div>
            <label htmlFor="wt-form-type" style={labelStyle}>Form Type</label>
            <select
              id="wt-form-type"
              value={formType}
              onChange={(e) => switchFormType(e.target.value as WithholdingFormType)}
              style={inputStyle}
            >
              {FORM_TYPES.map((f) => (
                <option key={f.value} value={f.value}>{f.label} ({f.caption})</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="wt-period" style={labelStyle}>Period</label>
            <select
              id="wt-period"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              style={inputStyle}
            >
              {periodOptions(formType).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {canPrepareReturns && (
            <button
              type="button"
              onClick={() => handleGenerate(false)}
              disabled={busy}
              style={busy ? { ...buttonPrimary, opacity: 0.6, cursor: 'not-allowed' } : buttonPrimary}
            >
              {generating ? 'Generating...' : 'Generate Worksheet'}
            </button>
          )}
          {canReadReturns && (
            <button type="button" onClick={handleView} disabled={busy} style={buttonSecondary}>
              View Existing
            </button>
          )}
          {!canPrepareReturns && !canReadReturns && (
            <span style={{ fontSize: 12, color: '#94a3b8' }}>
              Your role does not have access to withholding tax worksheets.
            </span>
          )}
        </div>
        {successNotice && (
          <div style={{ background: '#14532d', color: '#86efac', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginTop: 16 }}>
            {successNotice}
          </div>
        )}
        {showRegenerate && (
          <div style={{ background: '#78350f', color: '#fcd34d', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginTop: 16 }}>
            <div style={{ marginBottom: 8 }}>A worksheet already exists for this period. Regenerating creates a new revision and supersedes the current one.</div>
            <button
              type="button"
              onClick={() => handleGenerate(true)}
              disabled={busy}
              style={{ background: '#d97706', color: '#fff', border: 'none', borderRadius: 4, padding: '6px 14px', fontSize: 12, fontWeight: 600, cursor: busy ? 'not-allowed' : 'pointer' }}
            >
              Replace Existing &amp; Regenerate
            </button>
          </div>
        )}
      </div>

      {loadError && (
        <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '14px 16px', borderRadius: 8, marginBottom: 24 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Withholding worksheet unavailable</div>
          <div style={{ fontSize: 13 }}>{loadError}</div>
        </div>
      )}

      {loading && (
        <div role="status" style={{ textAlign: 'center', padding: 48, color: '#94a3b8' }}>
          Loading withholding worksheet...
        </div>
      )}

      {w && summary && (
        <>
          {/* Worksheet header */}
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 16, marginBottom: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>{w.formName}</div>
                <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                  {w.formRevision} · {w.periodCode} ({w.periodScope === 'MONTH' ? 'Monthly' : 'Quarterly'}) · Revision {w.revision}
                </div>
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8', textAlign: 'right' }}>
                <div>Status: <span style={{ color: w.status === 'GENERATED' ? '#4ade80' : '#fbbf24', fontWeight: 600 }}>{w.status}</span></div>
                <div>Data: <span style={{ color: w.dataStability === 'STABLE' ? '#4ade80' : '#fbbf24', fontWeight: 600 }}>{w.dataStability}</span></div>
                <div>Generated {formatDate(w.generatedAt)} by {w.generatedByEmail || w.generatedBy}</div>
              </div>
            </div>
            <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #334155', fontSize: 12, color: '#cbd5e1' }}>
              <div><strong style={{ color: '#e2e8f0' }}>{w.withholdingAgent.registeredName}</strong> · TIN {w.withholdingAgent.tin} · RDO {w.withholdingAgent.rdoCode}</div>
              <div style={{ color: '#94a3b8', marginTop: 2 }}>{w.withholdingAgent.registeredAddress}{w.withholdingAgent.zipCode ? ` ${w.withholdingAgent.zipCode}` : ''}</div>
              <div style={{ color: '#64748b', marginTop: 2 }}>{w.periodStart} → {w.periodEnd}</div>
            </div>
          </div>

          {/* Summary cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 24 }}>
            <SummaryCard label="Total Tax Withheld" value={formatCurrency(summary.totalTaxWithheld)} highlight />
            <SummaryCard label="Total Tax Base" value={formatCurrency(summary.totalTaxBase)} />
            <SummaryCard label="Transactions" value={String(summary.transactionCount)} sub={`${summary.payeeCount} payees`} />
            <SummaryCard label="ATC Categories" value={String(summary.atcCount)} />
            {w.formType === '1601EQ' && (
              <>
                <SummaryCard label="Less Remitted Prev. Months" value={formatCurrency(summary.lessRemittedPreviousMonths ?? 0)} />
                <SummaryCard label="Tax Still Due" value={formatCurrency(summary.taxStillDue ?? 0)} />
              </>
            )}
          </div>

          {/* Warnings */}
          {w.warnings.length > 0 && (
            <div style={{ background: '#78350f', border: '1px solid #d97706', borderRadius: 10, padding: 14, marginBottom: 24 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: '#fcd34d', marginBottom: 6 }}>
                {w.warnings.length} Warning{w.warnings.length > 1 ? 's' : ''}
              </div>
              {w.warnings.map((warn, idx) => (
                <div key={idx} style={{ fontSize: 12, color: '#fde68a', padding: '2px 0' }}>
                  <span style={{ fontWeight: 600 }}>[{warningLabel(warn)}]</span> {warn.message}
                </div>
              ))}
            </div>
          )}

          {/* ATC grouping (Schedule 1) */}
          <section style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>
                ATC Schedule {w.formType === '0619E' ? '(Schedule 1 — Monthly)' : '(Schedule 1 — Quarterly)'}
              </h2>
              {w.atcGroups.length > 0 && (
                <button type="button" onClick={exportAtcSchedule} style={buttonSecondary}>
                  Export ATC CSV
                </button>
              )}
            </div>
            {w.atcGroups.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 32, background: '#1e293b', borderRadius: 10, border: '1px solid #334155', color: '#94a3b8', fontSize: 14 }}>
                No ATC groups for {w.periodCode}.
              </div>
            ) : (
              <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 900 }}>
                  <thead>
                    <tr style={{ background: '#0f172a' }}>
                      {['ATC', 'Rate', 'Nature of Income Payment', 'Tax Base', 'Tax Withheld', 'Transactions', 'Payees']
                        .map((h, i) => <th key={h} style={{ ...thStyle, textAlign: i >= 3 ? 'right' : 'left' }}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {w.atcGroups.map((g) => (
                      <tr key={`${g.atcCode}-${g.taxRate}`}>
                        <td style={{ ...tdStyle, fontWeight: 600, color: '#c084fc' }}>{g.atcCode}</td>
                        <td style={tdStyle}>{formatRate(g.taxRate)}</td>
                        <td style={{ ...tdStyle, color: '#94a3b8' }}>{g.natureOfIncomePayment}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(g.taxBase)}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', color: '#38bdf8', fontWeight: 700 }}>{formatCurrency(g.taxWithheld)}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', color: '#94a3b8' }}>{g.transactionCount}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', color: '#94a3b8' }}>{g.payeeCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Payee schedule (1601-EQ only) */}
          {w.formType === '1601EQ' && w.payeeSchedule && (
            <section style={{ marginBottom: 24 }}>
              <h2 style={{ margin: '0 0 12px 0', fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>
                Alphabetical List of Payees (QAP)
              </h2>
              {w.payeeSchedule.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 32, background: '#1e293b', borderRadius: 10, border: '1px solid #334155', color: '#94a3b8', fontSize: 14 }}>
                  No payees for {w.periodCode}.
                </div>
              ) : (
                <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1000 }}>
                    <thead>
                      <tr style={{ background: '#0f172a' }}>
                        {['Payee TIN', 'Payee Name', 'ATC', 'Rate', 'Nature of Income Payment', 'Tax Base', 'Tax Withheld', 'Transactions']
                          .map((h, i) => <th key={h} style={{ ...thStyle, textAlign: i >= 5 ? 'right' : 'left' }}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {w.payeeSchedule.map((p, idx) => (
                        <tr key={`${p.payeeTin}-${p.atcCode}-${p.taxRate}-${idx}`}>
                          <td style={{ ...tdStyle, color: '#94a3b8' }}>{p.payeeTin || '-'}</td>
                          <td style={{ ...tdStyle, fontWeight: 600, color: '#e2e8f0' }}>{p.payeeName}</td>
                          <td style={{ ...tdStyle, color: '#c084fc', fontWeight: 600 }}>{p.atcCode}</td>
                          <td style={tdStyle}>{formatRate(p.taxRate)}</td>
                          <td style={{ ...tdStyle, color: '#94a3b8' }}>{p.natureOfIncomePayment}</td>
                          <td style={{ ...tdStyle, textAlign: 'right' }}>{formatCurrency(p.taxBase)}</td>
                          <td style={{ ...tdStyle, textAlign: 'right', color: '#38bdf8', fontWeight: 700 }}>{formatCurrency(p.taxWithheld)}</td>
                          <td style={{ ...tdStyle, textAlign: 'right', color: '#94a3b8' }}>{p.transactionCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Monthly breakdown (1601-EQ only) */}
          {w.formType === '1601EQ' && w.monthlyBreakdown && (
            <section style={{ marginBottom: 24 }}>
              <h2 style={{ margin: '0 0 12px 0', fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>
                Monthly Remittance Breakdown
              </h2>
              <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 800 }}>
                  <thead>
                    <tr style={{ background: '#0f172a' }}>
                      {['Month', 'Tax Base', 'Tax Withheld', 'Transactions', 'Related 0619-E']
                        .map((h, i) => <th key={h} style={{ ...thStyle, textAlign: i >= 1 && i <= 3 ? 'right' : 'left' }}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {w.monthlyBreakdown.map((m: MonthlyRemittanceLine) => (
                      <tr key={m.monthCode}>
                        <td style={{ ...tdStyle, fontWeight: 600 }}>{m.monthCode}</td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>{formatCurrency(m.taxBase)}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', color: '#38bdf8', fontWeight: 700 }}>{formatCurrency(m.taxWithheld)}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', color: '#94a3b8' }}>{m.transactionCount}</td>
                        <td style={{ ...tdStyle, color: m.form0619ERemitted !== undefined ? '#4ade80' : '#64748b' }}>
                          {m.form0619EWorksheetId
                            ? `Remitted ${formatCurrency(m.form0619ERemitted ?? 0)}`
                            : 'Not filed'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {related && related.monthlyRemittances && related.monthlyRemittances.length > 0 && (
                <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>
                  Related 0619-E worksheets: {related.monthlyRemittances.map((r) => r.periodCode).join(', ')}
                </div>
              )}
            </section>
          )}

          {/* BIR form lines */}
          <section style={{ marginBottom: 24 }}>
            <h2 style={{ margin: '0 0 12px 0', fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>
              Form Summary Lines
            </h2>
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 600 }}>
                <thead>
                  <tr style={{ background: '#0f172a' }}>
                    {['Line', 'Label', 'Value'].map((h) => <th key={h} style={thStyle}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {w.formLines.map((line, idx) => (
                    <tr key={`${line.line}-${idx}`}>
                      <td style={{ ...tdStyle, color: '#94a3b8', fontWeight: 600 }}>{line.line}</td>
                      <td style={tdStyle}>{line.label}</td>
                      <td style={{ ...tdStyle, color: '#e2e8f0' }}>
                        {typeof line.value === 'number' ? formatCurrency(line.value) : line.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Transactions */}
          <section style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>
                Source Transactions ({w.transactions ? w.transactions.length : w.sourceTransactionCount})
              </h2>
              {w.transactions && w.transactions.length > 0 && (
                <button type="button" onClick={exportTransactions} style={buttonSecondary}>
                  Export Transactions CSV
                </button>
              )}
            </div>
            {!w.transactions || w.transactions.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 32, background: '#1e293b', borderRadius: 10, border: '1px solid #334155', color: '#94a3b8', fontSize: 14 }}>
                No source transactions returned for {w.periodCode}.
              </div>
            ) : (
              <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1100 }}>
                  <thead>
                    <tr style={{ background: '#0f172a' }}>
                      {['Supplier Invoice #', 'Invoice Date', 'Payee', 'Payee TIN', 'ATC', 'Rate', 'Tax Base', 'Tax Withheld']
                        .map((h, i) => <th key={h} style={{ ...thStyle, textAlign: i >= 6 ? 'right' : 'left' }}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {w.transactions.map((t) => (
                      <tr key={t.purchaseInvoiceId}>
                        <td style={{ ...tdStyle, fontWeight: 600, color: '#e2e8f0' }}>{t.supplierInvoiceNumber}</td>
                        <td style={{ ...tdStyle, color: '#94a3b8' }}>{formatDate(t.invoiceDate)}</td>
                        <td style={tdStyle}>{t.payeeName}</td>
                        <td style={{ ...tdStyle, color: '#94a3b8' }}>{t.payeeTin || '-'}</td>
                        <td style={{ ...tdStyle, color: '#c084fc', fontWeight: 600 }}>{t.atcCode}</td>
                        <td style={tdStyle}>{formatRate(t.taxRate)}</td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>{formatCurrency(t.taxBase)}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', color: '#38bdf8', fontWeight: 700 }}>{formatCurrency(t.taxWithheld)}</td>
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
