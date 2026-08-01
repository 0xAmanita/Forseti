import { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthHook';

interface InvoiceSeriesItem {
  id: string;
  company_id: string;
  branch_code: string;
  document_type: string;
  permit_type: string;
  permit_reference: string;
  series_prefix?: string;
  range_start: number;
  range_end: number;
  next_number: number;
  status: 'DRAFT' | 'ACTIVE' | 'LOCKED' | 'EXHAUSTED' | 'CANCELLED';
  issued_count: number;
  remaining_count: number;
  version: number;
}

export default function InvoiceSeriesPage() {
  const { user } = useAuth();
  const [seriesList, setSeriesList] = useState<InvoiceSeriesItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Form State for Creating New Series
  const [showModal, setShowModal] = useState<boolean>(false);
  const [companyId, setCompanyId] = useState<string>('COMP01');
  const [branchCode, setBranchCode] = useState<string>('00000');
  const [docType, setDocType] = useState<string>('SALES_INVOICE');
  const [permitType, setPermitType] = useState<string>('ATP');
  const [permitRef, setPermitRef] = useState<string>('ATP-2026-999');
  const [prefix, setPrefix] = useState<string>('SI-2026');
  const [rangeStart, setRangeStart] = useState<number>(1001);
  const [rangeEnd, setRangeEnd] = useState<number>(2000);
  const [issuingId, setIssuingId] = useState<string | null>(null);
  const [lastIssuedNumber, setLastIssuedNumber] = useState<string | null>(null);

  const fetchSeries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listInvoiceSeries(companyId);
      if (res.success && res.data) {
        setSeriesList(res.data);
      } else {
        setError(res.error || 'Failed to load invoice series');
      }
    } catch (err: any) {
      setError(err.message || 'Error fetching invoice series');
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    fetchSeries();
  }, [fetchSeries]);

  const handleCreateSeries = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.createInvoiceSeries({
        company_id: companyId,
        branch_code: branchCode,
        document_type: docType,
        permit_type: permitType,
        permit_reference: permitRef,
        series_prefix: prefix,
        range_start: Number(rangeStart),
        range_end: Number(rangeEnd),
      });

      if (res.success) {
        setSuccessMsg('Invoice series created successfully (DRAFT status)!');
        setShowModal(false);
        fetchSeries();
      } else {
        setError(res.error || 'Failed to create series');
      }
    } catch (err: any) {
      setError(err.message || 'Error creating series');
    }
  };

  const handleUpdateStatus = async (item: InvoiceSeriesItem, newStatus: string) => {
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.updateInvoiceSeries(
        item.id,
        { status: newStatus, version: item.version },
        item.company_id
      );

      if (res.success) {
        setSuccessMsg(`Series status updated to ${newStatus}!`);
        fetchSeries();
      } else {
        setError(res.error || 'Failed to update status');
      }
    } catch (err: any) {
      setError(err.message || 'Error updating status');
    }
  };

  const handleIssueNumber = async (item: InvoiceSeriesItem) => {
    setIssuingId(item.id);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.issueInvoiceNumber(item.id, item.company_id, {
        document_id: `DOC-${Date.now()}`,
      });

      if (res.success && res.data) {
        setLastIssuedNumber(res.data.formattedNumber);
        setSuccessMsg(`Issued next sequence number: #${res.data.formattedNumber} (${res.data.issuedNumber})`);
        fetchSeries();
      } else {
        setError(res.error || 'Failed to issue number');
      }
    } catch (err: any) {
      setError(err.message || 'Error issuing number');
    } finally {
      setIssuingId(null);
    }
  };

  const canEdit = user?.role === 'Admin' || user?.role === 'Accountant';

  return (
    <div style={{ color: '#f8fafc' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>BIR Invoice Series Register</h1>
          <p style={{ color: '#94a3b8', margin: '4px 0 0 0', fontSize: 14 }}>
            Manage ATP/PTU/CAS sequence registers with atomic local counters
          </p>
        </div>

        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <label style={{ fontSize: 13, color: '#cbd5e1' }}>Company ID:</label>
          <input
            type="text"
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            style={inputStyle}
          />
          <button onClick={fetchSeries} style={secondaryBtnStyle}>Refresh</button>
          {canEdit && (
            <button onClick={() => setShowModal(true)} style={primaryBtnStyle}>
              + Create Series
            </button>
          )}
        </div>
      </div>

      {error && (
        <div style={{ background: '#7f1d1d', border: '1px solid #f87171', color: '#fecaca', padding: '12px 16px', borderRadius: 8, marginBottom: 16 }}>
          ⚠️ {error}
        </div>
      )}

      {successMsg && (
        <div style={{ background: '#064e3b', border: '1px solid #34d399', color: '#a7f3d0', padding: '12px 16px', borderRadius: 8, marginBottom: 16 }}>
          🎉 {successMsg}
        </div>
      )}

      {lastIssuedNumber && (
        <div style={{ background: '#1e1b4b', border: '1px solid #6366f1', color: '#e0e7ff', padding: '16px', borderRadius: 8, marginBottom: 16, textAlign: 'center' }}>
          <span style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: 1, color: '#818cf8' }}>Latest Issued Invoice Number</span>
          <div style={{ fontSize: 32, fontWeight: 800, color: '#38bdf8', marginTop: 4 }}>
            #{lastIssuedNumber}
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ color: '#94a3b8', padding: '40px 0', textAlign: 'center' }}>Loading invoice series...</div>
      ) : seriesList.length === 0 ? (
        <div style={{ background: '#1e293b', padding: 40, textAlign: 'center', borderRadius: 8, border: '1px solid #334155' }}>
          <p style={{ color: '#cbd5e1', margin: 0 }}>No invoice series found for Company ID: {companyId}</p>
          {canEdit && (
            <button onClick={() => setShowModal(true)} style={{ ...primaryBtnStyle, marginTop: 16 }}>
              Create First Series
            </button>
          )}
        </div>
      ) : (
        <div style={{ background: '#1e293b', borderRadius: 8, border: '1px solid #334155', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, textAlign: 'left' }}>
            <thead>
              <tr style={{ background: '#0f172a', color: '#94a3b8', borderBottom: '1px solid #334155' }}>
                <th style={{ padding: '12px 16px' }}>Prefix / Type</th>
                <th style={{ padding: '12px 16px' }}>Permit Ref</th>
                <th style={{ padding: '12px 16px' }}>Branch</th>
                <th style={{ padding: '12px 16px' }}>Range</th>
                <th style={{ padding: '12px 16px' }}>Issued / Remaining</th>
                <th style={{ padding: '12px 16px' }}>Status</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {seriesList.map((item) => (
                <tr key={item.id} style={{ borderBottom: '1px solid #334155' }}>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ fontWeight: 600, color: '#f8fafc' }}>
                      {item.series_prefix ? `${item.series_prefix} - ` : ''}{item.document_type}
                    </div>
                    <div style={{ fontSize: 12, color: '#64748b' }}>ID: {item.id.slice(0, 8)}...</div>
                  </td>
                  <td style={{ padding: '14px 16px', color: '#cbd5e1' }}>
                    <span style={{ fontSize: 11, background: '#334155', padding: '2px 6px', borderRadius: 4, marginRight: 6 }}>
                      {item.permit_type}
                    </span>
                    {item.permit_reference}
                  </td>
                  <td style={{ padding: '14px 16px', color: '#cbd5e1' }}>{item.branch_code}</td>
                  <td style={{ padding: '14px 16px', color: '#cbd5e1' }}>
                    {item.range_start} - {item.range_end}
                  </td>
                  <td style={{ padding: '14px 16px' }}>
                    <div style={{ color: '#38bdf8', fontWeight: 600 }}>
                      Next: {item.next_number}
                    </div>
                    <div style={{ fontSize: 12, color: '#94a3b8' }}>
                      Issued: {item.issued_count} | Left: {item.remaining_count}
                    </div>
                  </td>
                  <td style={{ padding: '14px 16px' }}>
                    <span style={getStatusBadgeStyle(item.status)}>
                      {item.status}
                    </span>
                  </td>
                  <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                      {item.status === 'ACTIVE' && (
                        <button
                          onClick={() => handleIssueNumber(item)}
                          disabled={issuingId === item.id}
                          style={issueBtnStyle}
                        >
                          ⚡ Issue Number
                        </button>
                      )}

                      {canEdit && item.status === 'DRAFT' && (
                        <button
                          onClick={() => handleUpdateStatus(item, 'ACTIVE')}
                          style={activateBtnStyle}
                        >
                          Activate
                        </button>
                      )}

                      {canEdit && item.status === 'ACTIVE' && (
                        <button
                          onClick={() => handleUpdateStatus(item, 'LOCKED')}
                          style={lockBtnStyle}
                        >
                          Lock
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal for Creating New Series */}
      {showModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 12, padding: 28, width: '100%', maxWidth: 540 }}>
            <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 6px 0' }}>Create New Invoice Series</h2>
            <p style={{ color: '#94a3b8', fontSize: 13, margin: '0 0 16px 0' }}>
              💡 BIR Compliance Rule: Sequence ranges for the same Branch & Document Type must not overlap (e.g. Start range at <strong>1001</strong> if 1–1000 is taken).
            </p>
            <form onSubmit={handleCreateSeries}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
                <div>
                  <label style={labelStyle}>Branch Code</label>
                  <input type="text" value={branchCode} onChange={(e) => setBranchCode(e.target.value)} style={modalInputStyle} required />
                </div>
                <div>
                  <label style={labelStyle}>Document Type</label>
                  <select value={docType} onChange={(e) => setDocType(e.target.value)} style={modalInputStyle}>
                    <option value="SALES_INVOICE">SALES_INVOICE</option>
                    <option value="SERVICE_INVOICE">SERVICE_INVOICE</option>
                    <option value="CASH_INVOICE">CASH_INVOICE</option>
                    <option value="CHARGE_INVOICE">CHARGE_INVOICE</option>
                    <option value="CREDIT_MEMO">CREDIT_MEMO</option>
                    <option value="DEBIT_MEMO">DEBIT_MEMO</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 16, marginBottom: 16 }}>
                <div>
                  <label style={labelStyle}>Permit Type</label>
                  <select value={permitType} onChange={(e) => setPermitType(e.target.value)} style={modalInputStyle}>
                    <option value="ATP">ATP</option>
                    <option value="PTU">PTU</option>
                    <option value="CAS">CAS</option>
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Permit Reference</label>
                  <input type="text" value={permitRef} onChange={(e) => setPermitRef(e.target.value)} style={modalInputStyle} required />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, marginBottom: 24 }}>
                <div>
                  <label style={labelStyle}>Prefix</label>
                  <input type="text" value={prefix} onChange={(e) => setPrefix(e.target.value)} style={modalInputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Range Start</label>
                  <input type="number" value={rangeStart} onChange={(e) => setRangeStart(Number(e.target.value))} style={modalInputStyle} required min={1} />
                </div>
                <div>
                  <label style={labelStyle}>Range End</label>
                  <input type="number" value={rangeEnd} onChange={(e) => setRangeEnd(Number(e.target.value))} style={modalInputStyle} required min={rangeStart + 1} />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setShowModal(false)} style={secondaryBtnStyle}>
                  Cancel
                </button>
                <button type="submit" style={primaryBtnStyle}>
                  Create Series
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  background: '#0f172a', border: '1px solid #334155', color: '#f8fafc', padding: '6px 12px', borderRadius: 6, fontSize: 13, width: 100,
};

