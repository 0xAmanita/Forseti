import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import type { ArAgingReport, ArAgingBucketKey } from '../types';
import {
  formatCurrency,
  formatDate,
  exportArAgingReportCsv,
  exportArAgingReportXlsx,
} from '../utils/reportExport';

function todayInManila(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
}

const BUCKET_COLORS: Record<ArAgingBucketKey, { bg: string; color: string; border: string }> = {
  current: { bg: '#064e3b', color: '#6ee7b7', border: '#047857' },
  days1To30: { bg: '#1e3a8a', color: '#93c5fd', border: '#1d4ed8' },
  days31To60: { bg: '#713f12', color: '#fde047', border: '#a16207' },
  days61To90: { bg: '#7c2d12', color: '#fdba74', border: '#c2410c' },
  over90: { bg: '#451a1a', color: '#fca5a5', border: '#dc2626' },
};

export default function ArAgingReportPage() {
  const [asOfDate, setAsOfDate] = useState<string>(todayInManila);
  const [report, setReport] = useState<ArAgingReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedBucket, setSelectedBucket] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getArAgingReport({ asOf: asOfDate || undefined });
      if (res.success && res.data) {
        setReport(res.data);
      } else {
        setError(res.error || 'Failed to retrieve AR Aging report');
      }
    } catch (err: any) {
      setError(err?.message || 'Network error fetching AR Aging report');
    } finally {
      setLoading(false);
    }
  }, [asOfDate]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const filteredInvoices = (report?.invoices || []).filter((inv) => {
    const matchesBucket = selectedBucket === 'ALL' || inv.bucket === selectedBucket;
    const matchesSearch =
      searchTerm.trim() === '' ||
      inv.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inv.invoiceNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inv.customerTin.includes(searchTerm);
    return matchesBucket && matchesSearch;
  });

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: '24px 16px' }}>
      {/* Header & Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc', margin: 0 }}>
            Accounts Receivable (AR) Aging Report
          </h1>
          <p style={{ fontSize: 13, color: '#94a3b8', margin: '4px 0 0 0' }}>
            Statutory breakdown of unpaid customer invoices by age buckets
          </p>
        </div>

        {/* Date Filter & Export Triggers */}
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#1e293b', padding: '6px 12px', borderRadius: 6, border: '1px solid #334155' }}>
            <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600 }}>As-of Date:</span>
            <input
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              style={inputStyle}
            />
          </div>

          <button onClick={fetchReport} disabled={loading} style={btnSecondaryStyle}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>

          {report && report.invoices.length > 0 && (
            <>
              <button onClick={() => exportArAgingReportCsv(report)} style={btnExportStyle}>
                Export CSV
              </button>
              <button onClick={() => exportArAgingReportXlsx(report)} style={btnExportStyle}>
                Export Excel
              </button>
            </>
          )}
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 18, height: 85, animation: 'pulse 1.5s infinite' }} />
          ))}
        </div>
      )}

      {/* Error Banner */}
      {!loading && error && (
        <div style={{ background: '#451a1a', border: '1px solid #ef4444', borderRadius: 10, padding: 20, marginBottom: 24, color: '#fca5a5' }}>
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Error Loading AR Aging Report</div>
          <div style={{ fontSize: 13, marginBottom: 12 }}>{error}</div>
          <button onClick={fetchReport} style={{ background: '#ef4444', color: '#fff', border: 'none', borderRadius: 4, padding: '6px 14px', fontSize: 12, cursor: 'pointer' }}>
            Try Again
          </button>
        </div>
      )}

      {!loading && !error && report && (
        <>
          {/* Top KPI Cards Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14, marginBottom: 24 }}>
            <div style={{ background: '#0c2433', border: '1px solid #0ea5e9', borderRadius: 10, padding: 16 }}>
              <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 4 }}>
                Total AR Balance
              </div>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#38bdf8' }}>
                {formatCurrency(report.totalOutstanding)}
              </div>
              <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                {report.totalInvoiceCount} Unpaid Invoices
              </div>
            </div>

            {(report.buckets || []).map((b) => {
              const colorInfo = BUCKET_COLORS[b.key] || { bg: '#1e293b', color: '#f8fafc', border: '#334155' };
              const isSelected = selectedBucket === b.key;
              return (
                <div
                  key={b.key}
                  onClick={() => setSelectedBucket(isSelected ? 'ALL' : b.key)}
                  style={{
                    background: isSelected ? colorInfo.bg : '#1e293b',
                    border: `1px solid ${isSelected ? colorInfo.border : '#334155'}`,
                    borderRadius: 10,
                    padding: 16,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 4 }}>
                    {b.label}
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: colorInfo.color }}>
                    {formatCurrency(b.totalOutstanding)}
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                    {b.count} {b.count === 1 ? 'invoice' : 'invoices'}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Search & Filter Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="text"
                placeholder="Search customer, invoice #, TIN..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{ ...inputStyle, width: 260 }}
              />
              {selectedBucket !== 'ALL' && (
                <button
                  onClick={() => setSelectedBucket('ALL')}
                  style={{ background: '#334155', color: '#cbd5e1', border: 'none', borderRadius: 4, padding: '6px 12px', fontSize: 12, cursor: 'pointer' }}
                >
                  Clear Bucket Filter
                </button>
              )}
            </div>

            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              Showing {filteredInvoices.length} of {report.invoices.length} invoices
            </div>
          </div>

          {/* Invoice Breakdown Table */}
          {filteredInvoices.length === 0 ? (
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 32, textAlign: 'center', color: '#94a3b8' }}>
              No accounts receivable invoices found matching current criteria.
            </div>
          ) : (
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#0f172a', borderBottom: '1px solid #334155', color: '#94a3b8', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    <th style={thStyle}>Invoice Number</th>
                    <th style={thStyle}>Customer Name</th>
                    <th style={thStyle}>Customer TIN</th>
                    <th style={thStyle}>Invoice Date</th>
                    <th style={thStyle}>Due Date</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>Grand Total</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>Outstanding</th>
                    <th style={{ ...thStyle, textAlign: 'center' }}>Past Due</th>
                    <th style={{ ...thStyle, textAlign: 'center' }}>Aging Category</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvoices.map((inv) => {
                    const c = BUCKET_COLORS[inv.bucket] || { bg: '#1e293b', color: '#f8fafc', border: '#334155' };
                    return (
                      <tr key={inv.invoiceId} style={{ borderBottom: '1px solid #334155', color: '#f1f5f9' }}>
                        <td style={{ ...tdStyle, fontWeight: 600, color: '#38bdf8' }}>{inv.invoiceNumber}</td>
                        <td style={tdStyle}>{inv.customerName}</td>
                        <td style={{ ...tdStyle, color: '#94a3b8' }}>{inv.customerTin || '-'}</td>
                        <td style={tdStyle}>{formatDate(inv.invoiceDate)}</td>
                        <td style={tdStyle}>{formatDate(inv.dueDate)}</td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>{formatCurrency(inv.grandTotal)}</td>
                        <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700, color: '#f8fafc' }}>
                          {formatCurrency(inv.outstandingBalance)}
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'center', color: inv.daysPastDue > 0 ? '#fca5a5' : '#6ee7b7' }}>
                          {inv.daysPastDue > 0 ? `${inv.daysPastDue} days` : 'Current'}
                        </td>
                        <td style={{ ...tdStyle, textAlign: 'center' }}>
                          <span
                            style={{
                              background: c.bg,
                              color: c.color,
                              border: `1px solid ${c.border}`,
                              borderRadius: 12,
                              padding: '2px 10px',
                              fontSize: 11,
                              fontWeight: 600,
                              textTransform: 'capitalize',
                            }}
                          >
                            {inv.bucket}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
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

const btnSecondaryStyle: React.CSSProperties = {
  background: '#334155',
  color: '#f8fafc',
  border: 'none',
  borderRadius: 6,
  padding: '8px 14px',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const btnExportStyle: React.CSSProperties = {
  background: '#0ea5e9',
  color: '#ffffff',
  border: 'none',
  borderRadius: 6,
  padding: '8px 14px',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const thStyle: React.CSSProperties = {
  padding: '12px 14px',
  fontWeight: 600,
};

const tdStyle: React.CSSProperties = {
  padding: '12px 14px',
};
