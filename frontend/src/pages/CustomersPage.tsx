import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { api } from '../services/api';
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
    <div style={{ maxWidth: 1100, margin: '0 auto', color: '#f8fafc', paddingBottom: 40 }}>
      {/* Header Banner */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24, gap: 16, flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0, color: '#f8fafc', letterSpacing: '-0.02em' }}>
              Customer Management
            </h1>
          </div>
          <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>
            Manage B2B/B2C buyers, Tax Identification Numbers (TIN), business styles, and official tax addresses.
          </p>
        </div>

        {canEdit && (
          <button onClick={() => setShowCreateModal(true)} style={primaryBtnStyle}>
            + Add Customer
          </button>
        )}
      </div>

      {/* KPI Stat Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginBottom: 24 }}>
        <div style={statCardStyle}>
          <span style={statLabelStyle}>Total Registered Customers</span>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#38bdf8', marginTop: 4 }}>
            {totalCount.toLocaleString()}
          </div>
        </div>

        <div style={statCardStyle}>
          <span style={statLabelStyle}>Missing TIN Records</span>
          <div style={{ fontSize: 26, fontWeight: 700, color: missingTinCount > 0 ? '#f59e0b' : '#34d399', marginTop: 4 }}>
            {missingTinCount.toLocaleString()}
          </div>
        </div>

        <div style={statCardStyle}>
          <span style={statLabelStyle}>B2B Buyers with Valid TIN</span>
          <div style={{ fontSize: 26, fontWeight: 700, color: '#34d399', marginTop: 4 }}>
            {validTinCount.toLocaleString()}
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

      {/* Controls & Search Toolbar */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16, marginBottom: 20, display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by customer name..."
            style={inputStyle}
          />
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#fef3c7', cursor: 'pointer', userSelect: 'none', background: '#334155', padding: '8px 12px', borderRadius: 6 }}>
          <input
            type="checkbox"
            checked={missingTinOnly}
            onChange={(e) => setMissingTinOnly(e.target.checked)}
            style={{ cursor: 'pointer' }}
          />
          <strong>Missing TIN Only</strong>
        </label>

        <button onClick={fetchCustomers} style={secondaryBtnStyle}>
          Refresh
        </button>
      </div>

      {/* Main Table Container */}
      {loading ? (
        <div style={cardContainerStyle}>
          <div style={{ color: '#94a3b8', padding: '40px 0', textAlign: 'center', fontSize: 14 }}>
            Loading customer master directory...
          </div>
        </div>
      ) : customers.length === 0 ? (
        <div style={{ ...cardContainerStyle, textAlign: 'center', padding: 48 }}>
          <h3 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 8px 0', color: '#f8fafc' }}>
            No Customers Found
          </h3>
          <p style={{ color: '#94a3b8', fontSize: 14, margin: '0 0 20px 0', maxWidth: 460, marginInline: 'auto' }}>
            {missingTinOnly ? 'No customer records are currently missing a Tax Identification Number (TIN).' : 'No customers match your search criteria.'}
          </p>
          {canEdit && (
            <button onClick={() => setShowCreateModal(true)} style={primaryBtnStyle}>
              + Register First Customer
            </button>
          )}
        </div>
      ) : (
        <div style={{ background: '#1e293b', borderRadius: 8, border: '1px solid #334155', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, textAlign: 'left' }}>
            <thead>
              <tr style={{ background: '#0f172a', color: '#94a3b8', borderBottom: '1px solid #334155' }}>
                <th style={{ padding: '12px 16px' }}>Customer Name</th>
                <th style={{ padding: '12px 16px' }}>TIN Status</th>
                <th style={{ padding: '12px 16px' }}>Business Style</th>
                <th style={{ padding: '12px 16px' }}>Contact & Phone</th>
                <th style={{ padding: '12px 16px' }}>Registered Address</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((item) => {
                const isMissingTin = !item.tin || item.tin.trim() === '';

                return (
                  <tr key={item.customerId} style={{ borderBottom: '1px solid #334155' }}>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ fontWeight: 700, color: '#f8fafc', fontSize: 14 }}>
                        {item.customerName}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b', fontFamily: 'monospace', marginTop: 2 }}>
                        ID: {item.customerId.slice(0, 8)}...
                      </div>
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      {isMissingTin ? (
                        <span style={missingTinBadgeStyle}>
                          Missing TIN
                        </span>
                      ) : (
                        <span style={tinBadgeStyle}>
                          {item.tin}
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '14px 16px', color: '#cbd5e1' }}>
                      {item.businessStyle || '-'}
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ color: '#f8fafc', fontWeight: 600 }}>{item.contactPerson || '-'}</div>
                      <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{item.phone || item.email || ''}</div>
                    </td>
                    <td style={{ padding: '14px 16px', color: '#94a3b8', maxWidth: 220, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                      {item.registeredAddress || '-'}
                    </td>
                    <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        <button
                          onClick={() => setSelectedCustomer(item)}
                          style={secondaryBtnStyle}
                        >
                          Details
                        </button>
                        {canEdit && (
                          <button
                            onClick={() => handleOpenEdit(item)}
                            style={editBtnStyle}
                          >
                            Edit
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

      {/* Customer Details Modal */}
      {selectedCustomer && (
        <div style={modalOverlayStyle}>
          <div style={modalContainerStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>
                  {selectedCustomer.customerName}
                </h2>
                <p style={{ color: '#94a3b8', fontSize: 12, margin: 0, fontFamily: 'monospace' }}>
                  ID: {selectedCustomer.customerId}
                </p>
              </div>
              {!selectedCustomer.tin || selectedCustomer.tin.trim() === '' ? (
                <span style={missingTinBadgeStyle}>Missing TIN</span>
              ) : (
                <span style={tinBadgeStyle}>TIN: {selectedCustomer.tin}</span>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
              <div>
                <label style={labelStyle}>Business Style</label>
                <input type="text" value={selectedCustomer.businessStyle || '-'} readOnly disabled style={lockedInputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Contact Person</label>
                <input type="text" value={selectedCustomer.contactPerson || '-'} readOnly disabled style={lockedInputStyle} />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
              <div>
                <label style={labelStyle}>Email Address</label>
                <input type="text" value={selectedCustomer.email || '-'} readOnly disabled style={lockedInputStyle} />
              </div>
              <div>
                <label style={labelStyle}>Phone Number</label>
                <input type="text" value={selectedCustomer.phone || '-'} readOnly disabled style={lockedInputStyle} />
              </div>
            </div>

            <div style={{ marginBottom: 20 }}>
              <label style={labelStyle}>Registered Business Address</label>
              <textarea value={selectedCustomer.registeredAddress || '-'} readOnly disabled style={{ ...lockedInputStyle, height: 60, resize: 'none' }} />
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              {canEdit && (
                <button
                  onClick={() => {
                    const c = selectedCustomer;
                    setSelectedCustomer(null);
                    handleOpenEdit(c);
                  }}
                  style={editBtnStyle}
                >
                  Edit Customer
                </button>
              )}
              <button onClick={() => setSelectedCustomer(null)} style={primaryBtnStyle}>
                Close Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Customer Modal */}
      {editingCustomer && (
        <div style={modalOverlayStyle}>
          <div style={modalContainerStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: '#f8fafc' }}>
                Edit Customer Record
              </h2>
              <span style={{ fontSize: 11, color: '#94a3b8', fontFamily: 'monospace' }}>
                v{editingCustomer.version}
              </span>
            </div>

            {formError && (
              <div style={{ background: '#7f1d1d', border: '1px solid #f87171', color: '#fecaca', padding: '10px 14px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
                <strong>Error:</strong> {formError}
              </div>
            )}

            <form onSubmit={handleSaveEdit}>
              <div style={{ marginBottom: 14 }}>
                <label style={labelStyle}>Customer Registered Name <span style={{ color: '#ef4444' }}>*</span></label>
                <input
                  type="text"
                  value={editForm.customerName}
                  onChange={(e) => setEditForm({ ...editForm, customerName: e.target.value })}
                  style={modalInputStyle}
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={labelStyle}>Tax Identification Number (TIN)</label>
                  <input
                    type="text"
                    value={editForm.tin}
                    onChange={(e) => setEditForm({ ...editForm, tin: e.target.value })}
                    style={modalInputStyle}
                  />
                  <span style={{ fontSize: 10, color: '#64748b', marginTop: 2, display: 'block' }}>
                    Leave blank to mark as Missing TIN
                  </span>
                </div>
                <div>
                  <label style={labelStyle}>Business Style</label>
                  <input
                    type="text"
                    value={editForm.businessStyle}
                    onChange={(e) => setEditForm({ ...editForm, businessStyle: e.target.value })}
                    style={modalInputStyle}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={labelStyle}>Contact Person</label>
                  <input
                    type="text"
                    value={editForm.contactPerson}
                    onChange={(e) => setEditForm({ ...editForm, contactPerson: e.target.value })}
                    style={modalInputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Email Address</label>
                  <input
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    style={modalInputStyle}
                  />
                </div>
              </div>

              <div style={{ marginBottom: 14 }}>
                <label style={labelStyle}>Phone Number</label>
                <input
                  type="text"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  style={modalInputStyle}
                />
              </div>

              <div style={{ marginBottom: 20 }}>
                <label style={labelStyle}>Registered Address</label>
                <textarea
                  value={editForm.registeredAddress}
                  onChange={(e) => setEditForm({ ...editForm, registeredAddress: e.target.value })}
                  style={{ ...modalInputStyle, height: 60, resize: 'vertical' }}
                />
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => setEditingCustomer(null)}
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

      {/* Create Customer Modal */}
      {showCreateModal && (
        <div style={modalOverlayStyle}>
          <div style={modalContainerStyle}>
            <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 16px 0', color: '#f8fafc' }}>
              Register New Customer
            </h2>

            {formError && (
              <div style={{ background: '#7f1d1d', border: '1px solid #f87171', color: '#fecaca', padding: '10px 14px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
                <strong>Error:</strong> {formError}
              </div>
            )}

            <form onSubmit={handleCreateCustomer}>
              <div style={{ marginBottom: 14 }}>
                <label style={labelStyle}>Customer Registered Name <span style={{ color: '#ef4444' }}>*</span></label>
                <input
                  type="text"
                  value={form.customerName}
                  onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                  style={modalInputStyle}
                  required
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={labelStyle}>Tax Identification Number (TIN)</label>
                  <input
                    type="text"
                    value={form.tin}
                    onChange={(e) => setForm({ ...form, tin: e.target.value })}
                    style={modalInputStyle}
                  />
                  <span style={{ fontSize: 10, color: '#64748b', marginTop: 2, display: 'block' }}>
                    Optional (9-14 digits, e.g. 123-456-789-000)
                  </span>
                </div>
                <div>
                  <label style={labelStyle}>Business Style</label>
                  <input
                    type="text"
                    value={form.businessStyle}
                    onChange={(e) => setForm({ ...form, businessStyle: e.target.value })}
                    style={modalInputStyle}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={labelStyle}>Contact Person</label>
                  <input
                    type="text"
                    value={form.contactPerson}
                    onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                    style={modalInputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Email Address</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    style={modalInputStyle}
                  />
                </div>
              </div>

              <div style={{ marginBottom: 14 }}>
                <label style={labelStyle}>Phone Number</label>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  style={modalInputStyle}
                />
              </div>

              <div style={{ marginBottom: 20 }}>
                <label style={labelStyle}>Registered Address</label>
                <textarea
                  value={form.registeredAddress}
                  onChange={(e) => setForm({ ...form, registeredAddress: e.target.value })}
                  style={{ ...modalInputStyle, height: 60, resize: 'vertical' }}
                />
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
                  {submitting ? 'Creating Customer...' : 'Create Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// Styling definitions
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

const statLabelStyle: React.CSSProperties = {
  fontSize: 12,
  color: '#94a3b8',
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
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
  maxWidth: 560,
  boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: '#0f172a',
  border: '1px solid #334155',
  color: '#f8fafc',
  padding: '8px 12px',
  borderRadius: 6,
  fontSize: 13,
  outline: 'none',
  boxSizing: 'border-box',
};

const modalInputStyle: React.CSSProperties = {
  width: '100%',
  background: '#0f172a',
  border: '1px solid #334155',
  color: '#f8fafc',
  padding: '8px 12px',
  borderRadius: 6,
  fontSize: 13,
  outline: 'none',
  boxSizing: 'border-box',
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

const missingTinBadgeStyle: React.CSSProperties = {
  background: '#78350f',
  color: '#fde047',
  border: '1px solid #d97706',
  padding: '3px 8px',
  borderRadius: 4,
  fontSize: 11,
  fontWeight: 700,
  display: 'inline-block',
  letterSpacing: '0.04em',
};

const tinBadgeStyle: React.CSSProperties = {
  background: '#0f172a',
  color: '#38bdf8',
  border: '1px solid #0284c7',
  padding: '3px 8px',
  borderRadius: 4,
  fontSize: 11,
  fontWeight: 600,
  display: 'inline-block',
  fontFamily: 'monospace',
};
