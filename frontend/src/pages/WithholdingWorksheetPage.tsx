import { useState, useCallback } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';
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

const inputStyle = 'bg-slate-950 border border-slate-700 rounded px-3 py-2 text-slate-100 text-[13px] w-full box-border';

const labelStyle = 'block text-[11px] text-slate-400 mb-1 font-medium';

const thStyle = 'px-3 py-2.5 text-[11px] font-semibold text-slate-500 uppercase tracking-[0.5px] border-b border-slate-700 text-left whitespace-nowrap';

const tdStyle = 'p-3 text-[13px] border-b border-slate-900 text-slate-200';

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
      className={`rounded-[10px] py-4 px-[18px] ${highlight ? 'bg-[#043f3d] border border-sky-500' : 'bg-slate-900 border border-slate-700'}`}
    >
      <div className="text-[11px] text-slate-400 uppercase tracking-[0.5px] mb-2">
        {label}
      </div>
      <div className={`text-xl font-bold ${highlight ? 'text-sky-400' : 'text-slate-100'}`}>
        {value}
      </div>
      {sub && <div className="text-[11px] text-slate-400 mt-1">{sub}</div>}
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
    <div className="text-slate-100">
      <div className="mb-6">
        <h1 className="text-2xl font-bold m-0 mb-1 text-slate-50">
          Withholding Tax Worksheets
        </h1>
        <p className="text-slate-400 m-0 text-sm">
          Generate and review BIR withholding tax returns for an ended reporting period.
        </p>
      </div>

      {/* Controls */}
      <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-5 mb-6">
        <h3 className="m-0 mb-4 text-xs text-slate-400 uppercase tracking-[0.5px]">
          Reporting Period
        </h3>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4 mb-4">
          <div>
            <label htmlFor="wt-form-type" className={labelStyle}>Form Type</label>
            <select
              id="wt-form-type"
              value={formType}
              onChange={(e) => switchFormType(e.target.value as WithholdingFormType)}
              className={inputStyle}
            >
              {FORM_TYPES.map((f) => (
                <option key={f.value} value={f.value}>{f.label} ({f.caption})</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="wt-period" className={labelStyle}>Period</label>
            <select
              id="wt-period"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className={inputStyle}
            >
              {periodOptions(formType).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
        </div>
        <div className="flex gap-2.5 flex-wrap">
          {canPrepareReturns && (
            <Button
              variant="primary"
              type="button"
              onClick={() => handleGenerate(false)}
              disabled={busy}
            >
              {generating ? 'Generating...' : 'Generate Worksheet'}
            </Button>
          )}
          {canReadReturns && (
            <Button variant="secondary" type="button" onClick={handleView} disabled={busy}>
              View Existing
            </Button>
          )}
          {!canPrepareReturns && !canReadReturns && (
            <span className="text-xs text-slate-400">
              Your role does not have access to withholding tax worksheets.
            </span>
          )}
        </div>
        {successNotice && (
          <div className="bg-green-900 text-green-300 px-4 py-2.5 rounded text-[13px] mt-4">
            {successNotice}
          </div>
        )}
        {showRegenerate && (
          <div className="bg-amber-900 text-amber-300 px-4 py-2.5 rounded text-[13px] mt-4">
            <div className="mb-2">A worksheet already exists for this period. Regenerating creates a new revision and supersedes the current one.</div>
            <Button
              variant="danger"
              size="sm"
              type="button"
              onClick={() => handleGenerate(true)}
              disabled={busy}
            >
              Replace Existing &amp; Regenerate
            </Button>
          </div>
        )}
      </div>

      {loadError && (
        <div className="bg-red-900 text-red-300 px-4 py-3.5 rounded-lg mb-6">
          <div className="font-bold mb-1">Withholding worksheet unavailable</div>
          <div className="text-[13px]">{loadError}</div>
        </div>
      )}

      {loading && (
        <div role="status" className="text-center p-12 text-slate-400">
          Loading withholding worksheet...
        </div>
      )}

      {w && summary && (
        <>
          {/* Worksheet header */}
          <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-4 mb-5">
            <div className="flex justify-between items-start flex-wrap gap-3">
              <div>
                <div className="text-base font-bold text-slate-50">{w.formName}</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  {w.formRevision} · {w.periodCode} ({w.periodScope === 'MONTH' ? 'Monthly' : 'Quarterly'}) · Revision {w.revision}
                </div>
              </div>
              <div className="text-xs text-slate-400 text-right">
                <div>Status: <span className={`${w.status === 'GENERATED' ? 'text-green-400' : 'text-amber-400'} font-semibold`}>{w.status}</span></div>
                <div>Data: <span className={`${w.dataStability === 'STABLE' ? 'text-green-400' : 'text-amber-400'} font-semibold`}>{w.dataStability}</span></div>
                <div>Generated {formatDate(w.generatedAt)} by {w.generatedByEmail || w.generatedBy}</div>
              </div>
            </div>
            <div className="mt-3 pt-3 border-t border-slate-700 text-xs text-slate-300">
              <div><strong className="text-slate-200">{w.withholdingAgent.registeredName}</strong> · TIN {w.withholdingAgent.tin} · RDO {w.withholdingAgent.rdoCode}</div>
              <div className="text-slate-400 mt-0.5">{w.withholdingAgent.registeredAddress}{w.withholdingAgent.zipCode ? ` ${w.withholdingAgent.zipCode}` : ''}</div>
              <div className="text-slate-500 mt-0.5">{w.periodStart} → {w.periodEnd}</div>
            </div>
          </div>

          {/* Summary cards */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3 mb-6">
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
            <div className="bg-amber-900 border border-amber-600 rounded-[10px] p-3.5 mb-6">
              <div className="font-bold text-[13px] text-amber-300 mb-1.5">
                {w.warnings.length} Warning{w.warnings.length > 1 ? 's' : ''}
              </div>
              {w.warnings.map((warn, idx) => (
                <div key={idx} className="text-xs text-amber-200 py-0.5">
                  <span className="font-semibold">[{warningLabel(warn)}]</span> {warn.message}
                </div>
              ))}
            </div>
          )}

          {/* ATC grouping (Schedule 1) */}
          <section className="mb-6">
            <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
              <h2 className="m-0 text-base font-bold text-slate-50">
                ATC Schedule {w.formType === '0619E' ? '(Schedule 1 — Monthly)' : '(Schedule 1 — Quarterly)'}
              </h2>
              {w.atcGroups.length > 0 && (
                <Button variant="success" onClick={exportAtcSchedule}>
                  Export ATC CSV
                </Button>
              )}
            </div>
            {w.atcGroups.length === 0 ? (
              <div className="text-center p-8 bg-slate-900 rounded-[10px] border border-slate-700 text-slate-400 text-sm">
                No ATC groups for {w.periodCode}.
              </div>
            ) : (
              <div className="bg-slate-900 border border-slate-700 rounded-[10px] overflow-x-auto">
                <table className="w-full border-collapse min-w-[900px]">
                  <thead>
                    <tr className="bg-slate-950">
                      {['ATC', 'Rate', 'Nature of Income Payment', 'Tax Base', 'Tax Withheld', 'Transactions', 'Payees']
                        .map((h, i) => <th key={h} className={`${thStyle} ${i >= 3 ? 'text-right' : 'text-left'}`}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {w.atcGroups.map((g) => (
                      <tr key={`${g.atcCode}-${g.taxRate}`}>
                        <td className={`${tdStyle} font-semibold text-purple-400`}>{g.atcCode}</td>
                        <td className={tdStyle}>{formatRate(g.taxRate)}</td>
                        <td className={`${tdStyle} text-slate-400`}>{g.natureOfIncomePayment}</td>
                        <td className={`${tdStyle} text-right text-slate-200`}>{formatCurrency(g.taxBase)}</td>
                        <td className={`${tdStyle} text-right text-sky-400 font-bold`}>{formatCurrency(g.taxWithheld)}</td>
                        <td className={`${tdStyle} text-right text-slate-400`}>{g.transactionCount}</td>
                        <td className={`${tdStyle} text-right text-slate-400`}>{g.payeeCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Payee schedule (1601-EQ only) */}
          {w.formType === '1601EQ' && w.payeeSchedule && (
            <section className="mb-6">
              <h2 className="m-0 mb-3 text-base font-bold text-slate-50">
                Alphabetical List of Payees (QAP)
              </h2>
              {w.payeeSchedule.length === 0 ? (
                <div className="text-center p-8 bg-slate-900 rounded-[10px] border border-slate-700 text-slate-400 text-sm">
                  No payees for {w.periodCode}.
                </div>
              ) : (
                <div className="bg-slate-900 border border-slate-700 rounded-[10px] overflow-x-auto">
                  <table className="w-full border-collapse min-w-[1000px]">
                    <thead>
                      <tr className="bg-slate-950">
                        {['Payee TIN', 'Payee Name', 'ATC', 'Rate', 'Nature of Income Payment', 'Tax Base', 'Tax Withheld', 'Transactions']
                          .map((h, i) => <th key={h} className={`${thStyle} ${i >= 5 ? 'text-right' : 'text-left'}`}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {w.payeeSchedule.map((p, idx) => (
                        <tr key={`${p.payeeTin}-${p.atcCode}-${p.taxRate}-${idx}`}>
                          <td className={`${tdStyle} text-slate-400`}>{p.payeeTin || '-'}</td>
                          <td className={`${tdStyle} font-semibold text-slate-200`}>{p.payeeName}</td>
                          <td className={`${tdStyle} text-purple-400 font-semibold`}>{p.atcCode}</td>
                          <td className={tdStyle}>{formatRate(p.taxRate)}</td>
                          <td className={`${tdStyle} text-slate-400`}>{p.natureOfIncomePayment}</td>
                          <td className={`${tdStyle} text-right`}>{formatCurrency(p.taxBase)}</td>
                          <td className={`${tdStyle} text-right text-sky-400 font-bold`}>{formatCurrency(p.taxWithheld)}</td>
                          <td className={`${tdStyle} text-right text-slate-400`}>{p.transactionCount}</td>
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
            <section className="mb-6">
              <h2 className="m-0 mb-3 text-base font-bold text-slate-50">
                Monthly Remittance Breakdown
              </h2>
              <div className="bg-slate-900 border border-slate-700 rounded-[10px] overflow-x-auto">
                <table className="w-full border-collapse min-w-[800px]">
                  <thead>
                    <tr className="bg-slate-950">
                      {['Month', 'Tax Base', 'Tax Withheld', 'Transactions', 'Related 0619-E']
                        .map((h, i) => <th key={h} className={`${thStyle} ${i >= 1 && i <= 3 ? 'text-right' : 'text-left'}`}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {w.monthlyBreakdown.map((m: MonthlyRemittanceLine) => (
                      <tr key={m.monthCode}>
                        <td className={`${tdStyle} font-semibold`}>{m.monthCode}</td>
                        <td className={`${tdStyle} text-right`}>{formatCurrency(m.taxBase)}</td>
                        <td className={`${tdStyle} text-right text-sky-400 font-bold`}>{formatCurrency(m.taxWithheld)}</td>
                        <td className={`${tdStyle} text-right text-slate-400`}>{m.transactionCount}</td>
                        <td className={`${tdStyle} ${m.form0619ERemitted !== undefined ? 'text-green-400' : 'text-slate-500'}`}>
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
                <div className="text-xs text-slate-400 mt-2">
                  Related 0619-E worksheets: {related.monthlyRemittances.map((r) => r.periodCode).join(', ')}
                </div>
              )}
            </section>
          )}

          {/* BIR form lines */}
          <section className="mb-6">
            <h2 className="m-0 mb-3 text-base font-bold text-slate-50">
              Form Summary Lines
            </h2>
            <div className="bg-slate-900 border border-slate-700 rounded-[10px] overflow-x-auto">
              <table className="w-full border-collapse min-w-[600px]">
                <thead>
                  <tr className="bg-slate-950">
                    {['Line', 'Label', 'Value'].map((h) => <th key={h} className={thStyle}>{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {w.formLines.map((line, idx) => (
                    <tr key={`${line.line}-${idx}`}>
                      <td className={`${tdStyle} text-slate-400 font-semibold`}>{line.line}</td>
                      <td className={tdStyle}>{line.label}</td>
                      <td className={`${tdStyle} text-slate-200`}>
                        {typeof line.value === 'number' ? formatCurrency(line.value) : line.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Transactions */}
          <section className="mb-6">
            <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
              <h2 className="m-0 text-base font-bold text-slate-50">
                Source Transactions ({w.transactions ? w.transactions.length : w.sourceTransactionCount})
              </h2>
              {w.transactions && w.transactions.length > 0 && (
                <Button variant="success" onClick={exportTransactions}>
                  Export Transactions CSV
                </Button>
              )}
            </div>
            {!w.transactions || w.transactions.length === 0 ? (
              <div className="text-center p-8 bg-slate-900 rounded-[10px] border border-slate-700 text-slate-400 text-sm">
                No source transactions returned for {w.periodCode}.
              </div>
            ) : (
              <div className="bg-slate-900 border border-slate-700 rounded-[10px] overflow-x-auto">
                <table className="w-full border-collapse min-w-[1100px]">
                  <thead>
                    <tr className="bg-slate-950">
                      {['Supplier Invoice #', 'Invoice Date', 'Payee', 'Payee TIN', 'ATC', 'Rate', 'Tax Base', 'Tax Withheld']
                        .map((h, i) => <th key={h} className={`${thStyle} ${i >= 6 ? 'text-right' : 'text-left'}`}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {w.transactions.map((t) => (
                      <tr key={t.purchaseInvoiceId}>
                        <td className={`${tdStyle} font-semibold text-slate-200`}>{t.supplierInvoiceNumber}</td>
                        <td className={`${tdStyle} text-slate-400`}>{formatDate(t.invoiceDate)}</td>
                        <td className={tdStyle}>{t.payeeName}</td>
                        <td className={`${tdStyle} text-slate-400`}>{t.payeeTin || '-'}</td>
                        <td className={`${tdStyle} text-purple-400 font-semibold`}>{t.atcCode}</td>
                        <td className={tdStyle}>{formatRate(t.taxRate)}</td>
                        <td className={`${tdStyle} text-right`}>{formatCurrency(t.taxBase)}</td>
                        <td className={`${tdStyle} text-right text-sky-400 font-bold`}>{formatCurrency(t.taxWithheld)}</td>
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
