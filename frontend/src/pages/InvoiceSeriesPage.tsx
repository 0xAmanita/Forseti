import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthHook';

export interface InvoiceSeriesItem {
  id: string;
  company_id: string;
  branch_code: string;
  document_type: 'SALES_INVOICE' | 'SERVICE_INVOICE' | 'CASH_INVOICE' | 'CHARGE_INVOICE' | 'CREDIT_MEMO' | 'DEBIT_MEMO' | string;
  permit_type: 'ATP' | 'PTU' | 'CAS' | string;
  permit_reference: string;
  series_prefix?: string;
  range_start: number;
  range_end: number;
  next_number: number;
  status: 'DRAFT' | 'ACTIVE' | 'LOCKED' | 'EXHAUSTED' | 'CANCELLED';
  issued_count: number;
  remaining_count: number;
  version: number;
  created_at?: string;
  updated_at?: string;
}

interface SeriesFormState {
  branchCode: string;
  documentType: string;
  permitType: string;
  permitReference: string;
  seriesPrefix: string;
  rangeStart: number | '';
  rangeEnd: number | '';
}

const initialFormState: SeriesFormState = {
  branchCode: '',
  documentType: 'SALES_INVOICE',
  permitType: 'ATP',
  permitReference: '',
  seriesPrefix: '',
  rangeStart: '',
  rangeEnd: '',
};

