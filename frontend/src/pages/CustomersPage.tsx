import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';
import { useAuth } from '../contexts/AuthHook';
import type { CustomerItem } from '../components/CustomerAutocomplete';

interface CustomerFormState {
  customerName: string;
  tin: string;
  registeredAddress: string;
  businessStyle: string;
  contactPerson: string;
  email: string;
  phone: string;
}

const initialFormState: CustomerFormState = {
  customerName: '',
  tin: '',
  registeredAddress: '',
  businessStyle: '',
  contactPerson: '',
  email: '',
  phone: '',
};

export default function CustomersPage() {
  const { user } = useAuth();
  const [customers, setCustomers] = useState<CustomerItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [missingTinOnly, setMissingTinOnly] = useState<boolean>(false);

  // Modal States
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerItem | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerItem | null>(null);

  // Form States
  const [form, setForm] = useState<CustomerFormState>(initialFormState);
  const [editForm, setEditForm] = useState<CustomerFormState>(initialFormState);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  // Role Permissions
  const canEdit = user?.role === 'Admin' || user?.role === 'Accountant' || user?.role === 'Encoder' || !user?.role;

  // Fetch Customers from deployed AWS backend microservice
  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listCustomers({
        search: searchTerm.trim() || undefined,
        missingTin: missingTinOnly ? true : undefined,
        limit: 50,
      });

      if (res.success && res.data) {
        setCustomers(res.data.items || []);
      } else {
        const errMsg = res.error || res.message || 'Failed to load customers';
        setError(errMsg);
      }
    } catch (err: any) {
      setError(err.message || 'Error connecting to deployed customer backend microservice');
    } finally {
      setLoading(false);
    }
  }, [searchTerm, missingTinOnly]);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  // Validate TIN according to AGENTS.md TIN Standards (9 to 14 numeric digits)
  const validateTinFormat = (rawTin: string): string | null => {
    const trimmed = rawTin.trim();
    if (!trimmed) return null; // TIN is optional (will produce a Missing TIN badge)
    const normalized = trimmed.replace(/-/g, '');
    if (!/^\d+$/.test(normalized)) {
      return 'TIN must contain only numeric digits (with optional hyphens).';
    }
    if (normalized.length < 9 || normalized.length > 14) {
      return 'TIN must be between 9 and 14 numeric digits (e.g. 123-456-789-000).';
    }
    return null;
  };

  // Handle Create Customer
  const handleCreateCustomer = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setError(null);
    setSuccessMsg(null);

    if (!form.customerName.trim()) {
      setFormError('Customer Name is required.');
      return;
    }

    const tinError = validateTinFormat(form.tin);
    if (tinError) {
      setFormError(tinError);
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createCustomer({
        customerName: form.customerName.trim(),
        tin: form.tin.trim() || undefined,
        registeredAddress: form.registeredAddress.trim() || undefined,
        businessStyle: form.businessStyle.trim() || undefined,
        contactPerson: form.contactPerson.trim() || undefined,
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
      });

      if (res.success) {
        setSuccessMsg(`Customer "${form.customerName.trim()}" created successfully.`);
        setShowCreateModal(false);
        setForm(initialFormState);
        fetchCustomers();
      } else {
        setFormError(res.error || 'Failed to create customer.');
      }
    } catch (err: any) {
      setFormError(err.message || 'Error creating customer.');
    } finally {
      setSubmitting(false);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (customer: CustomerItem) => {
    setEditingCustomer(customer);
    setEditForm({
      customerName: customer.customerName,
      tin: customer.tin || '',
      registeredAddress: customer.registeredAddress || '',
      businessStyle: customer.businessStyle || '',
      contactPerson: customer.contactPerson || '',
      email: customer.email || '',
      phone: customer.phone || '',
    });
    setFormError(null);
  };

  // Handle Save Edit with Optimistic Concurrency Control (If-Match)
  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;
    setFormError(null);
    setError(null);
    setSuccessMsg(null);

    if (!editForm.customerName.trim()) {
      setFormError('Customer Name is required.');
      return;
    }

    const tinError = validateTinFormat(editForm.tin);
    if (tinError) {
      setFormError(tinError);
      return;
    }

    setSubmitting(true);
    try {
      const patchData: Record<string, any> = {
        customerName: editForm.customerName.trim(),
        tin: editForm.tin.trim() ? editForm.tin.trim() : null, // null explicitly clears TIN
        registeredAddress: editForm.registeredAddress.trim() || undefined,
        businessStyle: editForm.businessStyle.trim() || undefined,
        contactPerson: editForm.contactPerson.trim() || undefined,
        email: editForm.email.trim() || undefined,
        phone: editForm.phone.trim() || undefined,
      };

      const res = await api.updateCustomer(editingCustomer.customerId, patchData, editingCustomer.version);

      if (res.success) {
        setSuccessMsg(`Customer "${editForm.customerName.trim()}" updated successfully.`);
        setEditingCustomer(null);
        fetchCustomers();
      } else {
        setFormError(res.error || 'Failed to update customer.');
      }
    } catch (err: any) {
      if (err.status === 409 || err.message?.includes('409') || err.code === 'CONFLICT') {
        setFormError('Conflict detected: This customer record was modified by another request. Please refresh and try again.');
      } else {
        setFormError(err.message || 'Error updating customer.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // KPI Calculations
  const totalCount = customers.length;
  const missingTinCount = customers.filter((c) => !c.tin || c.tin.trim() === '').length;
  const validTinCount = totalCount - missingTinCount;

  return (
    <div className="max-w-[1100px] mx-auto text-slate-50 pb-10">
      {/* Header Banner */}
      <div className="flex justify-between items-start mb-6 gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <h1 className="text-2xl font-bold m-0 text-slate-50 tracking-[-0.02em]">
              Customer Management
            </h1>
          </div>
          <p className="text-slate-400 m-0 text-sm">
            Manage B2B/B2C buyers, Tax Identification Numbers (TIN), business styles, and official tax addresses.
          </p>
        </div>

        {canEdit && (
          <Button variant="primary" onClick={() => setShowCreateModal(true)}>
            + Add Customer
          </Button>
        )}
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4 mb-6">
        <div className={statCardStyle}>
          <span className={statLabelStyle}>Total Registered Customers</span>
          <div className="text-[26px] font-bold text-sky-400 mt-1">
            {totalCount.toLocaleString()}
          </div>
        </div>

        <div className={statCardStyle}>
          <span className={statLabelStyle}>Missing TIN Records</span>
          <div className={`text-[26px] font-bold mt-1 ${missingTinCount > 0 ? 'text-amber-500' : 'text-emerald-400'}`}>
            {missingTinCount.toLocaleString()}
          </div>
        </div>

        <div className={statCardStyle}>
          <span className={statLabelStyle}>B2B Buyers with Valid TIN</span>
          <div className="text-[26px] font-bold text-emerald-400 mt-1">
            {validTinCount.toLocaleString()}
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

      {/* Controls & Search Toolbar */}
      <div className="bg-slate-900 border border-slate-700 rounded-lg p-4 mb-5 flex gap-4 items-center flex-wrap">
        <div className="flex-1 min-w-[260px]">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by customer name..."
            className={inputStyle}
          />
        </div>

        <label className="flex items-center gap-2 text-[13px] text-amber-100 cursor-pointer select-none bg-slate-700 px-3 py-2 rounded-md">
          <input
            type="checkbox"
            checked={missingTinOnly}
            onChange={(e) => setMissingTinOnly(e.target.checked)}
            className="cursor-pointer"
          />
          <strong>Missing TIN Only</strong>
        </label>

        <Button variant="secondary" onClick={fetchCustomers}>
          Refresh
        </Button>
      </div>

      {/* Main Table Container */}
      {loading ? (
        <div className={cardContainerStyle}>
          <div className="text-slate-400 py-10 text-center text-sm">
            Loading customer master directory...
          </div>
        </div>
      ) : customers.length === 0 ? (
        <div className={`${cardContainerStyle} text-center p-12`}>
          <h3 className="text-lg font-bold mb-2 text-slate-50">
            No Customers Found
          </h3>
          <p className="text-slate-400 text-sm mb-5 max-w-[460px] mx-auto">
            {missingTinOnly ? 'No customer records are currently missing a Tax Identification Number (TIN).' : 'No customers match your search criteria.'}
          </p>
          {canEdit && (
            <Button variant="primary" onClick={() => setShowCreateModal(true)}>
              + Register First Customer
            </Button>
          )}
        </div>
      ) : (
        <div className="bg-slate-900 rounded-lg border border-slate-700 overflow-hidden">
          <table className="w-full border-collapse text-[13px] text-left">
            <thead>
              <tr className="bg-slate-950 text-slate-400 border-b border-slate-700">
                <th className="px-4 py-3">Customer Name</th>
                <th className="px-4 py-3">TIN Status</th>
                <th className="px-4 py-3">Business Style</th>
                <th className="px-4 py-3">Contact & Phone</th>
                <th className="px-4 py-3">Registered Address</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((item) => {
                const isMissingTin = !item.tin || item.tin.trim() === '';

                return (
                  <tr key={item.customerId} className="border-b border-slate-700">
                    <td className="px-4 py-3.5">
                      <div className="font-bold text-slate-50 text-sm">
                        {item.customerName}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                        ID: {item.customerId.slice(0, 8)}...
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      {isMissingTin ? (
                        <span className={missingTinBadgeStyle}>
                          Missing TIN
                        </span>
                      ) : (
                        <span className={tinBadgeStyle}>
                          {item.tin}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-slate-300">
                      {item.businessStyle || '-'}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="text-slate-50 font-semibold">{item.contactPerson || '-'}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{item.phone || item.email || ''}</div>
                    </td>
                    <td className="px-4 py-3.5 text-slate-400 max-w-[220px] truncate">
                      {item.registeredAddress || '-'}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="flex gap-1.5 justify-end">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setSelectedCustomer(item)}
                        >
                          Details
                        </Button>
                        {canEdit && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleOpenEdit(item)}
                          >
                            Edit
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

      {/* Customer Details Modal */}
      {selectedCustomer && (
        <div className={modalOverlayStyle}>
          <div className={modalContainerStyle}>
            <div className="flex justify-between items-start mb-4">
              <div>
                <h2 className="text-lg font-bold mb-1 text-slate-50">
                  {selectedCustomer.customerName}
                </h2>
                <p className="text-slate-400 text-xs m-0 font-mono">
                  ID: {selectedCustomer.customerId}
                </p>
              </div>
              {!selectedCustomer.tin || selectedCustomer.tin.trim() === '' ? (
                <span className={missingTinBadgeStyle}>Missing TIN</span>
              ) : (
                <span className={tinBadgeStyle}>TIN: {selectedCustomer.tin}</span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3.5 mb-3.5">
              <div>
                <label className={labelStyle}>Business Style</label>
                <input type="text" value={selectedCustomer.businessStyle || '-'} readOnly disabled className={lockedInputStyle} />
              </div>
              <div>
                <label className={labelStyle}>Contact Person</label>
                <input type="text" value={selectedCustomer.contactPerson || '-'} readOnly disabled className={lockedInputStyle} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3.5 mb-3.5">
              <div>
                <label className={labelStyle}>Email Address</label>
                <input type="text" value={selectedCustomer.email || '-'} readOnly disabled className={lockedInputStyle} />
              </div>
              <div>
                <label className={labelStyle}>Phone Number</label>
                <input type="text" value={selectedCustomer.phone || '-'} readOnly disabled className={lockedInputStyle} />
              </div>
            </div>

            <div className="mb-5">
              <label className={labelStyle}>Registered Business Address</label>
              <textarea value={selectedCustomer.registeredAddress || '-'} readOnly disabled className={`${lockedInputStyle} h-[60px] resize-none`} />
            </div>

            <div className="flex gap-2.5 justify-end">
              {canEdit && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    const c = selectedCustomer;
                    setSelectedCustomer(null);
                    handleOpenEdit(c);
                  }}
                >
                  Edit Customer
                </Button>
              )}
              <Button variant="secondary" onClick={() => setSelectedCustomer(null)}>
                Close Details
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Customer Modal */}
      {editingCustomer && (
        <div className={modalOverlayStyle}>
          <div className={modalContainerStyle}>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold m-0 text-slate-50">
                Edit Customer Record
              </h2>
              <span className="text-[11px] text-slate-400 font-mono">
                v{editingCustomer.version}
              </span>
            </div>

            {formError && (
              <div className="bg-red-900 border border-red-400 text-red-100 px-3.5 py-2.5 rounded-md mb-4 text-[13px]">
                <strong>Error:</strong> {formError}
              </div>
            )}

            <form onSubmit={handleSaveEdit}>
              <div className="mb-3.5">
                <label className={labelStyle}>Customer Registered Name <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={editForm.customerName}
                  onChange={(e) => setEditForm({ ...editForm, customerName: e.target.value })}
                  className={modalInputStyle}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3.5 mb-3.5">
                <div>
                  <label className={labelStyle}>Tax Identification Number (TIN)</label>
                  <input
                    type="text"
                    value={editForm.tin}
                    onChange={(e) => setEditForm({ ...editForm, tin: e.target.value })}
                    className={modalInputStyle}
                  />
                  <span className="text-[10px] text-slate-500 mt-0.5 block">
                    Leave blank to mark as Missing TIN
                  </span>
                </div>
                <div>
                  <label className={labelStyle}>Business Style</label>
                  <input
                    type="text"
                    value={editForm.businessStyle}
                    onChange={(e) => setEditForm({ ...editForm, businessStyle: e.target.value })}
                    className={modalInputStyle}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3.5 mb-3.5">
                <div>
                  <label className={labelStyle}>Contact Person</label>
                  <input
                    type="text"
                    value={editForm.contactPerson}
                    onChange={(e) => setEditForm({ ...editForm, contactPerson: e.target.value })}
                    className={modalInputStyle}
                  />
                </div>
                <div>
                  <label className={labelStyle}>Email Address</label>
                  <input
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    className={modalInputStyle}
                  />
                </div>
              </div>

              <div className="mb-3.5">
                <label className={labelStyle}>Phone Number</label>
                <input
                  type="text"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className={modalInputStyle}
                />
              </div>

              <div className="mb-5">
                <label className={labelStyle}>Registered Address</label>
                <textarea
                  value={editForm.registeredAddress}
                  onChange={(e) => setEditForm({ ...editForm, registeredAddress: e.target.value })}
                  className={`${modalInputStyle} h-[60px] resize-y`}
                />
              </div>

              <div className="flex gap-2.5 justify-end">
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => setEditingCustomer(null)}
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

      {/* Create Customer Modal */}
      {showCreateModal && (
        <div className={modalOverlayStyle}>
          <div className={modalContainerStyle}>
            <h2 className="text-lg font-bold mb-4 text-slate-50">
              Register New Customer
            </h2>

            {formError && (
              <div className="bg-red-900 border border-red-400 text-red-100 px-3.5 py-2.5 rounded-md mb-4 text-[13px]">
                <strong>Error:</strong> {formError}
              </div>
            )}

            <form onSubmit={handleCreateCustomer}>
              <div className="mb-3.5">
                <label className={labelStyle}>Customer Registered Name <span className="text-red-500">*</span></label>
                <input
                  type="text"
                  value={form.customerName}
                  onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                  className={modalInputStyle}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3.5 mb-3.5">
                <div>
                  <label className={labelStyle}>Tax Identification Number (TIN)</label>
                  <input
                    type="text"
                    value={form.tin}
                    onChange={(e) => setForm({ ...form, tin: e.target.value })}
                    className={modalInputStyle}
                  />
                  <span className="text-[10px] text-slate-500 mt-0.5 block">
                    Optional (9-14 digits, e.g. 123-456-789-000)
                  </span>
                </div>
                <div>
                  <label className={labelStyle}>Business Style</label>
                  <input
                    type="text"
                    value={form.businessStyle}
                    onChange={(e) => setForm({ ...form, businessStyle: e.target.value })}
                    className={modalInputStyle}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3.5 mb-3.5">
                <div>
                  <label className={labelStyle}>Contact Person</label>
                  <input
                    type="text"
                    value={form.contactPerson}
                    onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                    className={modalInputStyle}
                  />
                </div>
                <div>
                  <label className={labelStyle}>Email Address</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className={modalInputStyle}
                  />
                </div>
              </div>

              <div className="mb-3.5">
                <label className={labelStyle}>Phone Number</label>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className={modalInputStyle}
                />
              </div>

              <div className="mb-5">
                <label className={labelStyle}>Registered Address</label>
                <textarea
                  value={form.registeredAddress}
                  onChange={(e) => setForm({ ...form, registeredAddress: e.target.value })}
                  className={`${modalInputStyle} h-[60px] resize-y`}
                />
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
                  {submitting ? 'Creating Customer...' : 'Create Customer'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// Styling definitions
const cardContainerStyle = 'bg-slate-900 border border-slate-700 rounded-lg p-6';

const statCardStyle = 'bg-slate-900 border border-slate-700 rounded-lg px-5 py-4';

const statLabelStyle = 'text-xs text-slate-400 font-semibold uppercase tracking-wide';

const modalOverlayStyle = 'fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-[100] p-4';

const modalContainerStyle = 'bg-slate-900 border border-slate-700 rounded-[10px] p-6 w-full max-w-[560px] shadow-[0_20px_25px_-5px_rgba(0,0,0,0.5)]';

const inputStyle = 'w-full bg-slate-950 border border-slate-700 text-slate-50 px-3 py-2 rounded-md text-[13px] outline-none box-border';

const modalInputStyle = 'w-full bg-slate-950 border border-slate-700 text-slate-50 px-3 py-2 rounded-md text-[13px] outline-none box-border';

const lockedInputStyle = 'w-full bg-slate-950 border border-slate-700 text-slate-400 px-3 py-2 rounded-md text-[13px] box-border cursor-not-allowed';

const labelStyle = 'block text-xs font-semibold text-slate-400 mb-1';

const missingTinBadgeStyle = 'bg-amber-900 text-yellow-300 border border-amber-600 py-[3px] px-2 rounded text-[11px] font-bold inline-block tracking-[0.04em]';

const tinBadgeStyle = 'bg-slate-950 text-sky-400 border border-sky-600 py-[3px] px-2 rounded text-[11px] font-semibold inline-block font-mono';
