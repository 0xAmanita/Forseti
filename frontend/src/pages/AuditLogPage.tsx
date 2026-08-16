import React, { useState, useEffect } from 'react';
import { useRBAC } from '../hooks/useRBAC';
import { api } from '../services/api';
import Button from '../components/Button';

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

  // Pull the first present value across afterState / beforeState / metadata.
  const pickValue = (log: AuditLog, keys: string[]): unknown => {
    for (const key of keys) {
      for (const src of [log.afterState, log.beforeState, log.metadata]) {
        if (src && src[key] !== undefined && src[key] !== null) return src[key];
      }
    }
    return undefined;
  };

  const asStr = (v: unknown): string => (v === undefined || v === null ? '' : String(v));
  const asMoney = (v: unknown): string => {
    const n = Number(v);
    return v === undefined || v === null || Number.isNaN(n) ? '' : '₱' + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

  // Build a plain-English, human-readable sentence for a given audit event.
  const describe = (log: AuditLog): string => {
    const actor = log.actorEmail || log.actorId || 'System';
    const who = log.actorEmail ? `${cap(log.actorRole || 'User')} (${log.actorEmail})` : actor;
    const invNo = asStr(pickValue(log, ['invoiceNumber', 'number']));
    const cust = asStr(pickValue(log, ['customerName', 'customer', 'supplierName', 'supplier']));
    const tgtEmail = asStr(pickValue(log, ['targetEmail', 'email']));
    const money = asMoney(pickValue(log, ['amount', 'grandTotal', 'outputVat']));
    const reason = asStr(pickValue(log, ['voidReason', 'reason']));
    const period = asStr(pickValue(log, ['periodKey', 'year', 'month']));
    const identityType = asStr(pickValue(log, ['identityType', 'type']));

    const invRef = invNo ? ` #${invNo}` : '';
    const toPart = cust ? ` for ${cust}` : '';

    switch (log.eventType) {
      case 'USER_SIGN_IN': return `${who} signed in`;
      case 'USER_SIGN_OUT': return `${who} signed out`;
      case 'USER_CREATED': return `${who} created user account${tgtEmail ? ` for ${tgtEmail}` : ''}`;
      case 'USER_UPDATED': return `${who} updated user account${tgtEmail ? ` for ${tgtEmail}` : ''}`;
      case 'USER_DEACTIVATED': return `${who} DEACTIVATED user account${tgtEmail ? ` for ${tgtEmail}` : ''}`;
      case 'USER_REACTIVATED': return `${who} REACTIVATED user account${tgtEmail ? ` for ${tgtEmail}` : ''}`;
      case 'USER_PASSWORD_RESET': return `${who} reset the password for${tgtEmail ? ` ${tgtEmail}` : ' a user account'}`;
      case 'USER_MFA_ENABLED': return `${who} enabled MFA`;
      case 'USER_MFA_DISABLED': return `${who} disabled MFA`;
      case 'ROLE_CHANGED': return `${who} changed a user's role`;
      case 'PERMISSION_DENIED': return `${who} was DENIED access to ${log.resource} (attempted: ${log.action})`;
      case 'API_CALL': return `${who} performed API call ${log.action} on ${log.resource}`;
      case 'INVOICE_CREATED': return `${who} created sale invoice${invRef}${toPart}`;
      case 'INVOICE_UPDATED': return `${who} updated sale invoice${invRef}`;
      case 'INVOICE_ISSUED': return `${who} ISSUED sale invoice${invRef}${toPart}`;
      case 'INVOICE_VOIDED': return `${who} VOIDED sale invoice${invRef}${reason ? ` — reason: ${reason}` : ''}`;
      case 'INVOICE_LOCKED': return `${who} locked a sale invoice${invRef}`;
      case 'INVOICE_ADJUSTED': return `${who} adjusted sale invoice${invRef}`;
      case 'INVOICE_CLASSIFIED': return `${who} classified sale invoice${invRef}`;
      case 'INVOICE_VAT_COMPUTED': return `${who} computed output VAT${money ? ` of ${money}` : ''} on sale invoice${invRef}`;
      case 'INVOICE_PDF_GENERATED': return `${who} generated the PDF for sale invoice${invRef}`;
      case 'PAYMENT_RECORDED': return `${who} recorded a payment${money ? ` of ${money}` : ''} on sale invoice${invRef}`;
      case 'SUPPLIER_PAYMENT_RECORDED': return `${who} recorded a supplier payment${money ? ` of ${money}` : ''}`;
      case 'CREDIT_MEMO_CREATED': return `${who} created a credit memo${invRef}${money ? ` for ${money}` : ''}`;
      case 'DEBIT_MEMO_CREATED': return `${who} created a debit memo${invRef}${money ? ` for ${money}` : ''}`;
      case 'PURCHASE_INVOICE_CREATED': return `${who} created purchase invoice${invRef}${toPart}`;
      case 'PURCHASE_INVOICE_UPDATED': return `${who} updated purchase invoice${invRef}`;
      case 'PURCHASE_INVOICE_POSTED': return `${who} POSTED purchase invoice${invRef}${toPart}`;
      case 'PURCHASE_INVOICE_EWT_COMPUTED': return `${who} computed expanded withholding tax (EWT) on purchase invoice${invRef}`;
      case 'PURCHASE_INVOICE_VAT_VALIDATED': return `${who} validated input VAT on purchase invoice${invRef}`;
      case 'SLSP_GENERATED': return `${who} generated the Sales Ledger (SLSP)`;
      case 'ATTACHMENT_UPLOAD_URL_CREATED': return `${who} created an upload URL for an attachment`;
      case 'ATTACHMENT_UPLOAD_INITIATED': return `${who} initiated an attachment upload`;
      case 'ATTACHMENT_CONFIRMED': return `${who} confirmed an attachment upload`;
      case 'ATTACHMENT_ARCHIVED': return `${who} archived an attachment${invNo ? ` for invoice ${invNo}` : ''}`;
      case 'PERIOD_LOCKED': return `${who} LOCKED accounting period${period ? ` ${period}` : ''}`;
      case 'PERIOD_UNLOCKED': return `${who} UNLOCKED accounting period${period ? ` ${period}` : ''}`;
      case 'TAX_RATE_CREATED': return `${who} created a tax rate${identityType ? ` (${identityType})` : ''}`;
      case 'TAX_RATE_UPDATED': return `${who} updated a tax rate${identityType ? ` (${identityType})` : ''}`;
      case 'PROFILE_CREATED': return `${who} created a company profile`;
      case 'PROFILE_UPDATED': return `${who} updated a company profile`;
      case 'CUSTOMER_CREATED': return `${who} created customer${toPart}`;
      case 'CUSTOMER_UPDATED': return `${who} updated customer${toPart}`;
      case 'INVOICE_SERIES_CREATED': return `${who} created an invoice series${identityType ? ` (${identityType})` : ''}`;
      case 'INVOICE_SERIES_UPDATED': return `${who} updated an invoice series`;
      case 'INVOICE_SERIES_ACTIVATED': return `${who} activated an invoice series`;
      case 'INVOICE_SERIES_LOCKED': return `${who} locked an invoice series`;
      case 'INVOICE_SERIES_CANCELLED': return `${who} CANCELLED an invoice series`;
      case 'INVOICE_NUMBER_ISSUED': return `${who} issued a number from an invoice series`;
      case 'WITHHOLDING_WORKSHEET_GENERATED': return `${who} generated the monthly withholding tax worksheet`;
      case 'WITHHOLDING_WORKSHEET_REGENERATED': return `${who} REGENERATED the monthly withholding tax worksheet`;
      default: return `${who} performed ${log.action} on ${log.resource}`;
    }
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
      <div className="text-center p-[60px] text-slate-400">
        <h2 className="text-white mb-2">Access Denied</h2>
        <p>Only Admin and Accountant users can access the Audit Logs.</p>
      </div>
    );
  }

  return (
    <div className="text-slate-100 max-w-[1200px] mx-auto">
      <header className="mb-6">
        <h1 className="text-2xl font-bold m-0 mb-1 text-slate-50">
          BIR Audit Trail Ledger
        </h1>
        <p className="text-slate-400 m-0 text-sm">
          Search, filter, and inspect immutable system audit events across all microservices for BIR compliance.
        </p>
      </header>

      {/* Query Filters Bar */}
      <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-4 mb-6">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3.5">
          <div>
            <label className={labelStyle}>Event Type</label>
            <select name="eventType" value={filters.eventType} onChange={handleFilterChange} className={inputStyle}>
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
            <label className={labelStyle}>Resource</label>
            <select name="resource" value={filters.resource} onChange={handleFilterChange} className={inputStyle}>
              <option value="">All Resources</option>
              <option value="sales-invoices">Sales Invoices</option>
              <option value="purchase-invoices">Purchase Invoices</option>
              <option value="periods">Accounting Periods</option>
              <option value="users">Users</option>
              <option value="profiles">Company Profiles</option>
              <option value="tax-rates">Tax Rates</option>
              <option value="invoice-series">Invoice Series</option>
            </select>
          </div>

          <div>
            <label className={labelStyle}>Actor Email / ID</label>
            <input
              type="text"
              name="actorId"
              placeholder="Search by actor..."
              value={filters.actorId}
              onChange={handleFilterChange}
              className={inputStyle}
            />
          </div>

          <div>
            <label className={labelStyle}>Start Date</label>
            <input
              type="date"
              name="startDate"
              value={filters.startDate}
              onChange={handleFilterChange}
              className={inputStyle}
            />
          </div>

          <div>
            <label className={labelStyle}>End Date</label>
            <input
              type="date"
              name="endDate"
              value={filters.endDate}
              onChange={handleFilterChange}
              className={inputStyle}
            />
          </div>

          <div>
            <label className={labelStyle}>Page Limit</label>
            <select name="limit" value={filters.limit} onChange={handleFilterChange} className={inputStyle}>
              <option value="15">15 per page</option>
              <option value="25">25 per page</option>
              <option value="50">50 per page</option>
              <option value="100">100 per page</option>
            </select>
          </div>
        </div>
      </div>

      {/* Audit Logs Table Ledger */}
      <div className="bg-slate-900 border border-slate-700 rounded-[10px] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-700 flex justify-between items-center">
          <div>
            <h2 className="text-base font-semibold m-0 text-slate-50">
              System Audit Events ({auditLogs.length} entries)
            </h2>
            <p className="text-slate-400 text-xs m-0 mt-0.5">
              Click any log entry to view full detail &amp; state comparisons.
            </p>
          </div>
          <Button variant="secondary" onClick={() => fetchAuditLogs()}>
            Refresh Ledger
          </Button>
        </div>

        {loading && auditLogs.length === 0 ? (
          <div className="p-10 text-center text-slate-400">
            Loading audit events...
          </div>
        ) : error ? (
          <div className="p-5 bg-[#451a1a] text-red-300 text-[13px]">
            {error}
          </div>
        ) : auditLogs.length === 0 ? (
          <div className="p-10 text-center text-slate-400">
            No audit events found for the selected query filters.
          </div>
        ) : (
          <table className="w-full border-collapse text-[13px] text-slate-300">
            <thead>
              <tr className="bg-slate-950 border-b border-slate-700 uppercase text-[11px] text-slate-400">
                <th className="px-4 py-3 text-left">Timestamp</th>
                <th className="px-4 py-3 text-left">Event Type</th>
                <th className="px-4 py-3 text-left">Description</th>
                <th className="px-4 py-3 text-left">Actor / Role</th>
                <th className="px-4 py-3 text-left">Resource &amp; Entity ID</th>
                <th className="px-4 py-3 text-center">Result</th>
                <th className="px-4 py-3 text-right">Actions</th>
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
                      className={isSelected ? 'border-b border-slate-700 bg-slate-900 cursor-pointer transition-colors' : 'border-b border-slate-700 bg-transparent cursor-pointer transition-colors'}
                    >
                      <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                        {formatLogTime(log.timestamp)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="bg-sky-900 text-sky-400 text-[11px] px-2 py-[3px] rounded font-semibold">
                          {log.eventType}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-200 text-[13px] min-w-[280px]">
                        {describe(log)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-slate-50 font-medium">{log.actorEmail || log.actorId}</div>
                        {log.actorRole && (
                          <span className="text-[10px] text-slate-400 uppercase">
                            Role: {log.actorRole}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-slate-300">{log.resource}</div>
                        <code className="text-[11px] text-sky-400 bg-slate-950 px-1.5 py-0.5 rounded">
                          {log.entityId}
                        </code>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`${isSuccess ? 'bg-emerald-900 text-emerald-400' : 'bg-red-900 text-red-300'} text-[11px] px-2 py-[3px] rounded font-semibold`}
                        >
                          {isSuccess ? 'SUCCESS' : 'FAILURE'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={(e) => { e.stopPropagation(); setSelectedLog(isSelected ? null : log); }}
                        >
                          {isSelected ? 'Close Details' : 'Inspect Log'}
                        </Button>
                      </td>
                    </tr>

                    {/* Inline Log Details */}
                    {isSelected && (
                      <tr className="bg-slate-950 border-b border-slate-700">
                        <td colSpan={7} className="p-4">
                          <div className="bg-slate-900 border border-slate-700 rounded-lg p-4">
                            <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3 mb-3 text-xs">
                              <div><strong className="text-slate-400">Event ID:</strong> {log.eventId}</div>
                              <div><strong className="text-slate-400">Actor ID:</strong> {log.actorId}</div>
                              <div><strong className="text-slate-400">Exact Timestamp:</strong> {log.timestamp}</div>
                              <div><strong className="text-slate-400">Action:</strong> {log.action}</div>
                            </div>

                            {log.errorMessage && (
                              <div className="text-red-300 bg-[#451a1a] px-3 py-2 rounded text-xs mb-3">
                                <strong>Error Message:</strong> {log.errorMessage}
                              </div>
                            )}

                            <div className={log.beforeState ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-1 gap-3'}>
                              {log.beforeState && (
                                <div>
                                  <div className="text-[11px] font-semibold text-red-300 uppercase mb-1">
                                    Before State
                                  </div>
                                  <pre className={codeBlockStyle}>{JSON.stringify(log.beforeState, null, 2)}</pre>
                                </div>
                              )}
                              {log.afterState && (
                                <div>
                                  <div className="text-[11px] font-semibold text-emerald-400 uppercase mb-1">
                                    After State
                                  </div>
                                  <pre className={codeBlockStyle}>{JSON.stringify(log.afterState, null, 2)}</pre>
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
          <div className="p-4 border-t border-slate-700 text-center">
            <Button
              variant="primary"
              onClick={() => fetchAuditLogs(true, nextToken)}
              disabled={loading}
              className="w-full max-w-[300px]"
            >
              {loading ? 'Loading...' : 'Load More Historical Logs'}
            </Button>
          </div>
        )}
      </div>

      {/* State Diff Inspector Modal */}
      {selectedLog && (
        <div
          className="fixed inset-0 bg-slate-950/80 flex items-center justify-center z-[1000] p-5"
          onClick={() => setSelectedLog(null)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-[800px] max-h-[90vh] overflow-y-auto p-6 shadow-[0_20px_25px_-5px_rgba(0,0,0,0.5)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-start mb-5 border-b border-slate-700 pb-4">
              <div>
                <span className="bg-sky-900 text-sky-400 text-[11px] px-2 py-[3px] rounded font-semibold">
                  {selectedLog.eventType}
                </span>
                <h2 className="text-lg font-bold m-0 mt-2 text-slate-50">
                  {describe(selectedLog)}
                </h2>
                <div className="text-xs text-slate-500 mt-0.5">
                  Raw action: {selectedLog.action}
                </div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setSelectedLog(null)}
              >
                ✕
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-5 text-[13px] bg-slate-950 p-4 rounded-lg border border-slate-700">
              <div><strong className="text-slate-400">Event ID:</strong> <span className="text-slate-50">{selectedLog.eventId}</span></div>
              <div><strong className="text-slate-400">Resource:</strong> <span className="text-slate-50">{selectedLog.resource}</span></div>
              <div><strong className="text-slate-400">Target Entity ID:</strong> <code className="text-sky-400">{selectedLog.entityId}</code></div>
              <div><strong className="text-slate-400">Timestamp:</strong> <span className="text-slate-50">{selectedLog.timestamp}</span></div>
              <div><strong className="text-slate-400">Actor Email:</strong> <span className="text-slate-50">{selectedLog.actorEmail || 'N/A'}</span></div>
              <div><strong className="text-slate-400">Actor Role:</strong> <span className="text-slate-50">{selectedLog.actorRole || 'N/A'}</span></div>
            </div>

            {selectedLog.errorMessage && (
              <div className="text-red-300 bg-[#451a1a] border border-[#f87171] rounded-lg p-3 text-[13px] mb-5">
                <strong>Execution Failure:</strong> {selectedLog.errorMessage}
              </div>
            )}

            {/* State Comparison Section */}
            <div className={selectedLog.beforeState ? 'grid grid-cols-2 gap-4' : 'grid grid-cols-1 gap-4'}>
              {selectedLog.beforeState && (
                <div>
                  <div className="text-xs font-bold text-red-300 uppercase mb-1.5">
                    Before State
                  </div>
                  <pre className={`${codeBlockStyle} max-h-[300px] p-3`}>{JSON.stringify(selectedLog.beforeState, null, 2)}</pre>
                </div>
              )}
              {selectedLog.afterState && (
                <div>
                  <div className="text-xs font-bold text-emerald-400 uppercase mb-1.5">
                    After State
                  </div>
                  <pre className={`${codeBlockStyle} max-h-[300px] p-3`}>{JSON.stringify(selectedLog.afterState, null, 2)}</pre>
                </div>
              )}
            </div>

            <div className="mt-6 text-right border-t border-slate-700 pt-4">
              <Button variant="secondary" onClick={() => setSelectedLog(null)}>
                Close Inspector
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const inputStyle = 'w-full bg-slate-950 border border-slate-700 rounded px-3 py-2 text-slate-100 text-[13px] box-border';

const labelStyle = 'block text-[11px] text-slate-400 mb-1 font-medium';

const codeBlockStyle = 'm-0 bg-slate-950 p-2 rounded max-h-[150px] overflow-y-auto font-mono text-slate-300';
