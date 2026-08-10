import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import CustomerAutocomplete from '../components/CustomerAutocomplete';
import type { CustomerItem } from '../components/CustomerAutocomplete';
import {
  formatCurrency,
  formatDate,
  exportSalesReportCsv,
  exportSalesReportXlsx,
} from '../utils/reportExport';
import type { SalesReport, ReportInvoiceStatus } from '../utils/reportExport';

type StatusFilter = 'ALL' | ReportInvoiceStatus;

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'ISSUED', label: 'Issued' },
  { value: 'VOID', label: 'Void' },
];

const statusColors: Record<ReportInvoiceStatus, string> = {
  DRAFT: '#854d0e',
  ISSUED: '#065f46',
  VOID: '#7f1d1d',
};

interface SummaryStat {
  label: string;
  value: number;
  highlight?: boolean;
}

function SummaryCard({ stat }: { stat: SummaryStat }) {
  return (
    <div
      style={{
        background: stat.highlight ? '#0c2433' : '#1e293b',
        border: stat.highlight ? '1px solid #0ea5e9' : '1px solid #334155',
        borderRadius: 10,
        padding: '16px 18px',
      }}
    >
      <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 8 }}>
        {stat.label}
      </div>
      <div style={{ fontSize: 20, fontWeight: 700, color: stat.highlight ? '#38bdf8' : '#f1f5f9' }}>
        {formatCurrency(stat.value)}
      </div>
    </div>
  );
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

const fieldErrorStyle: React.CSSProperties = { color: '#f87171', fontSize: 11, marginTop: 4 };

const buttonPrimary: React.CSSProperties = {
  background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 6,
  padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
};

const buttonSecondary: React.CSSProperties = {
  background: '#1e293b', border: '1px solid #475569', borderRadius: 6,
  color: '#cbd5e1', padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
};

