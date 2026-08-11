import React, { useState, useEffect } from 'react';
import { useRBAC } from '../hooks/useRBAC';
import { api } from '../services/api';
import { validateTIN } from '../utils/validation/tin';

interface Invoice {
  id: string;
  invoiceNumber: string;
  taxpayerName: string;
  tin: string;
  amount: number;
  taxAmount: number;
  status: 'DRAFT' | 'ISSUED' | 'VOIDED' | 'LOCKED';
  createdAt: string;
}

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

const toPlaygroundInvoice = (inv: {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  customerTin: string;
  subtotal: number;
  vatAmount: number;
  status: 'DRAFT' | 'ISSUED';
  createdAt?: string;
}): Invoice => ({
  id: inv.invoiceId,
  invoiceNumber: inv.invoiceNumber,
  taxpayerName: inv.customerName,
  tin: inv.customerTin,
  amount: inv.subtotal,
  taxAmount: inv.vatAmount,
  status: inv.status,
  createdAt: inv.createdAt || '',
});

export default function AuditLogPage() {
  const { canViewAuditLogs } = useRBAC();
  const [invoicesList, setInvoicesList] = useState<Invoice[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [nextToken, setNextToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

  // Form states
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [taxpayerName, setTaxpayerName] = useState('');
  const [tin, setTin] = useState('');
  const [amount, setAmount] = useState('');
  const [creating, setCreating] = useState(false);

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

  const fetchInvoices = async () => {
    try {
      const res = await api.listInvoicesV2();
      if (res.success && res.data?.invoices) {
        setInvoicesList(res.data.invoices.map(toPlaygroundInvoice));
      }
    } catch (err) {
      console.error('Failed to fetch invoices', err);
    }
  };

  useEffect(() => {
    fetchAuditLogs();
    fetchInvoices();
  }, [filters]);

  const handleFilterChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFilters((prev) => ({ ...prev, [name]: value }));
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceNumber || !taxpayerName || !tin || !amount) {
      alert('Please fill out all fields');
      return;
    }

    const tinResult = validateTIN(tin);
    if (!tinResult.valid) {
      alert(tinResult.message);
      return;
    }

    setCreating(true);
    try {
const today = new Date().toISOString().slice(0, 10);
      const due = new Date();
      due.setDate(due.getDate() + 30);
      const res = await api.createInvoiceV2({
        customerName: taxpayerName,
        customerAddress: taxpayerName,
        customerTin: tinResult.normalized || tin,
        lineItems: [{ description: invoiceNumber || 'Invoice', quantity: 1, unitPrice: parseFloat(amount) }],
        vatRate: 0.12,
        invoiceDate: today,
        dueDate: due.toISOString().slice(0, 10),
      });

      if (res.success && res.data) {
        const inv = toPlaygroundInvoice(res.data);
        setInvoicesList((prev) => [inv, ...prev]);
        setInvoiceNumber('');
        setTaxpayerName('');
        setTin('');
        setAmount('');
        // Refresh logs immediately
        fetchAuditLogs();
      } else {
        alert(res.error || 'Failed to create invoice');
      }
    } catch (err: any) {
      alert(err.message || 'Failed to create invoice');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateAmount = async (id: string) => {
    const newAmount = prompt('Enter new invoice amount:');
    if (!newAmount || isNaN(parseFloat(newAmount))) return;

    try {
      const res = await api.updateInvoice(id, { amount: parseFloat(newAmount) });
      if (res.success && res.data) {
        setInvoicesList((prev) => prev.map((inv) => (inv.id === id ? res.data : inv)));
        fetchAuditLogs();
      } else {
        alert(res.error || 'Failed to update invoice');
      }
    } catch (err: any) {
      alert(err.message || 'Error updating invoice');
    }
  };

  const handleVoidInvoice = async (id: string) => {
    if (!confirm('Are you sure you want to VOID this invoice?')) return;
    try {
      const res = await api.voidInvoice(id);
      if (res.success && res.data) {
        setInvoicesList((prev) => prev.map((inv) => (inv.id === id ? res.data : inv)));
        fetchAuditLogs();
      } else {
        alert(res.error || 'Failed to void invoice');
      }
    } catch (err: any) {
      alert(err.message || 'Error voiding invoice');
    }
  };

  const handleLockInvoice = async (id: string) => {
    if (!confirm('Are you sure you want to LOCK this invoice? updates/voiding will be disabled.')) return;
    try {
      const res = await api.lockInvoice(id);
      if (res.success && res.data) {
        setInvoicesList((prev) => prev.map((inv) => (inv.id === id ? res.data : inv)));
        fetchAuditLogs();
      } else {
        alert(res.error || 'Failed to lock invoice');
      }
    } catch (err: any) {
      alert(err.message || 'Error locking invoice');
    }
  };

  const handleAdjustInvoice = async (id: string) => {
    const adj = prompt('Enter adjustment amount (e.g., -100 to decrease, 150 to increase):');
    if (!adj || isNaN(parseFloat(adj))) return;

    try {
      const res = await api.adjustInvoice(id, parseFloat(adj));
      if (res.success && res.data) {
        setInvoicesList((prev) => prev.map((inv) => (inv.id === id ? res.data : inv)));
        fetchAuditLogs();
      } else {
        alert(res.error || 'Failed to adjust invoice');
      }
    } catch (err: any) {
      alert(err.message || 'Error adjusting invoice');
    }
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
    <div style={{ color: '#f1f5f9' }}>
      <header style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 8px 0', color: '#f8fafc' }}>
          Audit Trail Developer Playground
        </h1>
        <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>
          Trigger transaction mutations on the left and watch the immutable audit logs generate live on the right.
        </p>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, alignItems: 'start' }}>
        {/* Left Side: Invoice Playground */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {/* Create Invoice Form */}
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: '0 0 16px 0', color: '#38bdf8' }}>
              Trigger Event: Create Invoice
            </h2>
            <form onSubmit={handleCreateInvoice} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <input
                  type="text"
                  placeholder="Invoice Number"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  style={inputStyle}
                />
                <input
                  type="number"
                  placeholder="Amount"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  style={inputStyle}
                />
              </div>
              <input
                type="text"
                placeholder="Taxpayer / Customer Name"
                value={taxpayerName}
                onChange={(e) => setTaxpayerName(e.target.value)}
                style={inputStyle}
              />
              <input
                type="text"
                placeholder="TIN (Taxpayer ID)"
                value={tin}
                onChange={(e) => setTin(e.target.value)}
                style={inputStyle}
              />
              <button
                type="submit"
                disabled={creating}
                style={{
                  ...btnStyle,
                  background: '#0284c7',
                  color: '#fff',
                  cursor: creating ? 'not-allowed' : 'pointer',
                }}
              >
                {creating ? 'Creating...' : 'Create & Emit INVOICE_CREATED Event'}
              </button>
            </form>
          </div>

          {/* Active Invoices List */}
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: '0 0 12px 0' }}>
              Mock Invoices
            </h2>
            {invoicesList.length === 0 ? (
              <p style={{ color: '#64748b', margin: 0, fontSize: 13 }}>
                No invoices created yet. Fill out the form above to add an invoice.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {invoicesList.map((inv) => (
                  <div
                    key={inv.id}
                    style={{
                      padding: 12,
                      background: '#0f172a',
                      borderRadius: 6,
                      borderLeft: `4px solid ${
                        inv.status === 'VOIDED' ? '#ef4444' : inv.status === 'LOCKED' ? '#eab308' : '#10b981'
                      }`,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                      <span style={{ fontWeight: 600, fontSize: 14 }}>{inv.invoiceNumber}</span>
                      <span
                        style={{
                          fontSize: 11,
                          padding: '2px 6px',
                          borderRadius: 4,
                          background: inv.status === 'VOIDED' ? '#991b1b' : inv.status === 'LOCKED' ? '#854d0e' : '#065f46',
                          color: '#fff',
                        }}
                      >
                        {inv.status}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: '#94a3b8', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                      <div>Customer: {inv.taxpayerName || 'N/A'}</div>
                      <div>TIN: {inv.tin || 'N/A'}</div>
                      <div>Subtotal: ₱{inv.amount?.toLocaleString() ?? '0'}</div>
                      <div>Output VAT: ₱{inv.taxAmount?.toLocaleString() ?? '0'}</div>
                      <div style={{ gridColumn: 'span 2', marginTop: 4, fontSize: 11 }}>
                        ID: <code style={{ color: '#38bdf8', background: '#1e293b', padding: '2px 4px', borderRadius: 3 }}>{inv.id}</code>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                      <button
                        onClick={() => handleUpdateAmount(inv.id)}
                        disabled={inv.status === 'VOIDED' || inv.status === 'LOCKED'}
                        style={actionBtnStyle}
                      >
                        Edit Amount
                      </button>
                      <button
                        onClick={() => handleAdjustInvoice(inv.id)}
                        disabled={inv.status === 'VOIDED' || inv.status === 'LOCKED'}
                        style={actionBtnStyle}
                      >
                        Adjust
                      </button>
                      <button
                        onClick={() => handleVoidInvoice(inv.id)}
                        disabled={inv.status === 'VOIDED' || inv.status === 'LOCKED'}
                        style={{ ...actionBtnStyle, color: '#fca5a5' }}
                      >
                        Void
                      </button>
                      <button
                        onClick={() => handleLockInvoice(inv.id)}
                        disabled={inv.status === 'LOCKED'}
                        style={{ ...actionBtnStyle, color: '#fde047' }}
                      >
                        Lock
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Audit Logs Viewer */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Query Filters */}
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: '0 0 12px 0', color: '#10b981' }}>
              Query Audit Logs
            </h2>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
              <div>
                <label style={labelStyle}>Event Type</label>
                <select name="eventType" value={filters.eventType} onChange={handleFilterChange} style={inputStyle}>
                  <option value="">All Events</option>
                  <option value="INVOICE_CREATED">INVOICE_CREATED</option>
                  <option value="INVOICE_UPDATED">INVOICE_UPDATED</option>
                  <option value="INVOICE_VOIDED">INVOICE_VOIDED</option>
                  <option value="INVOICE_LOCKED">INVOICE_LOCKED</option>
                  <option value="INVOICE_ADJUSTED">INVOICE_ADJUSTED</option>
                  <option value="USER_SIGN_IN">USER_SIGN_IN</option>
                  <option value="PERMISSION_DENIED">PERMISSION_DENIED</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>Resource</label>
                <select name="resource" value={filters.resource} onChange={handleFilterChange} style={inputStyle}>
                  <option value="">All Resources</option>
                  <option value="Invoice">Invoice</option>
                  <option value="User">User</option>
                  <option value="Authentication">Authentication</option>
                </select>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={labelStyle}>Entity / Invoice ID</label>
                <input
                  type="text"
                  name="entityId"
                  placeholder="entityId"
                  value={filters.entityId}
                  onChange={handleFilterChange}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Actor ID</label>
                <input
                  type="text"
                  name="actorId"
                  placeholder="actorId"
                  value={filters.actorId}
                  onChange={handleFilterChange}
                  style={inputStyle}
                />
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
  border: 'none',
  borderRadius: 4,
  padding: '10px 16px',
  fontSize: 13,
  fontWeight: 600,
  transition: 'opacity 0.2s',
};

const actionBtnStyle: React.CSSProperties = {
  background: '#1e293b',
  border: '1px solid #475569',
  borderRadius: 4,
  color: '#94a3b8',
  padding: '4px 8px',
  fontSize: 11,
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