const modalInputStyle: React.CSSProperties = {
  width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#f8fafc', padding: '8px 12px', borderRadius: 6, fontSize: 14, boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6,
};

const primaryBtnStyle: React.CSSProperties = {
  background: '#2563eb', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: 6, fontWeight: 600, fontSize: 14, cursor: 'pointer',
};

const secondaryBtnStyle: React.CSSProperties = {
  background: '#334155', color: '#f8fafc', border: 'none', padding: '8px 16px', borderRadius: 6, fontSize: 14, cursor: 'pointer',
};

const issueBtnStyle: React.CSSProperties = {
  background: '#4f46e5', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer',
};

const activateBtnStyle: React.CSSProperties = {
  background: '#059669', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer',
};

const lockBtnStyle: React.CSSProperties = {
  background: '#dc2626', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer',
};

function getStatusBadgeStyle(status: string): React.CSSProperties {
  const base: React.CSSProperties = {
    padding: '3px 8px', borderRadius: 12, fontSize: 11, fontWeight: 700, display: 'inline-block',
  };
  switch (status) {
    case 'ACTIVE': return { ...base, background: '#064e3b', color: '#34d399' };
    case 'DRAFT': return { ...base, background: '#1e293b', color: '#94a3b8', border: '1px solid #475569' };
    case 'LOCKED': return { ...base, background: '#7f1d1d', color: '#fca5a5' };
    case 'EXHAUSTED': return { ...base, background: '#78350f', color: '#fde047' };
    case 'CANCELLED': return { ...base, background: '#334155', color: '#64748b' };
    default: return base;
  }
}
