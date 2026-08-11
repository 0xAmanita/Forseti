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

          {/* Logs List */}
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16, minHeight: 300 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>
                Audit trail ({auditLogs.length} loaded)
              </h2>
              <button onClick={() => fetchAuditLogs()} style={{ background: '#334155', border: 'none', color: '#fff', padding: '4px 8px', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}>
                Refresh
              </button>
            </div>

            {loading && auditLogs.length === 0 ? (
              <p style={{ color: '#94a3b8' }}>Loading logs...</p>
            ) : error ? (
              <div style={{ color: '#ef4444', fontSize: 13, background: '#450a0a', padding: 8, borderRadius: 4 }}>
                {error}
              </div>
            ) : auditLogs.length === 0 ? (
              <p style={{ color: '#64748b', fontSize: 13 }}>No audit logs match current filters.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 400, overflowY: 'auto', paddingRight: 4 }}>
                {auditLogs.map((log) => (
                  <div
                    key={log.eventId}
                    onClick={() => setSelectedLog(selectedLog?.eventId === log.eventId ? null : log)}
                    style={{
                      padding: 10,
                      background: selectedLog?.eventId === log.eventId ? '#334155' : '#0f172a',
                      borderRadius: 4,
                      cursor: 'pointer',
                      border: '1px solid #1e293b',
                      transition: 'background 0.2s',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 4 }}>
                      <span style={{ color: '#38bdf8', fontWeight: 600 }}>{log.eventType}</span>
                      <span style={{ color: '#64748b' }}>{formatLogTime(log.timestamp)}</span>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 2 }}>{log.action}</div>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>
                      Actor: {log.actorEmail} ({log.actorRole})
                    </div>

                    {/* Detailed expanded state comparisons */}
                    {selectedLog?.eventId === log.eventId && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                          marginTop: 10,
                          padding: 10,
                          background: '#1e293b',
                          borderRadius: 4,
                          fontSize: 11,
                          overflowX: 'auto',
                          borderTop: '1px solid #475569',
                        }}
                      >
                        <div style={{ marginBottom: 6 }}><strong>Event ID:</strong> {log.eventId}</div>
                        <div style={{ marginBottom: 6 }}><strong>Entity ID:</strong> {log.entityId}</div>
                        <div style={{ marginBottom: 6 }}><strong>Actor ID (Cognito UUID):</strong> <code style={{ background: '#0f172a', padding: '2px 4px', borderRadius: 4, fontFamily: 'monospace', color: '#38bdf8' }}>{log.actorId}</code></div>
                        <div style={{ marginBottom: 6 }}><strong>Timestamp:</strong> {log.timestamp}</div>
                        {log.errorMessage && (
                          <div style={{ color: '#ef4444', marginBottom: 6 }}><strong>Error:</strong> {log.errorMessage}</div>
                        )}

                        {/* Side-by-side or vertical state comparison */}
                        <div style={{ display: 'grid', gridTemplateColumns: log.beforeState ? '1fr 1fr' : '1fr', gap: 8, marginTop: 8 }}>
                          {log.beforeState && (
                            <div>
                              <div style={{ color: '#fca5a5', fontWeight: 600, marginBottom: 4 }}>Before State</div>
                              <pre style={codeBlockStyle}>{JSON.stringify(log.beforeState, null, 2)}</pre>
                            </div>
                          )}
                          {log.afterState && (
                            <div>
                              <div style={{ color: '#a7f3d0', fontWeight: 600, marginBottom: 4 }}>After State</div>
                              <pre style={codeBlockStyle}>{JSON.stringify(log.afterState, null, 2)}</pre>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {nextToken && (
              <button
                onClick={() => fetchAuditLogs(true, nextToken)}
                disabled={loading}
                style={{ ...btnStyle, background: '#334155', color: '#fff', marginTop: 12, width: '100%' }}
              >
                {loading ? 'Loading...' : 'Load More Historical Logs'}
              </button>
            )}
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

const btnStyle: React.CSSProperties = {
  background: '#2563eb',
  border: 'none',
  borderRadius: 6,
  color: '#fff',
  padding: '8px 16px',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  transition: 'opacity 0.2s',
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
