import React, { useState, useEffect } from 'react';
import { useRBAC } from '../hooks/useRBAC';
import { api } from '../services/api';

interface AuditLog {
  eventId: string;
  entityId: string;
  timestamp: string;
  eventType: string;
  actorId: string;
  actorEmail: string;
  actorRole?: string;
  action: string;
  resource: string;
  success: boolean;
  beforeState?: Record<string, any>;
  afterState?: Record<string, any>;
  errorMessage?: string;
  metadata?: Record<string, any>;
}

export default function AuditLogPage() {
  const { canViewAuditLogs } = useRBAC();
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [nextToken, setNextToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

  // Filters state
  const [filters, setFilters] = useState({
    actorId: '',
    eventType: '',
    resource: '',
    entityId: '',
    startDate: '',
    endDate: '',
    limit: '15',
  });

  const formatLogTime = (ts?: string) => {
    if (!ts) return 'N/A';
    const d = new Date(ts);
    return isNaN(d.getTime()) ? 'Invalid Date' : d.toLocaleTimeString();
  };

  // Load audit logs
  const fetchAuditLogs = async (merge = false, useNextToken: string | null = null) => {
    setLoading(true);
    setError(null);
    try {
      const activeFilters: Record<string, string> = { ...filters };
      if (useNextToken) {
        activeFilters.nextToken = useNextToken;
      }

      const res = await api.listAuditLogs(activeFilters);
      if (res.success && res.data) {
        if (merge) {
          setAuditLogs((prev) => [...prev, ...res.data.items]);
        } else {
          setAuditLogs(res.data.items || []);
        }
        setNextToken(res.data.nextToken || null);
      } else {
        setError(res.error || 'Failed to fetch audit logs');
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred fetching logs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAuditLogs();
  }, [filters]);

  const handleFilterChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFilters((prev) => ({ ...prev, [name]: value }));
  };

  if (!canViewAuditLogs) {
    return (
      <div style={{ textAlign: 'center', padding: 60, color: '#94a3b8' }}>
        <h2 style={{ color: '#fff', marginBottom: 8 }}>Access Denied</h2>
        <p>Only Admin and Accountant users can access the Audit Logs.</p>
      </div>
    );
  }

  return (
    <div style={{ color: '#f1f5f9', maxWidth: 1200, margin: '0 auto' }}>
      <header style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>
          BIR Audit Trail Ledger
        </h1>
        <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>
          Search, filter, and inspect immutable system audit events across all microservices for BIR compliance.
        </p>
      </header>

      {/* Query Filters Bar */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 16, marginBottom: 24 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14 }}>
          <div>
            <label style={labelStyle}>Event Type</label>
            <select name="eventType" value={filters.eventType} onChange={handleFilterChange} style={inputStyle}>
              <option value="">All Event Types</option>
              <option value="INVOICE_ISSUED">INVOICE_ISSUED</option>
              <option value="INVOICE_VOIDED">INVOICE_VOIDED</option>
              <option value="PURCHASE_INVOICE_POSTED">PURCHASE_INVOICE_POSTED</option>
              <option value="PERIOD_LOCKED">PERIOD_LOCKED</option>
              <option value="PERIOD_UNLOCKED">PERIOD_UNLOCKED</option>
              <option value="USER_CREATED">USER_CREATED</option>
              <option value="CREDIT_MEMO_CREATED">CREDIT_MEMO_CREATED</option>
              <option value="DEBIT_MEMO_CREATED">DEBIT_MEMO_CREATED</option>
              <option value="TAX_RATE_CREATED">TAX_RATE_CREATED</option>
              <option value="PERMISSION_DENIED">PERMISSION_DENIED</option>
            </select>
          </div>

          <div>
            <label style={labelStyle}>Resource</label>
            <select name="resource" value={filters.resource} onChange={handleFilterChange} style={inputStyle}>
              <option value="">All Resources</option>
              <option value="sales-invoices">Sales Invoices</option>
              <option value="purchase-invoices">Purchase Invoices</option>
              <option value="periods">Accounting Periods</option>
              <option value="users">Users</option>
              <option value="profiles">Seller Profiles</option>
              <option value="tax-rates">Tax Rates</option>
              <option value="invoice-series">Invoice Series</option>
            </select>
          </div>

          <div>
            <label style={labelStyle}>Actor Email / ID</label>
            <input
              type="text"
              name="actorId"
              placeholder="Search by actor..."
              value={filters.actorId}
              onChange={handleFilterChange}
              style={inputStyle}
            />
          </div>

          <div>
            <label style={labelStyle}>Start Date</label>
            <input
              type="date"
              name="startDate"
              value={filters.startDate}
              onChange={handleFilterChange}
              style={inputStyle}
            />
          </div>

          <div>
            <label style={labelStyle}>End Date</label>
            <input
              type="date"
              name="endDate"
              value={filters.endDate}
              onChange={handleFilterChange}
              style={inputStyle}
            />
          </div>

          <div>
            <label style={labelStyle}>Page Limit</label>
            <select name="limit" value={filters.limit} onChange={handleFilterChange} style={inputStyle}>
              <option value="15">15 per page</option>
              <option value="25">25 per page</option>
              <option value="50">50 per page</option>
              <option value="100">100 per page</option>
            </select>
          </div>
        </div>
      </div>

      {/* Audit Logs Table Ledger */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflow: 'hidden' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0, color: '#f8fafc' }}>
              System Audit Events ({auditLogs.length} entries)
            </h2>
            <p style={{ color: '#94a3b8', fontSize: 12, margin: '2px 0 0 0' }}>
              Click any log entry to view full detail &amp; state comparisons.
            </p>
          </div>
          <button onClick={() => fetchAuditLogs()} style={buttonSecondary}>
            Refresh Ledger
          </button>
        </div>

        {loading && auditLogs.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8' }}>
            Loading audit events...
          </div>
        ) : error ? (
          <div style={{ padding: 20, background: '#451a1a', color: '#fca5a5', fontSize: 13 }}>
            {error}
          </div>
        ) : auditLogs.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8' }}>
            No audit events found for the selected query filters.
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, color: '#cbd5e1' }}>
            <thead>
              <tr style={{ background: '#0f172a', borderBottom: '1px solid #334155', textTransform: 'uppercase', fontSize: 11, color: '#94a3b8' }}>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Timestamp</th>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Event Type</th>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Actor / Role</th>
                <th style={{ padding: '12px 16px', textAlign: 'left' }}>Resource &amp; Entity ID</th>
                <th style={{ padding: '12px 16px', textAlign: 'center' }}>Result</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.map((log) => {
                const isSelected = selectedLog?.eventId === log.eventId;
                const isSuccess = log.success !== false;
                return (
                  <React.Fragment key={log.eventId}>
                    <tr
                      onClick={() => setSelectedLog(isSelected ? null : log)}
                      style={{
                        borderBottom: '1px solid #334155',
                        background: isSelected ? '#1e293b' : 'transparent',
                        cursor: 'pointer',
                        transition: 'background 0.15s ease',
                      }}
                    >
                      <td style={{ padding: '12px 16px', color: '#94a3b8', whiteSpace: 'nowrap' }}>
                        {formatLogTime(log.timestamp)}
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ background: '#0c4a6e', color: '#38bdf8', fontSize: 11, padding: '3px 8px', borderRadius: 4, fontWeight: 600 }}>
                          {log.eventType}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ color: '#f8fafc', fontWeight: 500 }}>{log.actorEmail || log.actorId}</div>
                        {log.actorRole && (
                          <span style={{ fontSize: 10, color: '#94a3b8', textTransform: 'uppercase' }}>
                            Role: {log.actorRole}
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ color: '#cbd5e1' }}>{log.resource}</div>
                        <code style={{ fontSize: 11, color: '#38bdf8', background: '#0f172a', padding: '2px 6px', borderRadius: 4 }}>
                          {log.entityId}
                        </code>
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                        <span
                          style={{
                            background: isSuccess ? '#065f46' : '#7f1d1d',
                            color: isSuccess ? '#34d399' : '#fca5a5',
                            fontSize: 11,
                            padding: '3px 8px',
                            borderRadius: 4,
                            fontWeight: 600,
                          }}
                        >
                          {isSuccess ? 'SUCCESS' : 'FAILURE'}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); setSelectedLog(isSelected ? null : log); }}
                          style={buttonSecondary}
                        >
                          {isSelected ? 'Close Details' : 'Inspect Log'}
                        </button>
                      </td>
                    </tr>

                    {/* Inline Log Details */}
                    {isSelected && (
                      <tr style={{ background: '#0f172a', borderBottom: '1px solid #334155' }}>
                        <td colSpan={6} style={{ padding: 16 }}>
                          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 12, fontSize: 12 }}>
                              <div><strong style={{ color: '#94a3b8' }}>Event ID:</strong> {log.eventId}</div>
                              <div><strong style={{ color: '#94a3b8' }}>Actor ID:</strong> {log.actorId}</div>
                              <div><strong style={{ color: '#94a3b8' }}>Exact Timestamp:</strong> {log.timestamp}</div>
                              <div><strong style={{ color: '#94a3b8' }}>Action:</strong> {log.action}</div>
                            </div>

                            {log.errorMessage && (
                              <div style={{ color: '#fca5a5', background: '#451a1a', padding: '8px 12px', borderRadius: 4, fontSize: 12, marginBottom: 12 }}>
                                <strong>Error Message:</strong> {log.errorMessage}
                              </div>
                            )}

                            <div style={{ display: 'grid', gridTemplateColumns: log.beforeState ? '1fr 1fr' : '1fr', gap: 12 }}>
                              {log.beforeState && (
                                <div>
                                  <div style={{ fontSize: 11, fontWeight: 600, color: '#fca5a5', textTransform: 'uppercase', marginBottom: 4 }}>
                                    Before State
                                  </div>
                                  <pre style={codeBlockStyle}>{JSON.stringify(log.beforeState, null, 2)}</pre>
                                </div>
                              )}
                              {log.afterState && (
                                <div>
                                  <div style={{ fontSize: 11, fontWeight: 600, color: '#34d399', textTransform: 'uppercase', marginBottom: 4 }}>
                                    After State
                                  </div>
                                  <pre style={codeBlockStyle}>{JSON.stringify(log.afterState, null, 2)}</pre>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}

        {nextToken && (
          <div style={{ padding: 16, borderTop: '1px solid #334155', textAlign: 'center' }}>
            <button
              onClick={() => fetchAuditLogs(true, nextToken)}
              disabled={loading}
              style={{ ...buttonPrimary, width: '100%', maxWidth: 300 }}
            >
              {loading ? 'Loading...' : 'Load More Historical Logs'}
            </button>
          </div>
        )}
      </div>

      {/* State Diff Inspector Modal */}
      {selectedLog && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(15, 23, 42, 0.8)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: 20,
          }}
          onClick={() => setSelectedLog(null)}
        >
          <div
            style={{
              background: '#1e293b',
              border: '1px solid #334155',
              borderRadius: 12,
              width: '100%',
              maxWidth: 800,
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: 24,
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20, borderBottom: '1px solid #334155', paddingBottom: 16 }}>
              <div>
                <span style={{ background: '#0c4a6e', color: '#38bdf8', fontSize: 11, padding: '3px 8px', borderRadius: 4, fontWeight: 600 }}>
                  {selectedLog.eventType}
                </span>
                <h2 style={{ fontSize: 18, fontWeight: 700, margin: '8px 0 0 0', color: '#f8fafc' }}>
                  {selectedLog.action}
                </h2>
              </div>
              <button
                onClick={() => setSelectedLog(null)}
                style={{ ...buttonSecondary, fontSize: 16, padding: '4px 10px' }}
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20, fontSize: 13, background: '#0f172a', padding: 16, borderRadius: 8, border: '1px solid #334155' }}>
              <div><strong style={{ color: '#94a3b8' }}>Event ID:</strong> <span style={{ color: '#f8fafc' }}>{selectedLog.eventId}</span></div>
              <div><strong style={{ color: '#94a3b8' }}>Resource:</strong> <span style={{ color: '#f8fafc' }}>{selectedLog.resource}</span></div>
              <div><strong style={{ color: '#94a3b8' }}>Target Entity ID:</strong> <code style={{ color: '#38bdf8' }}>{selectedLog.entityId}</code></div>
              <div><strong style={{ color: '#94a3b8' }}>Timestamp:</strong> <span style={{ color: '#f8fafc' }}>{selectedLog.timestamp}</span></div>
              <div><strong style={{ color: '#94a3b8' }}>Actor Email:</strong> <span style={{ color: '#f8fafc' }}>{selectedLog.actorEmail || 'N/A'}</span></div>
              <div><strong style={{ color: '#94a3b8' }}>Actor Role:</strong> <span style={{ color: '#f8fafc' }}>{selectedLog.actorRole || 'N/A'}</span></div>
            </div>

            {selectedLog.errorMessage && (
              <div style={{ color: '#fca5a5', background: '#451a1a', border: '1px solid #f87171', borderRadius: 8, padding: 12, fontSize: 13, marginBottom: 20 }}>
                <strong>Execution Failure:</strong> {selectedLog.errorMessage}
              </div>
            )}

            {/* State Comparison Section */}
            <div style={{ display: 'grid', gridTemplateColumns: selectedLog.beforeState ? '1fr 1fr' : '1fr', gap: 16 }}>
              {selectedLog.beforeState && (
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#fca5a5', textTransform: 'uppercase', marginBottom: 6 }}>
                    Before State
                  </div>
                  <pre style={{ ...codeBlockStyle, maxHeight: 300, padding: 12 }}>{JSON.stringify(selectedLog.beforeState, null, 2)}</pre>
                </div>
              )}
              {selectedLog.afterState && (
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#34d399', textTransform: 'uppercase', marginBottom: 6 }}>
                    After State
                  </div>
                  <pre style={{ ...codeBlockStyle, maxHeight: 300, padding: 12 }}>{JSON.stringify(selectedLog.afterState, null, 2)}</pre>
                </div>
              )}
            </div>

            <div style={{ marginTop: 24, textAlign: 'right', borderTop: '1px solid #334155', paddingTop: 16 }}>
              <button onClick={() => setSelectedLog(null)} style={buttonPrimary}>
                Close Inspector
              </button>
            </div>
          </div>
        </div>
      )}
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
  padding: '6px 12px',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const codeBlockStyle: React.CSSProperties = {
  margin: 0,
  background: '#0f172a',
  padding: 8,
  borderRadius: 4,
  maxHeight: 150,
  overflowY: 'auto',
  fontFamily: 'monospace',
  color: '#cbd5e1',
};