export default function SalesReportPage() {
  const today = new Date();
  const [dateFrom, setDateFrom] = useState<string>(
    new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10)
  );
  const [dateTo, setDateTo] = useState<string>(today.toISOString().slice(0, 10));
  const [customerName, setCustomerName] = useState<string>('');
  const [status, setStatus] = useState<StatusFilter>('ALL');

  const [fieldErrors, setFieldErrors] = useState<{ dateFrom?: string; dateTo?: string }>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [report, setReport] = useState<SalesReport | null>(null);
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const validate = (): boolean => {
    const errors: { dateFrom?: string; dateTo?: string } = {};
    if (!dateFrom) errors.dateFrom = 'Start date is required.';
    if (!dateTo) errors.dateTo = 'End date is required.';
    if (dateFrom && isNaN(new Date(dateFrom).getTime())) errors.dateFrom = 'Start date is invalid.';
    if (dateTo && isNaN(new Date(dateTo).getTime())) errors.dateTo = 'End date is invalid.';
    if (dateFrom && dateTo && !errors.dateFrom && !errors.dateTo && dateFrom > dateTo) {
      errors.dateTo = 'End date must be on or after the start date.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const buildParams = (): Record<string, string> => {
    const params: Record<string, string> = {};
    if (dateFrom) params.dateFrom = dateFrom;
    if (dateTo) params.dateTo = dateTo;
    if (customerName.trim()) params.customerName = customerName.trim();
    if (status !== 'ALL') params.status = status;
    return params;
  };

  const runReport = useCallback(async (params: Record<string, string>) => {
    setLoading(true);
    setLoadError(null);
    setReport(null);
    setExportNotice(null);
    try {
      const res = await api.getSalesReport(params);
      if (res.success && res.data) {
        setReport(res.data);
      } else {
        setLoadError(res.error || 'Unable to load sales report.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load sales report.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Load the report immediately with the default reporting period (current
  // month-to-date) without requiring the user to click Apply Filters first.
  useEffect(() => {
    runReport({ dateFrom, dateTo });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleApply = async () => {
    if (!validate()) return;
    await runReport(buildParams());
  };

  const handleReset = async () => {
    const defaults = {
      dateFrom: new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10),
      dateTo: today.toISOString().slice(0, 10),
    };
    setDateFrom(defaults.dateFrom);
    setDateTo(defaults.dateTo);
    setCustomerName('');
    setStatus('ALL');
    setFieldErrors({});
    setLoadError(null);
    setReport(null);
    setExportNotice(null);
    await runReport(defaults);
  };

  const handleClearCustomer = () => {
    setCustomerName('');
  };

  const handleSelectCustomer = (customer: CustomerItem) => {
    setCustomerName(customer.customerName);
  };

  const handleExport = async (format: 'csv' | 'xlsx') => {
    if (!report) return;
    setExporting(format);
    setExportNotice(null);
    try {
      if (format === 'csv') {
        exportSalesReportCsv(report);
      } else {
        exportSalesReportXlsx(report);
      }
      setExportNotice(`Report exported as ${format === 'csv' ? 'CSV' : 'Excel'}.`);
      setTimeout(() => setExportNotice(null), 4000);
    } catch {
      setExportNotice('Export failed. Please try again.');
      setTimeout(() => setExportNotice(null), 4000);
    } finally {
      setExporting(null);
    }
  };

  const hasData = report !== null;
  const noTransactions = hasData && report.transactions.length === 0;

  const summaryStats: SummaryStat[] = hasData
    ? [
        { label: 'Total Sales', value: report.summary.totalSales, highlight: true },
        { label: 'Taxable Sales', value: report.summary.taxableSales },
        { label: 'VATable Sales', value: report.summary.vatableSales },
        { label: 'Zero-Rated Sales', value: report.summary.zeroRatedSales },
        { label: 'VAT-Exempt Sales', value: report.summary.vatExemptSales },
        { label: 'Output VAT', value: report.summary.outputVat },
      ]
    : [];

  const vatBreakdown = hasData
    ? [
        { label: 'Taxable Sales', value: report.summary.taxableSales },
        { label: 'VATable Sales', value: report.summary.vatableSales },
        { label: 'Zero-Rated Sales', value: report.summary.zeroRatedSales },
        { label: 'VAT-Exempt Sales', value: report.summary.vatExemptSales },
        { label: 'Output VAT', value: report.summary.outputVat },
      ]
    : [];

  return (
    <div style={{ color: '#f1f5f9' }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>Sales Report</h1>
        <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>
          Review sales transactions and VAT information for a selected reporting period.
        </p>
      </div>

      {/* Filters */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20, marginBottom: 24 }}>
        <h3 style={{ margin: '0 0 16px 0', fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
          Reporting Filters
        </h3>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: 16,
            marginBottom: 16,
          }}
        >
          <div>
            <label htmlFor="rep-dateFrom" style={labelStyle}>Date From</label>
            <input
              id="rep-dateFrom"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              style={inputStyle}
            />
            {fieldErrors.dateFrom && <div style={fieldErrorStyle}>{fieldErrors.dateFrom}</div>}
          </div>
          <div>
            <label htmlFor="rep-dateTo" style={labelStyle}>Date To</label>
            <input
              id="rep-dateTo"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              style={inputStyle}
            />
            {fieldErrors.dateTo && <div style={fieldErrorStyle}>{fieldErrors.dateTo}</div>}
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
              <div style={{ flex: 1 }}>
                <CustomerAutocomplete
                  value={customerName}
                  onSelectCustomer={handleSelectCustomer}
                  placeholder="All Customers (search to filter)"
                  label="Customer"
                />
              </div>
              {customerName && (
                <button
                  type="button"
                  onClick={handleClearCustomer}
                  title="Clear customer filter"
                  style={{ background: '#334155', border: '1px solid #475569', color: '#e2e8f0', borderRadius: 4, padding: '8px 10px', cursor: 'pointer', marginTop: 20 }}
                >
                  &times;
                </button>
              )}
            </div>
          </div>
          <div>
            <label htmlFor="rep-status" style={labelStyle}>Invoice Status</label>
            <select id="rep-status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} style={inputStyle}>
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" onClick={handleApply} disabled={loading} style={loading ? { ...buttonPrimary, opacity: 0.6, cursor: 'not-allowed' } : buttonPrimary}>
            {loading ? 'Loading...' : 'Apply Filters'}
          </button>
          <button type="button" onClick={handleReset} disabled={loading} style={buttonSecondary}>
            Reset
          </button>
        </div>
      </div>

      {loadError && (
        <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '14px 16px', borderRadius: 8, marginBottom: 24 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Unable to load sales report</div>
          <div style={{ fontSize: 13, marginBottom: 12 }}>
            Something went wrong while retrieving the sales report. Please try again.
          </div>
          <button type="button" onClick={handleApply} style={{ background: '#fca5a5', color: '#450a0a', border: 'none', borderRadius: 6, padding: '6px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
            Try Again
          </button>
        </div>
      )}

      {loading && (
        <div role="status" style={{ textAlign: 'center', padding: 48, color: '#94a3b8' }}>
          Loading sales report...
        </div>
      )}

      {hasData && (
        <>
          {/* Sales summary */}
          <section style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>Sales Summary</h2>
              <span style={{ fontSize: 12, color: '#94a3b8' }}>
                {report.transactions.length} transaction(s) · {formatDate(report.dateFrom)} → {formatDate(report.dateTo)}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              {summaryStats.map((stat) => (
                <SummaryCard key={stat.label} stat={stat} />
              ))}
            </div>
          </section>

          {/* VAT Breakdown */}
          <section style={{ marginBottom: 24 }}>
            <h2 style={{ margin: '0 0 12px 0', fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>VAT Breakdown</h2>
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflow: 'hidden' }}>
              {vatBreakdown.map((row, idx) => (
                <div
                  key={row.label}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '12px 18px',
                    fontSize: 13,
                    borderBottom: idx < vatBreakdown.length - 1 ? '1px solid #334155' : 'none',
                  }}
                >
                  <span style={{ color: '#cbd5e1' }}>{row.label}</span>
                  <span style={{ color: '#f1f5f9', fontWeight: 600 }}>{formatCurrency(row.value)}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Transactions */}
          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>Sales Transactions</h2>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => handleExport('csv')}
                  disabled={exporting !== null || report.transactions.length === 0}
                  style={{ background: '#1e293b', border: '1px solid #22c55e', borderRadius: 6, color: '#4ade80', padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: report.transactions.length === 0 || exporting ? 'not-allowed' : 'pointer', opacity: report.transactions.length === 0 || exporting ? 0.5 : 1 }}
                >
                  {exporting === 'csv' ? 'Exporting...' : 'Export CSV'}
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('xlsx')}
                  disabled={exporting !== null || report.transactions.length === 0}
                  style={{ background: '#1e293b', border: '1px solid #16a34a', borderRadius: 6, color: '#86efac', padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: report.transactions.length === 0 || exporting ? 'not-allowed' : 'pointer', opacity: report.transactions.length === 0 || exporting ? 0.5 : 1 }}
                >
                  {exporting === 'xlsx' ? 'Exporting...' : 'Export Excel'}
                </button>
              </div>
            </div>

            {exportNotice && (
              <div style={{ background: '#14532d', color: '#86efac', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginBottom: 12 }}>
                {exportNotice}
              </div>
            )}

            {noTransactions ? (
              <div style={{ textAlign: 'center', padding: 48, background: '#1e293b', borderRadius: 12, border: '1px solid #334155' }}>
                <p style={{ color: '#94a3b8', fontSize: 16, margin: '0 0 8px 0', fontWeight: 600 }}>No sales transactions found</p>
                <p style={{ color: '#64748b', fontSize: 13, margin: 0 }}>
                  There are no sales transactions matching the selected reporting period and filters.
                </p>
                <p style={{ color: '#475569', fontSize: 13, margin: '8px 0 0 0' }}>Try adjusting your filters or selecting another date range.</p>
              </div>
            ) : (
              <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1000 }}>
                  <thead>
                    <tr style={{ background: '#0f172a' }}>
                      {['Invoice #', 'Date', 'Customer', 'Total Sales', 'Taxable Sales', 'VATable Sales', 'Zero-Rated', 'VAT-Exempt', 'Output VAT', 'Status'].map((h, i) => (
                        <th
                          key={h}
                          style={{
                            textAlign: i >= 3 ? 'right' : 'left',
                            padding: '10px 12px',
                            fontSize: 11,
                            fontWeight: 600,
                            color: '#64748b',
                            textTransform: 'uppercase',
                            letterSpacing: '0.5px',
                            borderBottom: '1px solid #334155',
                          }}
                        >
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.transactions.map((t) => (
                      <tr key={t.invoiceId} style={{ transition: 'background 0.15s' }}>
                        <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', fontWeight: 600, color: '#e2e8f0' }}>
                          {t.invoiceNumber}
                        </td>
                        <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', color: '#94a3b8' }}>
                          {formatDate(t.invoiceDate)}
                        </td>
                        <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', color: '#cbd5e1' }}>
                          {t.customerName}
                        </td>
                        <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: '#38bdf8', fontWeight: 700 }}>
                          {formatCurrency(t.totalSales)}
                        </td>
                        <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: '#e2e8f0' }}>
                          {formatCurrency(t.taxableSales)}
                        </td>
                        <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: '#e2e8f0' }}>
                          {formatCurrency(t.vatableSales)}
                        </td>
                        <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: t.zeroRatedSales > 0 ? '#fbbf24' : '#94a3b8' }}>
                          {formatCurrency(t.zeroRatedSales)}
                        </td>
                        <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: t.vatExemptSales > 0 ? '#fbbf24' : '#94a3b8' }}>
                          {formatCurrency(t.vatExemptSales)}
                        </td>
                        <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'right', color: t.outputVat > 0 ? '#c084fc' : '#94a3b8' }}>
                          {formatCurrency(t.outputVat)}
                        </td>
                        <td style={{ padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', textAlign: 'left' }}>
                          <span style={{ background: statusColors[t.status], color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>
                            {t.status}
                          </span>
                        </td>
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