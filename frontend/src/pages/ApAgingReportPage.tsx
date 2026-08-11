import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import type { ApAgingReport } from '../types';
import {
  formatCurrency,
  exportApAgingReportCsv,
  exportApAgingReportXlsx,
} from '../utils/reportExport';

function todayInManila(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
}

export default function ApAgingReportPage() {
  const [asOfDate, setAsOfDate] = useState<string>(todayInManila);
  const [supplierId, setSupplierId] = useState<string>('');
  const [suppliers, setSuppliers] = useState<Array<{ supplierId: string; name: string }>>([]);
  const [report, setReport] = useState<ApAgingReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');

  useEffect(() => {
    api.listSuppliers({ isActive: true, limit: 100 }).then((res) => {
      if (res.success && Array.isArray(res.data)) {
        setSuppliers(res.data);
      }
    }).catch(() => {});
  }, []);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getApAgingReport({
        asOfDate: asOfDate || undefined,
        supplierId: supplierId || undefined,
      });
      if (res.success && res.data) {
        setReport(res.data);
      } else {
        setError(res.error || 'Failed to retrieve AP Aging report');
      }
    } catch (err: any) {
      setError(err?.message || 'Network error fetching AP Aging report');
    } finally {
      setLoading(false);
    }
  }, [asOfDate, supplierId]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const filteredGroups = (report?.bySupplier || []).filter((sup) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      sup.supplierName.toLowerCase().includes(term) ||
      (sup.supplierTin && sup.supplierTin.includes(term))
    );
  });

  const totals = report?.summaryTotals;

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: '24px 16px' }}>
      {/* Header & Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc', margin: 0 }}>
            Accounts Payable (AP) Aging Report
          </h1>
          <p style={{ fontSize: 13, color: '#94a3b8', margin: '4px 0 0 0' }}>
            Statutory breakdown of unpaid vendor invoices and supplier payables
          </p>
        </div>

        {/* Filters & Export Actions */}
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#1e293b', padding: '6px 12px', borderRadius: 6, border: '1px solid #334155' }}>
            <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600 }}>Supplier:</span>
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              style={selectStyle}
            >
              <option value="">All Suppliers</option>
              {suppliers.map((s) => (
                <option key={s.supplierId} value={s.supplierId}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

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

          {report && report.bySupplier.length > 0 && (
            <>
              <button onClick={() => exportApAgingReportCsv(report)} style={btnExportStyle}>
                Export CSV
              </button>
              <button onClick={() => exportApAgingReportXlsx(report)} style={btnExportStyle}>
                Export Excel
              </button>
            </>
          )}
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, marginBottom: 24 }}>
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 18, height: 85, animation: 'pulse 1.5s infinite' }} />
          ))}
        </div>
      )}

      {/* Error State Banner */}
      {!loading && error && (
        <div style={{ background: '#451a1a', border: '1px solid #ef4444', borderRadius: 10, padding: 20, marginBottom: 24, color: '#fca5a5' }}>
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Error Loading AP Aging Report</div>
          <div style={{ fontSize: 13, marginBottom: 12 }}>{error}</div>
          <button onClick={fetchReport} style={{ background: '#ef4444', color: '#fff', border: 'none', borderRadius: 4, padding: '6px 14px', fontSize: 12, cursor: 'pointer' }}>
            Try Again
          </button>
        </div>
      )}

      {!loading && !error && totals && (
        <>
          {/* KPI Summary Cards Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14, marginBottom: 24 }}>
            <div style={{ background: '#3b0764', border: '1px solid #c084fc', borderRadius: 10, padding: 16 }}>
              <div style={{ fontSize: 11, color: '#e9d5ff', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 4 }}>
                Total AP Balance
              </div>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#f0abfc' }}>
                {formatCurrency(totals.grandTotalOutstanding)}
              </div>
              <div style={{ fontSize: 11, color: '#d8b4fe', marginTop: 4 }}>
                {totals.totalUnpaidInvoices} Unpaid Purchase Invoices
              </div>
            </div>

            <div style={{ background: '#1e293b', border: '1px solid #047857', borderRadius: 10, padding: 16 }}>
              <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 4 }}>
                Current (0-30 Days)
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#6ee7b7' }}>
                {formatCurrency(totals.totalCurrent)}
              </div>
            </div>

            <div style={{ background: '#1e293b', border: '1px solid #1d4ed8', borderRadius: 10, padding: 16 }}>
              <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 4 }}>
                1 - 30 Days Past Due
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#93c5fd' }}>
                {formatCurrency(totals.totalDays1To30)}
              </div>
            </div>

            <div style={{ background: '#1e293b', border: '1px solid #a16207', borderRadius: 10, padding: 16 }}>
              <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 4 }}>
                31 - 60 Days Past Due
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#fde047' }}>
                {formatCurrency(totals.totalDays31To60)}
              </div>
            </div>

            <div style={{ background: '#1e293b', border: '1px solid #c2410c', borderRadius: 10, padding: 16 }}>
              <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 4 }}>
                61 - 90 Days Past Due
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#fdba74' }}>
                {formatCurrency(totals.totalDays61To90)}
              </div>
            </div>

            <div style={{ background: '#1e293b', border: '1px solid #dc2626', borderRadius: 10, padding: 16 }}>
              <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 4 }}>
                Over 90 Days Past Due
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#fca5a5' }}>
                {formatCurrency(totals.totalDays90Plus)}
              </div>
            </div>
          </div>

          {/* Search Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
            <input
              type="text"
              placeholder="Search supplier name, TIN..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{ ...inputStyle, width: 280 }}
            />
            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              Showing {filteredGroups.length} of {(report?.bySupplier || []).length} suppliers
            </div>
          </div>

          {/* Supplier AP Breakdown Table */}
          {filteredGroups.length === 0 ? (
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 32, textAlign: 'center', color: '#94a3b8' }}>
              No accounts payable records found matching current criteria.
            </div>
          ) : (
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#0f172a', borderBottom: '1px solid #334155', color: '#94a3b8', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                    <th style={thStyle}>Supplier Name</th>
                    <th style={thStyle}>Supplier TIN</th>
                    <th style={{ ...thStyle, textAlign: 'center' }}>Unpaid Invoices</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>Current (0-30d)</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>1 - 30d Past Due</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>31 - 60d Past Due</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>61 - 90d Past Due</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>90+ Days Past Due</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>Total Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredGroups.map((sup) => (
                    <tr key={sup.supplierId} style={{ borderBottom: '1px solid #334155', color: '#f1f5f9' }}>
                      <td style={{ ...tdStyle, fontWeight: 600, color: '#c084fc' }}>{sup.supplierName}</td>
                      <td style={{ ...tdStyle, color: '#94a3b8' }}>{sup.supplierTin || '-'}</td>
                      <td style={{ ...tdStyle, textAlign: 'center' }}>{sup.invoiceCount}</td>
                      <td style={{ ...tdStyle, textAlign: 'right', color: sup.current > 0 ? '#6ee7b7' : '#64748b' }}>
                        {formatCurrency(sup.current)}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', color: sup.days1To30 > 0 ? '#93c5fd' : '#64748b' }}>
                        {formatCurrency(sup.days1To30)}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', color: sup.days31To60 > 0 ? '#fde047' : '#64748b' }}>
                        {formatCurrency(sup.days31To60)}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', color: sup.days61To90 > 0 ? '#fdba74' : '#64748b' }}>
                        {formatCurrency(sup.days61To90)}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', color: sup.days90Plus > 0 ? '#fca5a5' : '#64748b' }}>
                        {formatCurrency(sup.days90Plus)}
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700, color: '#f8fafc' }}>
                        {formatCurrency(sup.totalOutstanding)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const selectStyle: React.CSSProperties = {
  background: '#0f172a',
  border: '1px solid #334155',
  borderRadius: 4,
  padding: '6px 10px',
  color: '#f1f5f9',
  fontSize: 12,
};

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
  background: '#c084fc',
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
