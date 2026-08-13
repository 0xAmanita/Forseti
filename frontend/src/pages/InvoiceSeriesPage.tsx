import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';
import { useRBAC } from '../hooks/useRBAC';
import ConfirmDialog from '../components/ConfirmDialog';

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
  const { canManageInvoiceSeries } = useRBAC();
  const canEdit = canManageInvoiceSeries;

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
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Form States
  const [form, setForm] = useState<SeriesFormState>(initialFormState);
  const [editForm, setEditForm] = useState<SeriesFormState>(initialFormState);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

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
        try {
          const res = await api.getActiveProfile();
          if (res.success && res.data) {
            setCompanyId(res.data.profileId);
            setCompanyName(res.data.registeredName || '');
            localStorage.setItem('sellerProfileId', res.data.profileId);
          } else {
            setCompanyId('COMP01');
          }
        } catch {
          setCompanyId('COMP01');
        }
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
      setConfirmState({
        title: 'Cancel Invoice Series',
        message: `Are you sure you want to cancel this invoice series (${item.series_prefix || item.document_type})? Cancelled registers cannot issue further numbers.`,
        confirmLabel: 'Cancel Series',
        danger: true,
        onConfirm: async () => {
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
        },
      });
      return;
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

    const confirmUnlock = () => {
      setConfirmState({
        title: 'Unlock Invoice Series',
        message: `Are you sure you want to unlock this invoice series (${item.series_prefix || item.document_type}) back to ACTIVE?`,
        confirmLabel: 'Unlock Series',
        onConfirm: async () => {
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
        },
      });
    };
    confirmUnlock();
  };

  // Handle Deleting DRAFT / CANCELLED Series (only allowed if 0 invoices issued)
  const handleDeleteDraft = async (item: InvoiceSeriesItem) => {
    const isUnused = (item.issued_count || 0) === 0 && item.next_number <= item.range_start;
    if (!isUnused || (item.status !== 'DRAFT' && item.status !== 'CANCELLED')) {
      setError('Only DRAFT or CANCELLED series registers with zero issued invoices can be deleted.');
      return;
    }

    setConfirmState({
      title: 'Delete Invoice Series',
      message: `Are you sure you want to permanently delete this ${item.status} invoice series (${item.series_prefix || item.document_type})? This action cannot be undone.`,
      confirmLabel: 'Delete Series',
      danger: true,
      onConfirm: async () => {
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
      },
    });
  };

  // Compute Summary Statistics
  const activeCount = seriesList.filter((s) => s.status === 'ACTIVE').length;
  const totalIssued = seriesList.reduce((acc, s) => acc + (s.issued_count || 0), 0);
  const totalRemaining = seriesList.reduce((acc, s) => acc + (s.remaining_count || 0), 0);

  return (
    <div className="max-w-[1100px] mx-auto text-slate-50 pb-10">
      {/* Header Banner */}
      <div className="flex justify-between items-start mb-6 gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <h1 className="text-2xl font-bold m-0 text-slate-50 tracking-[-0.02em]">
              BIR Invoice Series Register
            </h1>
          </div>
          <p className="text-slate-400 m-0 text-sm">
            Manage official BIR Authority to Print (ATP) / PTU / CAS invoice sequence registers with atomic lock counters.
          </p>
          {companyName && (
            <div className="text-sky-400 text-[13px] font-semibold mt-1.5">
              Company: {companyName}
            </div>
          )}
        </div>

        <div className="flex gap-3 items-center">
          <Button variant="secondary" onClick={fetchSeries}>
            Refresh
          </Button>
          {canEdit && (
            <Button variant="primary" onClick={() => setShowCreateModal(true)}>
              + Create Series
            </Button>
          )}
        </div>
      </div>

      {/* Analytics KPI Stat Cards */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4 mb-6">
        <div className={statCardStyle}>
          <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
            Active Registers
          </span>
          <div className="text-[26px] font-bold text-emerald-400 mt-1">
            {activeCount} <span className="text-[13px] text-slate-500 font-normal">/ {seriesList.length} total</span>
          </div>
        </div>

        <div className={statCardStyle}>
          <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
            Total Invoices Issued
          </span>
          <div className="text-[26px] font-bold text-sky-400 mt-1">
            {totalIssued.toLocaleString()}
          </div>
        </div>

        <div className={statCardStyle}>
          <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
            Total Remaining Capacity
          </span>
          <div className="text-[26px] font-bold text-amber-400 mt-1">
            {totalRemaining.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Alert Notifications */}
      {error && (
        <div className="bg-[#451a03] border border-amber-500 text-amber-100 px-4 py-3 rounded-md mb-5 text-[13px]">
          <strong>Error:</strong> {error}
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-900 border border-emerald-400 text-emerald-200 px-4 py-3 rounded-md mb-5 text-[13px]">
          <strong>Success:</strong> {successMsg}
        </div>
      )}

      {/* Main Table Container */}
      {loading ? (
        <div className={cardContainerStyle}>
          <div className="text-slate-400 py-10 text-center text-sm">
            Loading invoice series registers...
          </div>
        </div>
      ) : seriesList.length === 0 ? (
        <div className={`${cardContainerStyle} text-center p-12`}>
          <h3 className="text-lg font-bold mb-2 text-slate-50">
            No Invoice Series Registers Found
          </h3>
          <p className="text-slate-400 text-sm mb-5 max-w-[460px] mx-auto">
            There are no active or draft invoice sequence registers configured for Company ID: <strong>{companyId}</strong>.
          </p>
          {canEdit && (
            <Button variant="primary" onClick={() => setShowCreateModal(true)}>
              + Configure First Invoice Series
            </Button>
          )}
        </div>
      ) : (
        <div className="bg-slate-900 rounded-lg border border-slate-700 overflow-hidden">
          <table className="w-full border-collapse text-[13px] text-left">
            <thead>
              <tr className="bg-slate-950 text-slate-400 border-b border-slate-700">
                <th className="px-4 py-3">Series / Document Type</th>
                <th className="px-4 py-3">Permit Reference</th>
                <th className="px-4 py-3">Branch</th>
                <th className="px-4 py-3">Sequence Range</th>
                <th className="px-4 py-3">Usage Progress</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {seriesList.map((item) => {
                const totalRange = item.range_end - item.range_start + 1;
                const usagePercent = Math.min(100, Math.round(((item.issued_count || 0) / totalRange) * 100));
                const isFirstIssued = item.issued_count > 0 || item.next_number > item.range_start || item.status !== 'DRAFT';

                return (
                  <tr key={item.id} className="border-b border-slate-700">
                    <td className="px-4 py-3.5">
                      <div className="font-bold text-slate-50 text-sm">
                        {item.series_prefix ? `${item.series_prefix} - ` : ''}{item.document_type}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                        ID: {item.id.slice(0, 8)}...
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-slate-300">
                      <span className="text-[11px] bg-slate-700 text-blue-300 px-1.5 py-0.5 rounded mr-1.5 font-semibold">
                        {item.permit_type}
                      </span>
                      {item.permit_reference}
                    </td>
                    <td className="px-4 py-3.5 text-slate-300 font-semibold">
                      {item.branch_code}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-50">
                        {item.range_start.toLocaleString()} – {item.range_end.toLocaleString()}
                      </div>
                      {isFirstIssued ? (
                        <div className="text-[11px] text-amber-500 font-semibold mt-0.5">
                          Range Locked
                        </div>
                      ) : (
                        <div className="text-[11px] text-emerald-400 font-semibold mt-0.5">
                          Editable Range (Draft)
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-sky-400 font-bold">Next: #{item.next_number}</span>
                        <span className="text-slate-400">{usagePercent}% used</span>
                      </div>
                      <div className="w-full bg-slate-950 rounded h-1.5 overflow-hidden">
                        <div
                          style={{ width: `${usagePercent}%` }}
                          className={`h-full transition-[width] duration-300 ${usagePercent > 90 ? 'bg-red-500' : usagePercent > 50 ? 'bg-amber-500' : 'bg-sky-400'}`}
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        Issued: {item.issued_count} | Remaining: {item.remaining_count}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={getStatusBadgeStyle(item.status)}>
                        {item.status}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="flex gap-1.5 justify-end flex-wrap">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setSelectedSeries(item)}
                        >
                          Details
                        </Button>

                        {canEdit && (item.status === 'DRAFT' || item.status === 'ACTIVE') && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleOpenEdit(item)}
                          >
                            Edit
                          </Button>
                        )}

                        {canEdit && item.status === 'DRAFT' && (
                          <Button
                            variant="success"
                            size="sm"
                            onClick={() => handleUpdateStatus(item, 'ACTIVE')}
                          >
                            Activate
                          </Button>
                        )}

                        {canEdit && item.status === 'ACTIVE' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleUpdateStatus(item, 'LOCKED')}
                          >
                            Lock
                          </Button>
                        )}

                        {canEdit && item.status === 'LOCKED' && (
                          <Button
                            variant="success"
                            size="sm"
                            onClick={() => handleUnlockSeries(item)}
                          >
                            Unlock
                          </Button>
                        )}

                        {canEdit && (item.status === 'DRAFT' || item.status === 'ACTIVE') && (
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => handleUpdateStatus(item, 'CANCELLED')}
                          >
                            Cancel
                          </Button>
                        )}

                        {canEdit && (item.status === 'DRAFT' || (item.status === 'CANCELLED' && (item.issued_count || 0) === 0)) && (
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => handleDeleteDraft(item)}
                          >
                            Delete
                          </Button>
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
        <div className={modalOverlayStyle}>
          <div className={modalContainerStyle}>
            <div className="flex justify-between items-start mb-4">
              <div>
                <h2 className="text-lg font-bold mb-1 text-slate-50">
                  Series Details & BIR Range Lock Status
                </h2>
                <p className="text-slate-400 text-xs m-0 font-mono">
                  ID: {selectedSeries.id}
                </p>
              </div>
              <span className={getStatusBadgeStyle(selectedSeries.status)}>
                {selectedSeries.status}
              </span>
            </div>

            {(selectedSeries.issued_count > 0 || selectedSeries.next_number > selectedSeries.range_start || selectedSeries.status !== 'DRAFT') ? (
              <div className="bg-[#451a03] border border-amber-500 text-amber-100 px-3.5 py-3 rounded-md mb-5 text-[13px]">
                <strong>Range Fields Locked (BIR Regulations):</strong> This invoice series has issued {selectedSeries.issued_count} invoice(s). Sequence range start, range end, branch code, and permit references are locked against modification.
              </div>
            ) : (
              <div className="bg-emerald-900 border border-emerald-400 text-emerald-200 px-3.5 py-3 rounded-md mb-5 text-[13px]">
                <strong>Editable Register (DRAFT Status):</strong> Range Start, Range End, Series Prefix, and Permit Reference can be edited prior to activation.
              </div>
            )}

            <div className="grid grid-cols-2 gap-3.5 mb-3.5">
              <div>
                <label className={labelStyle}>Branch Code (Locked)</label>
                <input type="text" value={selectedSeries.branch_code} readOnly disabled className={lockedInputStyle} />
              </div>
              <div>
                <label className={labelStyle}>Document Type (Locked)</label>
                <input type="text" value={selectedSeries.document_type} readOnly disabled className={lockedInputStyle} />
              </div>
            </div>

            <div className="grid grid-cols-[1fr_2fr] gap-3.5 mb-3.5">
              <div>
                <label className={labelStyle}>Permit Type (Locked)</label>
                <input type="text" value={selectedSeries.permit_type} readOnly disabled className={lockedInputStyle} />
              </div>
              <div>
                <label className={labelStyle}>Permit Reference (Locked)</label>
                <input type="text" value={selectedSeries.permit_reference} readOnly disabled className={lockedInputStyle} />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3.5 mb-5">
              <div>
                <label className={labelStyle}>Series Prefix</label>
                <input type="text" value={selectedSeries.series_prefix || '-'} readOnly disabled className={lockedInputStyle} />
              </div>
              <div>
                <label className={labelStyle}>Range Start (Locked)</label>
                <input type="text" value={selectedSeries.range_start} readOnly disabled className={lockedInputStyle} />
              </div>
              <div>
                <label className={labelStyle}>Range End (Locked)</label>
                <input type="text" value={selectedSeries.range_end} readOnly disabled className={lockedInputStyle} />
              </div>
            </div>

            <div className="bg-slate-950 border border-slate-700 p-3.5 rounded-md mb-5 flex justify-between items-center">
              <div>
                <span className="text-[11px] text-slate-400 block font-semibold">Next Available Number</span>
                <span className="text-xl font-bold text-sky-400 font-mono">#{selectedSeries.next_number}</span>
              </div>
              <div className="text-right">
                <span className="text-[11px] text-slate-400 block font-semibold">Total Issued / Remaining</span>
                <span className="text-[13px] font-semibold text-slate-300">
                  {selectedSeries.issued_count} issued / {selectedSeries.remaining_count} remaining
                </span>
              </div>
            </div>

            <div className="flex gap-2.5 justify-end">
              {canEdit && (selectedSeries.status === 'DRAFT' || selectedSeries.status === 'ACTIVE') && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    const series = selectedSeries;
                    setSelectedSeries(null);
                    handleOpenEdit(series);
                  }}
                >
                  Edit Series
                </Button>
              )}
              <Button variant="secondary" onClick={() => setSelectedSeries(null)}>
                Close Details
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Series Modal */}
      {editingSeries && (
        <div className={modalOverlayStyle}>
          <div className={modalContainerStyle}>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold m-0 text-slate-50">
                Edit {editingSeries.status} Invoice Series
              </h2>
              <span className={getStatusBadgeStyle(editingSeries.status)}>
                {editingSeries.status}
              </span>
            </div>

            {formError && (
              <div className="bg-red-900 border border-red-400 text-red-100 px-3.5 py-2.5 rounded-md mb-4 text-[13px]">
                <strong>Error:</strong> {formError}
              </div>
            )}

            <form onSubmit={handleSaveEdit}>
              <div className="grid grid-cols-2 gap-3.5 mb-3.5">
                <div>
                  <label className={labelStyle}>
                    Branch Code {editingSeries.status !== 'DRAFT' && '(Locked)'}
                  </label>
                  <input
                    type="text"
                    value={editForm.branchCode}
                    onChange={(e) => setEditForm({ ...editForm, branchCode: e.target.value })}
                    className={editingSeries.status === 'DRAFT' ? modalInputStyle : lockedInputStyle}
                    disabled={editingSeries.status !== 'DRAFT'}
                    required
                  />
                </div>
                <div>
                  <label className={labelStyle}>Document Type (Locked)</label>
                  <input
                    type="text"
                    value={editForm.documentType}
                    readOnly
                    disabled
                    className={lockedInputStyle}
                  />
                </div>
              </div>

              <div className="grid grid-cols-[1fr_2fr] gap-3.5 mb-3.5">
                <div>
                  <label className={labelStyle}>Permit Type (Locked)</label>
                  <input
                    type="text"
                    value={editForm.permitType}
                    readOnly
                    disabled
                    className={lockedInputStyle}
                  />
                </div>
                <div>
                  <label className={labelStyle}>
                    Permit Reference {editingSeries.status !== 'DRAFT' && '(Locked)'}
                  </label>
                  <input
                    type="text"
                    value={editForm.permitReference}
                    onChange={(e) => setEditForm({ ...editForm, permitReference: e.target.value })}
                    className={editingSeries.status === 'DRAFT' ? modalInputStyle : lockedInputStyle}
                    disabled={editingSeries.status !== 'DRAFT'}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3.5 mb-5">
                <div>
                  <label className={labelStyle}>Series Prefix</label>
                  <input
                    type="text"
                    value={editForm.seriesPrefix}
                    onChange={(e) => setEditForm({ ...editForm, seriesPrefix: e.target.value })}
                    className={modalInputStyle}
                  />
                </div>
                <div>
                  <label className={labelStyle}>
                    Range Start {editingSeries.status !== 'DRAFT' && '(Locked)'}
                  </label>
                  <input
                    type="number"
                    value={editForm.rangeStart}
                    onChange={(e) => setEditForm({ ...editForm, rangeStart: e.target.value === '' ? '' : Number(e.target.value) })}
                    className={editingSeries.status === 'DRAFT' ? modalInputStyle : lockedInputStyle}
                    disabled={editingSeries.status !== 'DRAFT'}
                    required
                    min={1}
                  />
                </div>
                <div>
                  <label className={labelStyle}>
                    Range End {editingSeries.status !== 'DRAFT' && '(Locked)'}
                  </label>
                  <input
                    type="number"
                    value={editForm.rangeEnd}
                    onChange={(e) => setEditForm({ ...editForm, rangeEnd: e.target.value === '' ? '' : Number(e.target.value) })}
                    className={editingSeries.status === 'DRAFT' ? modalInputStyle : lockedInputStyle}
                    disabled={editingSeries.status !== 'DRAFT'}
                    required
                    min={editForm.rangeStart !== '' ? Number(editForm.rangeStart) + 1 : 1}
                  />
                </div>
              </div>

              <div className="flex gap-2.5 justify-end">
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => setEditingSeries(null)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? 'Saving Changes...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal for Creating New Series */}
      {showCreateModal && (
        <div className={modalOverlayStyle}>
          <div className={modalContainerStyle}>
            <h2 className="text-xl font-bold mb-1.5 text-slate-50">
              Configure New Invoice Series
            </h2>
            <p className="text-slate-400 text-[13px] mb-5 leading-[1.4]">
              <strong>BIR Compliance Rule:</strong> Sequence ranges for the same Branch & Document Type must not overlap.
            </p>

            {formError && (
              <div className="bg-red-900 border border-red-400 text-red-100 px-3.5 py-2.5 rounded-md mb-4 text-[13px]">
                <strong>Error:</strong> {formError}
              </div>
            )}

            <form onSubmit={handleCreateSeries}>
              <div className="grid grid-cols-2 gap-3.5 mb-3.5">
                <div>
                  <label className={labelStyle}>Branch Code <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={form.branchCode}
                    onChange={(e) => setForm({ ...form, branchCode: e.target.value })}
                    className={modalInputStyle}
                    required
                  />
                </div>
                <div>
                  <label className={labelStyle}>Document Type <span className="text-red-500">*</span></label>
                  <select
                    value={form.documentType}
                    onChange={(e) => setForm({ ...form, documentType: e.target.value })}
                    className={modalInputStyle}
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

              <div className="grid grid-cols-[1fr_2fr] gap-3.5 mb-3.5">
                <div>
                  <label className={labelStyle}>Permit Type <span className="text-red-500">*</span></label>
                  <select
                    value={form.permitType}
                    onChange={(e) => setForm({ ...form, permitType: e.target.value })}
                    className={modalInputStyle}
                  >
                    <option value="ATP">ATP (Authority To Print)</option>
                    <option value="PTU">PTU (Permit To Use)</option>
                    <option value="CAS">CAS (Computerized Accounting System)</option>
                  </select>
                </div>
                <div>
                  <label className={labelStyle}>Permit Reference Number <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={form.permitReference}
                    onChange={(e) => setForm({ ...form, permitReference: e.target.value })}
                    className={modalInputStyle}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3.5 mb-5">
                <div>
                  <label className={labelStyle}>Series Prefix</label>
                  <input
                    type="text"
                    value={form.seriesPrefix}
                    onChange={(e) => setForm({ ...form, seriesPrefix: e.target.value })}
                    className={modalInputStyle}
                  />
                </div>
                <div>
                  <label className={labelStyle}>Range Start <span className="text-red-500">*</span></label>
                  <input
                    type="number"
                    value={form.rangeStart}
                    onChange={(e) => setForm({ ...form, rangeStart: e.target.value === '' ? '' : Number(e.target.value) })}
                    className={modalInputStyle}
                    required
                    min={1}
                  />
                </div>
                <div>
                  <label className={labelStyle}>Range End <span className="text-red-500">*</span></label>
                  <input
                    type="number"
                    value={form.rangeEnd}
                    onChange={(e) => setForm({ ...form, rangeEnd: e.target.value === '' ? '' : Number(e.target.value) })}
                    className={modalInputStyle}
                    required
                    min={form.rangeStart !== '' ? Number(form.rangeStart) + 1 : 1}
                  />
                </div>
              </div>

              {/* Range Capacity Preview */}
              <div className="bg-slate-950 px-3.5 py-2.5 rounded-md mb-5 text-[13px] text-slate-400 flex justify-between">
                <span>Total Register Capacity:</span>
                <strong className="text-sky-400">
                  {form.rangeStart !== '' && form.rangeEnd !== '' && (Number(form.rangeEnd) - Number(form.rangeStart) + 1) > 0
                    ? (Number(form.rangeEnd) - Number(form.rangeStart) + 1).toLocaleString()
                    : 0} sequence numbers
                </strong>
              </div>

              <div className="flex gap-2.5 justify-end">
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => {
                    setShowCreateModal(false);
                    setFormError(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? 'Creating Series...' : 'Create Invoice Series'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmState && (
        <ConfirmDialog
          open
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          danger={confirmState.danger}
          onConfirm={() => confirmState.onConfirm().finally(() => setConfirmState(null))}
          onClose={() => setConfirmState(null)}
        />
      )}
    </div>
  );
}

// Styled Utilities & Components
const cardContainerStyle = 'bg-slate-900 border border-slate-700 rounded-lg p-6';

const statCardStyle = 'bg-slate-900 border border-slate-700 rounded-lg px-5 py-4';

const modalOverlayStyle = 'fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-[100] p-4';

const modalContainerStyle = 'bg-slate-900 border border-slate-700 rounded-[10px] p-6 w-full max-w-[580px] shadow-[0_20px_25px_-5px_rgba(0,0,0,0.5)]';

const modalInputStyle = 'w-full bg-slate-950 border border-slate-700 text-slate-50 px-3 py-2 rounded-md text-[13px] box-border outline-none';

const lockedInputStyle = 'w-full bg-slate-950 border border-slate-700 text-slate-400 px-3 py-2 rounded-md text-[13px] box-border cursor-not-allowed';

const labelStyle = 'block text-xs font-semibold text-slate-400 mb-1';

function getStatusBadgeStyle(status: string): string {
  const base = 'py-[3px] px-2 rounded text-[11px] font-bold inline-block tracking-wider';
  switch (status) {
    case 'ACTIVE':
      return `${base} bg-emerald-900 text-emerald-400 border border-emerald-600`;
    case 'DRAFT':
      return `${base} bg-slate-900 text-slate-400 border border-slate-600`;
    case 'LOCKED':
      return `${base} bg-red-900 text-red-300 border border-red-600`;
    case 'EXHAUSTED':
      return `${base} bg-amber-900 text-yellow-300 border border-amber-600`;
    case 'CANCELLED':
      return `${base} bg-slate-700 text-slate-400`;
    default:
      return base;
  }
}