export default function InvoiceSeriesPage() {
  const { user } = useAuth();
  const [seriesList, setSeriesList] = useState<InvoiceSeriesItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [companyId, setCompanyId] = useState<string>('');
  const [companyName, setCompanyName] = useState<string>('');

  // Modal States
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [selectedSeries, setSelectedSeries] = useState<InvoiceSeriesItem | null>(null);
  const [editingSeries, setEditingSeries] = useState<InvoiceSeriesItem | null>(null);

  // Form States
  const [form, setForm] = useState<SeriesFormState>(initialFormState);
  const [editForm, setEditForm] = useState<SeriesFormState>(initialFormState);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // User permissions
  const canEdit = user?.role === 'Admin' || user?.role === 'Accountant' || !user?.role;

  // Initialize Company Context from Seller Profile or localStorage
  useEffect(() => {
    const initCompanyContext = async () => {
      const storedProfileId = localStorage.getItem('sellerProfileId');
      if (storedProfileId) {
        setCompanyId(storedProfileId);
        try {
          const res = await api.getProfile(storedProfileId);
          if (res.success && res.data) {
            setCompanyName(res.data.registeredName || '');
          }
        } catch {
          // Fallback if profile fetch fails
        }
      } else {
        setCompanyId('COMP01');
      }
    };
    initCompanyContext();
  }, []);

  // Fetch invoice series from deployed AWS backend
  const fetchSeries = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.listInvoiceSeries(companyId);
      if (res.success && res.data) {
        setSeriesList(res.data);
      } else {
        const errMsg = res.error || res.message || (typeof res === 'string' ? res : JSON.stringify(res));
        setError(errMsg || 'Failed to load invoice series from deployed service');
      }
    } catch (err: any) {
      setError(err.message || 'Error connecting to deployed invoice series backend');
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    if (companyId) {
      fetchSeries();
    }
  }, [companyId, fetchSeries]);

  // Handle Creating New Invoice Series
  const handleCreateSeries = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setError(null);
    setSuccessMsg(null);

    const startNum = Number(form.rangeStart);
    const endNum = Number(form.rangeEnd);

    if (!form.branchCode.trim()) {
      setFormError('Branch Code is required.');
      return;
    }

    if (!form.permitReference.trim()) {
      setFormError('Permit Reference Number is required.');
      return;
    }

    if (!form.rangeStart || !form.rangeEnd || isNaN(startNum) || isNaN(endNum)) {
      setFormError('Range Start and Range End must be valid numbers.');
      return;
    }

    if (endNum <= startNum) {
      setFormError('Range End must be strictly greater than Range Start.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createInvoiceSeries({
        company_id: companyId,
        branch_code: form.branchCode.trim(),
        document_type: form.documentType,
        permit_type: form.permitType,
        permit_reference: form.permitReference.trim(),
        series_prefix: form.seriesPrefix.trim(),
        range_start: startNum,
        range_end: endNum,
      });

      if (res.success) {
        setSuccessMsg(`Invoice series created successfully for ${form.documentType} (DRAFT status).`);
        setShowCreateModal(false);
        setForm(initialFormState);
        fetchSeries();
      } else {
        setFormError(res.error || 'Failed to create invoice series.');
      }
    } catch (err: any) {
      setFormError(err.message || 'Server error creating invoice series.');
    } finally {
      setSubmitting(false);
    }
  };

  // Open Edit Modal for Series
  const handleOpenEdit = (item: InvoiceSeriesItem) => {
    setEditingSeries(item);
    setEditForm({
      branchCode: item.branch_code,
      documentType: item.document_type,
      permitType: item.permit_type,
      permitReference: item.permit_reference,
      seriesPrefix: item.series_prefix || '',
      rangeStart: item.range_start,
      rangeEnd: item.range_end,
    });
    setFormError(null);
  };

  // Handle Saving Changes to Series
  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingSeries) return;
    setFormError(null);
    setError(null);
    setSuccessMsg(null);

    const startNum = Number(editForm.rangeStart);
    const endNum = Number(editForm.rangeEnd);

    if (editingSeries.status === 'DRAFT' && endNum <= startNum) {
      setFormError('Range End must be strictly greater than Range Start.');
      return;
    }

    setSubmitting(true);
    try {
      const patchData: Record<string, any> = {
        version: editingSeries.version,
        series_prefix: editForm.seriesPrefix.trim(),
      };

      if (editingSeries.status === 'DRAFT') {
        patchData.branch_code = editForm.branchCode.trim();
        patchData.permit_reference = editForm.permitReference.trim();
        patchData.range_start = startNum;
        patchData.range_end = endNum;
      }

      const res = await api.updateInvoiceSeries(
        editingSeries.id,
        patchData,
        editingSeries.company_id
      );

      if (res.success) {
        setSuccessMsg(`Series details updated successfully.`);
        setEditingSeries(null);
        fetchSeries();
      } else {
        setFormError(res.error || 'Failed to update invoice series.');
      }
    } catch (err: any) {
      setFormError(err.message || 'Error saving changes to invoice series.');
    } finally {
      setSubmitting(false);
    }
  };

  // Handle Series Status Update (DRAFT -> ACTIVE, ACTIVE -> LOCKED, or CANCELLED)
  const handleUpdateStatus = async (item: InvoiceSeriesItem, newStatus: string) => {
    setError(null);
    setSuccessMsg(null);

    if (newStatus === 'CANCELLED') {
      const confirmCancel = window.confirm(
        `Are you sure you want to cancel this invoice series (${item.series_prefix || item.document_type})? Cancelled registers cannot issue further numbers.`
      );
      if (!confirmCancel) return;
    }

    try {
      const res = await api.updateInvoiceSeries(
        item.id,
        { status: newStatus, version: item.version },
        item.company_id
      );

      if (res.success) {
        setSuccessMsg(`Series ${item.series_prefix || item.document_type} status updated to ${newStatus}.`);
        fetchSeries();
      } else {
        setError(res.error || 'Failed to update series status.');
      }
    } catch (err: any) {
      setError(err.message || 'Error updating series status.');
    }
  };

  // Handle Unlocking LOCKED Series (Frontend Validation against out-of-order sequence issuance)
  const handleUnlockSeries = async (item: InvoiceSeriesItem) => {
    setError(null);
    setSuccessMsg(null);

    // 1. Check if another series for the SAME branch & document type is currently ACTIVE
    const activeSeries = seriesList.find(
      (s) => s.id !== item.id && s.branch_code === item.branch_code && s.document_type === item.document_type && s.status === 'ACTIVE'
    );
    if (activeSeries) {
      setError(
        `Cannot unlock series ${item.series_prefix || item.document_type} because register ${activeSeries.series_prefix || activeSeries.document_type} is currently ACTIVE for branch ${item.branch_code}. Please lock or exhaust the active series first.`
      );
      return;
    }

    // 2. Check if a subsequent sequence range (higher range_start) for the SAME branch & doc type has already issued invoices
    const subsequentIssued = seriesList.find(
      (s) =>
        s.id !== item.id &&
        s.branch_code === item.branch_code &&
        s.document_type === item.document_type &&
        s.range_start > item.range_start &&
        ((s.issued_count || 0) > 0 || s.next_number > s.range_start)
    );
    if (subsequentIssued) {
      setError(
        `Cannot unlock series ${item.series_prefix || item.document_type} because a subsequent sequence range (${subsequentIssued.series_prefix || subsequentIssued.document_type}, Range: ${subsequentIssued.range_start}-${subsequentIssued.range_end}) has already issued invoices. Unlocking this range would violate BIR chronological sequence rules.`
      );
      return;
    }

    const confirmUnlock = window.confirm(
      `Are you sure you want to unlock this invoice series (${item.series_prefix || item.document_type}) back to ACTIVE?`
    );
    if (!confirmUnlock) return;

    try {
      const res = await api.updateInvoiceSeries(
        item.id,
        { status: 'ACTIVE', version: item.version },
        item.company_id
      );

      if (res.success) {
        setSuccessMsg(`Series ${item.series_prefix || item.document_type} unlocked successfully to ACTIVE status.`);
        fetchSeries();
      } else {
        setError(res.error || 'Failed to unlock series.');
      }
    } catch (err: any) {
      setError(err.message || 'Error unlocking series.');
    }
  };

  // Handle Deleting DRAFT / CANCELLED Series (only allowed if 0 invoices issued)
  const handleDeleteDraft = async (item: InvoiceSeriesItem) => {
    const isUnused = (item.issued_count || 0) === 0 && item.next_number <= item.range_start;
    if (!isUnused || (item.status !== 'DRAFT' && item.status !== 'CANCELLED')) {
      setError('Only DRAFT or CANCELLED series registers with zero issued invoices can be deleted.');
      return;
    }

    const confirmDelete = window.confirm(
      `Are you sure you want to permanently delete this ${item.status} invoice series (${item.series_prefix || item.document_type})? This action cannot be undone.`
    );
    if (!confirmDelete) return;

    setError(null);
    setSuccessMsg(null);
    try {
      const res = await api.deleteInvoiceSeries(item.id, item.company_id);
      if (res.success) {
        setSuccessMsg(`Draft series deleted successfully.`);
        fetchSeries();
      } else {
        setError(res.error || 'Failed to delete draft series.');
      }
    } catch (err: any) {
      setError(err.message || 'Error deleting draft series.');
    }
  };

  // Compute Summary Statistics
  const activeCount = seriesList.filter((s) => s.status === 'ACTIVE').length;
  const totalIssued = seriesList.reduce((acc, s) => acc + (s.issued_count || 0), 0);
  const totalRemaining = seriesList.reduce((acc, s) => acc + (s.remaining_count || 0), 0);

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', color: '#f8fafc', paddingBottom: 40 }}>
      {/* Header Banner */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24, gap: 16, flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: '#f8fafc', letterSpacing: '-0.02em' }}>
              BIR Invoice Series Register
            </h1>
            <span style={{ fontSize: 11, background: '#1e293b', border: '1px solid #3b82f6', color: '#60a5fa', padding: '3px 8px', borderRadius: 4, fontWeight: 600 }}>
              AWS Deployed
            </span>
          </div>
          <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>
            Manage official BIR Authority to Print (ATP) / PTU / CAS invoice sequence registers with atomic lock counters.
          </p>
          {companyName && (
            <div style={{ color: '#38bdf8', fontSize: 13, fontWeight: 600, marginTop: 6 }}>
              Company: {companyName} <span style={{ color: '#64748b' }}>({companyId})</span>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', background: '#1e293b', border: '1px solid #334155', borderRadius: 6, padding: '4px 10px' }}>
            <label style={{ fontSize: 12, color: '#94a3b8', marginRight: 8, fontWeight: 600 }}>Company ID:</label>
            <input
              type="text"
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
              style={compactInputStyle}
            />
          </div>
          <button onClick={fetchSeries} style={secondaryBtnStyle}>
            Refresh
          </button>
          {canEdit && (
            <button onClick={() => setShowCreateModal(true)} style={primaryBtnStyle}>
              + Create Series
            </button>
          )}
        </div>
      </div>

      {/* Analytics KPI Stat Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginBottom: 24 }}>
        <div style={statCardStyle}>
          <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Active Registers
          </span>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#34d399', marginTop: 4 }}>
            {activeCount} <span style={{ fontSize: 13, color: '#64748b', fontWeight: 400 }}>/ {seriesList.length} total</span>
          </div>
        </div>

        <div style={statCardStyle}>
          <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Total Invoices Issued
          </span>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#38bdf8', marginTop: 4 }}>
            {totalIssued.toLocaleString()}
          </div>
        </div>

        <div style={statCardStyle}>
          <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Total Remaining Capacity
          </span>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#fbbf24', marginTop: 4 }}>
            {totalRemaining.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Alert Notifications */}
      {error && (
        <div style={{ background: '#451a03', border: '1px solid #f59e0b', color: '#fef3c7', padding: '12px 16px', borderRadius: 6, marginBottom: 20, fontSize: 13 }}>
          <strong>Error:</strong> {error}
        </div>
      )}

      {successMsg && (
        <div style={{ background: '#064e3b', border: '1px solid #34d399', color: '#a7f3d0', padding: '12px 16px', borderRadius: 6, marginBottom: 20, fontSize: 13 }}>
          <strong>Success:</strong> {successMsg}
        </div>
      )}

      {/* Main Table Container */}
      {loading ? (
        <div style={cardContainerStyle}>
          <div style={{ color: '#94a3b8', padding: '40px 0', textAlign: 'center', fontSize: 14 }}>
            Loading invoice series registers...
          </div>
        </div>
      ) : seriesList.length === 0 ? (
        <div style={{ ...cardContainerStyle, textAlign: 'center', padding: 48 }}>
          <h3 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 8px 0', color: '#f8fafc' }}>
            No Invoice Series Registers Found
          </h3>
          <p style={{ color: '#94a3b8', fontSize: 14, margin: '0 0 20px 0', maxWidth: 460, marginInline: 'auto' }}>
            There are no active or draft invoice sequence registers configured for Company ID: <strong>{companyId}</strong>.
          </p>
          {canEdit && (
            <button onClick={() => setShowCreateModal(true)} style={primaryBtnStyle}>
              + Configure First Invoice Series
            </button>
          )}
        </div>
      ) : (
        <div style={{ background: '#1e293b', borderRadius: 8, border: '1px solid #334155', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, textAlign: 'left' }}>
            <thead>
              <tr style={{ background: '#0f172a', color: '#94a3b8', borderBottom: '1px solid #334155' }}>
                <th style={{ padding: '12px 16px' }}>Series / Document Type</th>
                <th style={{ padding: '12px 16px' }}>Permit Reference</th>
                <th style={{ padding: '12px 16px' }}>Branch</th>
                <th style={{ padding: '12px 16px' }}>Sequence Range</th>
                <th style={{ padding: '12px 16px' }}>Usage Progress</th>
                <th style={{ padding: '12px 16px' }}>Status</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {seriesList.map((item) => {
                const totalRange = item.range_end - item.range_start + 1;
                const usagePercent = Math.min(100, Math.round(((item.issued_count || 0) / totalRange) * 100));
                const isFirstIssued = item.issued_count > 0 || item.next_number > item.range_start || item.status !== 'DRAFT';

                return (
                  <tr key={item.id} style={{ borderBottom: '1px solid #334155' }}>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontWeight: 700, color: '#f8fafc', fontSize: 14 }}>
                        {item.series_prefix ? `${item.series_prefix} - ` : ''}{item.document_type}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b', fontFamily: 'monospace', marginTop: 2 }}>
                        ID: {item.id.slice(0, 8)}...
                      </div>
                    </td>
                    <td style={{ padding: '14px 16px', color: '#cbd5e1' }}>
                      <span style={{ fontSize: 11, background: '#334155', color: '#93c5fd', padding: '2px 6px', borderRadius: 4, marginRight: 6, fontWeight: 600 }}>
                        {item.permit_type}
                      </span>
                      {item.permit_reference}
                    </td>
                    <td style={{ padding: '14px 16px', color: '#cbd5e1', fontWeight: 600 }}>
                      {item.branch_code}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontWeight: 600, color: '#f8fafc' }}>
                        {item.range_start.toLocaleString()} – {item.range_end.toLocaleString()}
                      </div>
                      {isFirstIssued ? (
                        <div style={{ fontSize: 11, color: '#f59e0b', fontWeight: 600, marginTop: 2 }}>
                          Range Locked
                        </div>
                      ) : (
                        <div style={{ fontSize: 11, color: '#34d399', fontWeight: 600, marginTop: 2 }}>
                          Editable Range (Draft)
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 4 }}>
                        <span style={{ color: '#38bdf8', fontWeight: 700 }}>Next: #{item.next_number}</span>
                        <span style={{ color: '#94a3b8' }}>{usagePercent}% used</span>
                      </div>
                      <div style={{ width: '100%', background: '#0f172a', borderRadius: 4, height: 6, overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${usagePercent}%`,
                            background: usagePercent > 90 ? '#ef4444' : usagePercent > 50 ? '#f59e0b' : '#38bdf8',
                            height: '100%',
                            transition: 'width 0.3s ease',
                          }}
                        />
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                        Issued: {item.issued_count} | Remaining: {item.remaining_count}
                      </div>
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <span style={getStatusBadgeStyle(item.status)}>
                        {item.status}
                      </span>
                    </td>
                    <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        <button
                          onClick={() => setSelectedSeries(item)}
                          style={secondaryBtnStyle}
                        >
                          Details
                        </button>

                        {canEdit && (item.status === 'DRAFT' || item.status === 'ACTIVE') && (
                          <button
                            onClick={() => handleOpenEdit(item)}
                            style={editBtnStyle}
                          >
                            Edit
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

                        {canEdit && item.status === 'LOCKED' && (
                          <button
                            onClick={() => handleUnlockSeries(item)}
                            style={unlockBtnStyle}
                          >
                            Unlock
                          </button>
                        )}

                        {canEdit && (item.status === 'DRAFT' || item.status === 'ACTIVE') && (
                          <button
                            onClick={() => handleUpdateStatus(item, 'CANCELLED')}
                            style={cancelBtnStyle}
                          >
                            Cancel
                          </button>
                        )}

                        {canEdit && (item.status === 'DRAFT' || (item.status === 'CANCELLED' && (item.issued_count || 0) === 0)) && (
                          <button
                            onClick={() => handleDeleteDraft(item)}
                            style={deleteBtnStyle}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Series Details Modal */}
      {selectedSeries && (
        <div style={modalOverlayStyle}>
          <div style={modalContainerStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>
                  Series Details & BIR Range Lock Status
                </h2>
                <p style={{ color: '#94a3b8', fontSize: 12, margin: 0, fontFamily: 'monospace' }}>
                  ID: {selectedSeries.id}
                </p>
              </div>
              <span style={getStatusBadgeStyle(selectedSeries.status)}>
                {selectedSeries.status}
              </span>
            </div>

            {(selectedSeries.issued_count > 0 || selectedSeries.next_number > selectedSeries.range_start || selectedSeries.status !== 'DRAFT') ? (
              <div style={{ background: '#451a03', border: '1px solid #f59e0b', color: '#fef3c7', padding: '12px 14px', borderRadius: 6, marginBottom: 20, fontSize: 13 }}>
                <strong>Range Fields Locked (BIR Regulations):</strong> This invoice series has issued {selectedSeries.issued_count} invoice(s). Sequence range start, range end, branch code, and permit references are locked against modification.
              </div>
            ) : (
              <div style={{ background: '#064e3b', border: '1px solid #34d399', color: '#a7f3d0', padding: '12px 14px', borderRadius: 6, marginBottom: 20, fontSize: 13 }}>
                <strong>Editable Register (DRAFT Status):</strong> Range Start, Range End, Series Prefix, and Permit Reference can be edited prior to activation.
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
              <div>
                <label style={labelStyle}>Branch Code (Locked)</label>
                <input type="text" value={selectedSeries.branch_code} readOnly disabled style={lockedInputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Document Type (Locked)</label>
                <input type="text" value={selectedSeries.document_type} readOnly disabled style={lockedInputStyle} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14, marginBottom: 14 }}>
              <div>
                <label style={labelStyle}>Permit Type (Locked)</label>
                <input type="text" value={selectedSeries.permit_type} readOnly disabled style={lockedInputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Permit Reference (Locked)</label>
                <input type="text" value={selectedSeries.permit_reference} readOnly disabled style={lockedInputStyle} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14, marginBottom: 20 }}>
              <div>
                <label style={labelStyle}>Series Prefix</label>
                <input type="text" value={selectedSeries.series_prefix || '-'} readOnly disabled style={lockedInputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Range Start (Locked)</label>
                <input type="text" value={selectedSeries.range_start} readOnly disabled style={lockedInputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Range End (Locked)</label>
                <input type="text" value={selectedSeries.range_end} readOnly disabled style={lockedInputStyle} />
              </div>
            </div>

            <div style={{ background: '#0f172a', border: '1px solid #334155', padding: 14, borderRadius: 6, marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span style={{ fontSize: 11, color: '#94a3b8', display: 'block', fontWeight: 600 }}>Next Available Number</span>
                <span style={{ fontSize: 20, fontWeight: 700, color: '#38bdf8', fontFamily: 'monospace' }}>#{selectedSeries.next_number}</span>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: 11, color: '#94a3b8', display: 'block', fontWeight: 600 }}>Total Issued / Remaining</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: '#cbd5e1' }}>
                  {selectedSeries.issued_count} issued / {selectedSeries.remaining_count} remaining
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              {canEdit && (selectedSeries.status === 'DRAFT' || selectedSeries.status === 'ACTIVE') && (
                <button
                  onClick={() => {
                    const series = selectedSeries;
                    setSelectedSeries(null);
                    handleOpenEdit(series);
                  }}
                  style={editBtnStyle}
                >
                  Edit Series
                </button>
              )}
              <button onClick={() => setSelectedSeries(null)} style={primaryBtnStyle}>
                Close Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Series Modal */}
      {editingSeries && (
        <div style={modalOverlayStyle}>
          <div style={modalContainerStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: '#f8fafc' }}>
                Edit {editingSeries.status} Invoice Series
              </h2>
              <span style={getStatusBadgeStyle(editingSeries.status)}>
                {editingSeries.status}
              </span>
            </div>

            {formError && (
              <div style={{ background: '#7f1d1d', border: '1px solid #f87171', color: '#fecaca', padding: '10px 14px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
                <strong>Error:</strong> {formError}
              </div>
            )}

            <form onSubmit={handleSaveEdit}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={labelStyle}>
                    Branch Code {editingSeries.status !== 'DRAFT' && '(Locked)'}
                  </label>
                  <input
                    type="text"
                    value={editForm.branchCode}
                    onChange={(e) => setEditForm({ ...editForm, branchCode: e.target.value })}
                    style={editingSeries.status === 'DRAFT' ? modalInputStyle : lockedInputStyle}
                    disabled={editingSeries.status !== 'DRAFT'}
                    required
                  />
                </div>
                <div>
                  <label style={labelStyle}>Document Type (Locked)</label>
                  <input
                    type="text"
                    value={editForm.documentType}
                    readOnly
                    disabled
                    style={lockedInputStyle}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={labelStyle}>Permit Type (Locked)</label>
                  <input
                    type="text"
                    value={editForm.permitType}
                    readOnly
                    disabled
                    style={lockedInputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>
                    Permit Reference {editingSeries.status !== 'DRAFT' && '(Locked)'}
                  </label>
                  <input
                    type="text"
                    value={editForm.permitReference}
                    onChange={(e) => setEditForm({ ...editForm, permitReference: e.target.value })}
                    style={editingSeries.status === 'DRAFT' ? modalInputStyle : lockedInputStyle}
                    disabled={editingSeries.status !== 'DRAFT'}
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14, marginBottom: 20 }}>
                <div>
                  <label style={labelStyle}>Series Prefix</label>
                  <input
                    type="text"
                    value={editForm.seriesPrefix}
                    onChange={(e) => setEditForm({ ...editForm, seriesPrefix: e.target.value })}
                    style={modalInputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>
                    Range Start {editingSeries.status !== 'DRAFT' && '(Locked)'}
                  </label>
                  <input
                    type="number"
                    value={editForm.rangeStart}
                    onChange={(e) => setEditForm({ ...editForm, rangeStart: e.target.value === '' ? '' : Number(e.target.value) })}
                    style={editingSeries.status === 'DRAFT' ? modalInputStyle : lockedInputStyle}
                    disabled={editingSeries.status !== 'DRAFT'}
                    required
                    min={1}
                  />
                </div>
                <div>
                  <label style={labelStyle}>
                    Range End {editingSeries.status !== 'DRAFT' && '(Locked)'}
                  </label>
                  <input
                    type="number"
                    value={editForm.rangeEnd}
                    onChange={(e) => setEditForm({ ...editForm, rangeEnd: e.target.value === '' ? '' : Number(e.target.value) })}
                    style={editingSeries.status === 'DRAFT' ? modalInputStyle : lockedInputStyle}
                    disabled={editingSeries.status !== 'DRAFT'}
                    required
                    min={editForm.rangeStart !== '' ? Number(editForm.rangeStart) + 1 : 1}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setEditingSeries(null)}
                  style={secondaryBtnStyle}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={primaryBtnStyle}
                >
                  {submitting ? 'Saving Changes...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal for Creating New Series */}
      {showCreateModal && (
        <div style={modalOverlayStyle}>
          <div style={modalContainerStyle}>
            <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 6px 0', color: '#f8fafc' }}>
              Configure New Invoice Series
            </h2>
            <p style={{ color: '#94a3b8', fontSize: 13, margin: '0 0 20px 0', lineHeight: 1.4 }}>
              <strong>BIR Compliance Rule:</strong> Sequence ranges for the same Branch & Document Type must not overlap.
            </p>

            {formError && (
              <div style={{ background: '#7f1d1d', border: '1px solid #f87171', color: '#fecaca', padding: '10px 14px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
                <strong>Error:</strong> {formError}
              </div>
            )}

            <form onSubmit={handleCreateSeries}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={labelStyle}>Branch Code <span style={{ color: '#ef4444' }}>*</span></label>
                  <input
                    type="text"
                    value={form.branchCode}
                    onChange={(e) => setForm({ ...form, branchCode: e.target.value })}
                    style={modalInputStyle}
                    required
                  />
                </div>
                <div>
                  <label style={labelStyle}>Document Type <span style={{ color: '#ef4444' }}>*</span></label>
                  <select
                    value={form.documentType}
                    onChange={(e) => setForm({ ...form, documentType: e.target.value })}
                    style={modalInputStyle}
                  >
                    <option value="SALES_INVOICE">SALES_INVOICE (Sales Invoice)</option>
                    <option value="SERVICE_INVOICE">SERVICE_INVOICE (Service Invoice)</option>
                    <option value="CASH_INVOICE">CASH_INVOICE (Cash Invoice)</option>
                    <option value="CHARGE_INVOICE">CHARGE_INVOICE (Charge Invoice)</option>
                    <option value="CREDIT_MEMO">CREDIT_MEMO (Credit Memo)</option>
                    <option value="DEBIT_MEMO">DEBIT_MEMO (Debit Memo)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={labelStyle}>Permit Type <span style={{ color: '#ef4444' }}>*</span></label>
                  <select
                    value={form.permitType}
                    onChange={(e) => setForm({ ...form, permitType: e.target.value })}
                    style={modalInputStyle}
                  >
                    <option value="ATP">ATP (Authority To Print)</option>
                    <option value="PTU">PTU (Permit To Use)</option>
                    <option value="CAS">CAS (Computerized Accounting System)</option>
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Permit Reference Number <span style={{ color: '#ef4444' }}>*</span></label>
                  <input
                    type="text"
                    value={form.permitReference}
                    onChange={(e) => setForm({ ...form, permitReference: e.target.value })}
                    style={modalInputStyle}
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14, marginBottom: 20 }}>
                <div>
                  <label style={labelStyle}>Series Prefix</label>
                  <input
                    type="text"
                    value={form.seriesPrefix}
                    onChange={(e) => setForm({ ...form, seriesPrefix: e.target.value })}
                    style={modalInputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Range Start <span style={{ color: '#ef4444' }}>*</span></label>
                  <input
                    type="number"
                    value={form.rangeStart}
                    onChange={(e) => setForm({ ...form, rangeStart: e.target.value === '' ? '' : Number(e.target.value) })}
                    style={modalInputStyle}
                    required
                    min={1}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Range End <span style={{ color: '#ef4444' }}>*</span></label>
                  <input
                    type="number"
                    value={form.rangeEnd}
                    onChange={(e) => setForm({ ...form, rangeEnd: e.target.value === '' ? '' : Number(e.target.value) })}
                    style={modalInputStyle}
                    required
                    min={form.rangeStart !== '' ? Number(form.rangeStart) + 1 : 1}
                  />
                </div>
              </div>

              {/* Range Capacity Preview */}
              <div style={{ background: '#0f172a', padding: '10px 14px', borderRadius: 6, marginBottom: 20, fontSize: 13, color: '#94a3b8', display: 'flex', justifyContent: 'space-between' }}>
                <span>Total Register Capacity:</span>
                <strong style={{ color: '#38bdf8' }}>
                  {form.rangeStart !== '' && form.rangeEnd !== '' && (Number(form.rangeEnd) - Number(form.rangeStart) + 1) > 0
                    ? (Number(form.rangeEnd) - Number(form.rangeStart) + 1).toLocaleString()
                    : 0} sequence numbers
                </strong>
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateModal(false);
                    setFormError(null);
                  }}
                  style={secondaryBtnStyle}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={primaryBtnStyle}
                >
                  {submitting ? 'Creating Series...' : 'Create Invoice Series'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// Styled Utilities & Components
const cardContainerStyle: React.CSSProperties = {
  background: '#1e293b',
  border: '1px solid #334155',
  borderRadius: 8,
  padding: 24,
};

const statCardStyle: React.CSSProperties = {
  background: '#1e293b',
  border: '1px solid #334155',
  borderRadius: 8,
  padding: '16px 20px',
};

const compactInputStyle: React.CSSProperties = {
  background: '#0f172a',
  border: 'none',
  color: '#38bdf8',
  fontWeight: 700,
  fontSize: 13,
  width: 120,
  outline: 'none',
};

const modalOverlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0, 0, 0, 0.75)',
  backdropFilter: 'blur(4px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 100,
  padding: 16,
};

const modalContainerStyle: React.CSSProperties = {
  background: '#1e293b',
  border: '1px solid #334155',
  borderRadius: 10,
  padding: 24,
  width: '100%',
  maxWidth: 580,
  boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)',
};

const modalInputStyle: React.CSSProperties = {
  width: '100%',
  background: '#0f172a',
  border: '1px solid #334155',
  color: '#f8fafc',
  padding: '8px 12px',
  borderRadius: 6,
  fontSize: 13,
  boxSizing: 'border-box',
  outline: 'none',
};

const lockedInputStyle: React.CSSProperties = {
  width: '100%',
  background: '#0f172a',
  border: '1px solid #334155',
  color: '#94a3b8',
  padding: '8px 12px',
  borderRadius: 6,
  fontSize: 13,
  boxSizing: 'border-box',
  cursor: 'not-allowed',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12,
  fontWeight: 600,
  color: '#94a3b8',
  marginBottom: 4,
};

const primaryBtnStyle: React.CSSProperties = {
  background: '#2563eb',
  color: '#ffffff',
  border: 'none',
  padding: '8px 16px',
  borderRadius: 6,
  fontWeight: 600,
  fontSize: 13,
  cursor: 'pointer',
};

const secondaryBtnStyle: React.CSSProperties = {
  background: '#334155',
  color: '#f8fafc',
  border: 'none',
  padding: '8px 16px',
  borderRadius: 6,
  fontWeight: 600,
  fontSize: 13,
  cursor: 'pointer',
};

const editBtnStyle: React.CSSProperties = {
  background: '#0284c7',
  color: '#ffffff',
  border: 'none',
  padding: '6px 12px',
  borderRadius: 4,
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const activateBtnStyle: React.CSSProperties = {
  background: '#059669',
  color: '#ffffff',
  border: 'none',
  padding: '6px 12px',
  borderRadius: 4,
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const lockBtnStyle: React.CSSProperties = {
  background: '#d97706',
  color: '#ffffff',
  border: 'none',
  padding: '6px 12px',
  borderRadius: 4,
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const cancelBtnStyle: React.CSSProperties = {
  background: '#dc2626',
  color: '#ffffff',
  border: 'none',
  padding: '6px 12px',
  borderRadius: 4,
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const deleteBtnStyle: React.CSSProperties = {
  background: '#991b1b',
  color: '#ffffff',
  border: 'none',
  padding: '6px 12px',
  borderRadius: 4,
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const unlockBtnStyle: React.CSSProperties = {
  background: '#16a34a',
  color: '#ffffff',
  border: 'none',
  padding: '6px 12px',
  borderRadius: 4,
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

function getStatusBadgeStyle(status: string): React.CSSProperties {
  const base: React.CSSProperties = {
    padding: '3px 8px',
    borderRadius: 4,
    fontSize: 11,
    fontWeight: 700,
    display: 'inline-block',
    letterSpacing: '0.05em',
  };
  switch (status) {
    case 'ACTIVE':
      return { ...base, background: '#064e3b', color: '#34d399', border: '1px solid #059669' };
    case 'DRAFT':
      return { ...base, background: '#1e293b', color: '#94a3b8', border: '1px solid #475569' };
    case 'LOCKED':
      return { ...base, background: '#7f1d1d', color: '#fca5a5', border: '1px solid #dc2626' };
    case 'EXHAUSTED':
      return { ...base, background: '#78350f', color: '#fde047', border: '1px solid #d97706' };
    case 'CANCELLED':
      return { ...base, background: '#334155', color: '#94a3b8' };
    default:
      return base;
  }
}
