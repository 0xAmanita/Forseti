import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthHook';

export interface SupplierItem {
  supplierId: string;
  name: string;
  registeredName?: string;
  tin?: string;
  missingTin?: boolean;
  vatStatus?: 'VAT_REGISTERED' | 'NON_VAT' | 'EXEMPT_ENTITY';
  rdoCode?: string;
  address?: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  defaultAtcCode?: string;
  defaultEwtRate?: number;
  isActive?: boolean;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

interface SupplierFormState {
  name: string;
  registeredName: string;
  tin: string;
  missingTin: boolean;
  vatStatus: 'VAT_REGISTERED' | 'NON_VAT' | 'EXEMPT_ENTITY';
  rdoCode: string;
  address: string;
  contactPerson: string;
  email: string;
  phone: string;
  defaultAtcCode: string;
  defaultEwtRate: string;
  isActive: boolean;
}

const initialFormState: SupplierFormState = {
  name: '',
  registeredName: '',
  tin: '',
  missingTin: false,
  vatStatus: 'VAT_REGISTERED',
  rdoCode: '',
  address: '',
  contactPerson: '',
  email: '',
  phone: '',
  defaultAtcCode: 'WC160',
  defaultEwtRate: '0.02',
  isActive: true,
};

export default function SuppliersPage() {
  const { user } = useAuth();
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [searchTin, setSearchTin] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Modal States
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierItem | null>(null);
  const [selectedSupplier, setSelectedSupplier] = useState<SupplierItem | null>(null);

  // Form States
  const [form, setForm] = useState<SupplierFormState>(initialFormState);
  const [editForm, setEditForm] = useState<SupplierFormState>(initialFormState);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const canEdit = user?.role === 'Admin' || user?.role === 'Accountant' || user?.role === 'Encoder' || !user?.role;

  const fetchSuppliers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: any = { limit: 100 };
      if (searchTerm.trim()) params.name = searchTerm.trim();
      if (searchTin.trim()) params.tin = searchTin.trim();
      if (statusFilter === 'active') params.isActive = true;
      if (statusFilter === 'inactive') params.isActive = false;

      const res = await api.listSuppliers(params);
      if (res.success) {
        const list = Array.isArray(res.data) ? res.data : (res.data?.items || []);
        setSuppliers(list);
      } else {
        setError(res.error || 'Failed to load suppliers list');
      }
    } catch (err: any) {
      setError(err.message || 'Error fetching suppliers');
    } finally {
      setLoading(false);
    }
  }, [searchTerm, searchTin, statusFilter]);

  useEffect(() => {
    fetchSuppliers();
  }, [fetchSuppliers]);

  // Create Supplier Submit
  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!form.name.trim()) {
      setFormError('Supplier Name is required');
      return;
    }

    if (!form.missingTin && !form.tin.trim()) {
      setFormError('TIN is required unless Missing TIN is checked');
      return;
    }

    setSubmitting(true);
    try {
      const payload: any = {
        name: form.name.trim(),
        registeredName: form.registeredName.trim() || undefined,
        missingTin: form.missingTin,
        tin: form.missingTin ? undefined : form.tin.trim(),
        vatStatus: form.vatStatus,
        rdoCode: form.rdoCode.trim() || undefined,
        address: form.address.trim() || undefined,
        contactPerson: form.contactPerson.trim() || undefined,
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        defaultAtcCode: form.defaultAtcCode.trim() || undefined,
        defaultEwtRate: form.defaultEwtRate ? Number(form.defaultEwtRate) : undefined,
      };

      const res = await api.createSupplier(payload);
      if (res.success) {
        setSuccessMsg(`Supplier '${payload.name}' created successfully`);
        setShowCreateModal(false);
        setForm(initialFormState);
        fetchSuppliers();
        setTimeout(() => setSuccessMsg(null), 4000);
      } else {
        setFormError(res.error || 'Failed to create supplier');
      }
    } catch (err: any) {
      setFormError(err.message || 'Error creating supplier');
    } finally {
      setSubmitting(false);
    }
  }

  // Edit Supplier Setup
  function startEdit(s: SupplierItem) {
    setEditingSupplier(s);
    setEditForm({
      name: s.name || '',
      registeredName: s.registeredName || s.name || '',
      tin: s.tin || '',
      missingTin: Boolean(s.missingTin),
      vatStatus: s.vatStatus || 'VAT_REGISTERED',
      rdoCode: s.rdoCode || '',
      address: s.address || '',
      contactPerson: s.contactPerson || '',
      email: s.email || '',
      phone: s.phone || '',
      defaultAtcCode: s.defaultAtcCode || 'WC160',
      defaultEwtRate: s.defaultEwtRate !== undefined ? String(s.defaultEwtRate) : '0.02',
      isActive: s.isActive !== false,
    });
    setFormError(null);
  }

  // Edit Supplier Submit
  async function handleUpdate(e: FormEvent) {
    e.preventDefault();
    if (!editingSupplier) return;
    setFormError(null);

    if (!editForm.name.trim()) {
      setFormError('Supplier Name is required');
      return;
    }

    setSubmitting(true);
    try {
      const payload: any = {
        name: editForm.name.trim(),
        registeredName: editForm.registeredName.trim() || undefined,
        missingTin: editForm.missingTin,
        tin: editForm.missingTin ? undefined : editForm.tin.trim(),
        vatStatus: editForm.vatStatus,
        rdoCode: editForm.rdoCode.trim() || undefined,
        address: editForm.address.trim() || undefined,
        contactPerson: editForm.contactPerson.trim() || undefined,
        email: editForm.email.trim() || undefined,
        phone: editForm.phone.trim() || undefined,
        defaultAtcCode: editForm.defaultAtcCode.trim() || undefined,
        defaultEwtRate: editForm.defaultEwtRate ? Number(editForm.defaultEwtRate) : undefined,
        isActive: editForm.isActive,
      };

      const res = await api.updateSupplier(editingSupplier.supplierId, payload);
      if (res.success) {
        setSuccessMsg(`Supplier '${payload.name}' updated successfully`);
        setEditingSupplier(null);
        fetchSuppliers();
        setTimeout(() => setSuccessMsg(null), 4000);
      } else {
        setFormError(res.error || 'Failed to update supplier');
      }
    } catch (err: any) {
      setFormError(err.message || 'Error updating supplier');
    } finally {
      setSubmitting(false);
    }
  }

  // Stats calculation
  const activeCount = suppliers.filter((s) => s.isActive !== false).length;
  const vatCount = suppliers.filter((s) => s.vatStatus === 'VAT_REGISTERED').length;
  const missingTinCount = suppliers.filter((s) => s.missingTin).length;

  return (
    <div style={{ color: '#f1f5f9' }}>
      {/* Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>
            Supplier Master Data
          </h1>
          <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>
            Manage supplier records, TIN validations, VAT classification, and default EWT rates
          </p>
        </div>
        {canEdit && (
          <button
            onClick={() => { setShowCreateModal(true); setFormError(null); }}
            style={{
              background: '#2563eb',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              padding: '10px 18px',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            + Add Supplier
          </button>
        )}
      </div>

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>
            Total Suppliers
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc', marginTop: 4 }}>
            {suppliers.length}
          </div>
        </div>
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>
            Active Suppliers
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#4ade80', marginTop: 4 }}>
            {activeCount}
          </div>
        </div>
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>
            VAT Registered
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#60a5fa', marginTop: 4 }}>
            {vatCount}
          </div>
        </div>
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>
            Missing TIN
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: missingTinCount > 0 ? '#f87171' : '#94a3b8', marginTop: 4 }}>
            {missingTinCount}
          </div>
        </div>
      </div>

      {/* Success Notification */}
      {successMsg && (
        <div style={{ background: '#064e3b', border: '1px solid #059669', color: '#6ee7b7', padding: 12, borderRadius: 6, marginBottom: 20 }}>
          ✅ {successMsg}
        </div>
      )}

      {/* Error Notification */}
      {error && (
        <div style={{ background: '#451a1a', border: '1px solid #7f1d1d', color: '#fca5a5', padding: 12, borderRadius: 6, marginBottom: 20 }}>
          ⚠️ {error}
        </div>
      )}

      {/* Filters Bar */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16, marginBottom: 24, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, alignItems: 'end' }}>
        <div>
          <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Search Name:</label>
          <input
            type="text"
            placeholder="Supplier name..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', fontSize: 13, boxSizing: 'border-box' }}
          />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Search TIN:</label>
          <input
            type="text"
            placeholder="TIN number..."
            value={searchTin}
            onChange={(e) => setSearchTin(e.target.value)}
            style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', fontSize: 13, boxSizing: 'border-box' }}
          />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Status Filter:</label>
          <select
            value={statusFilter}
            onChange={(e: any) => setStatusFilter(e.target.value)}
            style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', fontSize: 13, boxSizing: 'border-box' }}
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>
        </div>
      </div>

      {/* Data Table */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, textAlign: 'left' }}>
          <thead>
            <tr style={{ background: '#0f172a', color: '#94a3b8', borderBottom: '1px solid #334155' }}>
              <th style={{ padding: '12px 16px' }}>Supplier Name</th>
              <th style={{ padding: '12px 16px' }}>TIN</th>
              <th style={{ padding: '12px 16px' }}>VAT Status</th>
              <th style={{ padding: '12px 16px' }}>Default ATC / EWT</th>
              <th style={{ padding: '12px 16px' }}>Contact Person</th>
              <th style={{ padding: '12px 16px' }}>Status</th>
              <th style={{ padding: '12px 16px', textAlign: 'center' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>
                  Loading supplier master records...
                </td>
              </tr>
            ) : suppliers.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>
                  No supplier records found.
                </td>
              </tr>
            ) : (
              suppliers.map((s) => (
                <tr key={s.supplierId} style={{ borderBottom: '1px solid #334155' }}>
                  <td style={{ padding: '12px 16px' }}>
                    <div style={{ fontWeight: 600, color: '#f8fafc' }}>{s.name}</div>
                    {s.registeredName && s.registeredName !== s.name && (
                      <div style={{ fontSize: 11, color: '#94a3b8' }}>{s.registeredName}</div>
                    )}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    {s.missingTin ? (
                      <span style={{ background: '#7f1d1d', color: '#fca5a5', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>
                        MISSING TIN
                      </span>
                    ) : (
                      <span style={{ fontFamily: 'monospace', color: '#e2e8f0' }}>{s.tin || 'N/A'}</span>
                    )}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <span style={{
                      background: s.vatStatus === 'VAT_REGISTERED' ? '#1e3a8a' : '#334155',
                      color: s.vatStatus === 'VAT_REGISTERED' ? '#93c5fd' : '#cbd5e1',
                      fontSize: 11,
                      padding: '2px 8px',
                      borderRadius: 4,
                      fontWeight: 600
                    }}>
                      {s.vatStatus || 'VAT_REGISTERED'}
                    </span>
                  </td>
                  <td style={{ padding: '12px 16px', color: '#e2e8f0' }}>
                    {s.defaultAtcCode || 'WC160'} ({(Number(s.defaultEwtRate || 0.02) * 100).toFixed(0)}%)
                  </td>
                  <td style={{ padding: '12px 16px', color: '#94a3b8' }}>
                    {s.contactPerson || s.email || '—'}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <span style={{
                      background: s.isActive !== false ? '#065f46' : '#451a1a',
                      color: s.isActive !== false ? '#6ee7b7' : '#fca5a5',
                      fontSize: 11,
                      padding: '2px 8px',
                      borderRadius: 4,
                      fontWeight: 600
                    }}>
                      {s.isActive !== false ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                      <button
                        onClick={() => setSelectedSupplier(s)}
                        style={{ background: '#334155', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 10px', fontSize: 12, cursor: 'pointer' }}
                      >
                        View
                      </button>
                      {canEdit && (
                        <button
                          onClick={() => startEdit(s)}
                          style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 10px', fontSize: 12, cursor: 'pointer' }}
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Details Drawer Modal */}
      {selectedSupplier && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 24, maxWidth: 500, width: '100%', color: '#f8fafc' }}>
            <h3 style={{ margin: '0 0 16px 0', fontSize: 18, borderBottom: '1px solid #334155', paddingBottom: 12 }}>
              Supplier Details
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 13, marginBottom: 20 }}>
              <div><strong style={{ color: '#94a3b8' }}>Name:</strong> {selectedSupplier.name}</div>
              <div><strong style={{ color: '#94a3b8' }}>TIN:</strong> {selectedSupplier.missingTin ? 'MISSING TIN' : selectedSupplier.tin}</div>
              <div><strong style={{ color: '#94a3b8' }}>VAT Status:</strong> {selectedSupplier.vatStatus}</div>
              <div><strong style={{ color: '#94a3b8' }}>RDO Code:</strong> {selectedSupplier.rdoCode || 'N/A'}</div>
              <div><strong style={{ color: '#94a3b8' }}>Default ATC:</strong> {selectedSupplier.defaultAtcCode}</div>
              <div><strong style={{ color: '#94a3b8' }}>Default EWT:</strong> {(Number(selectedSupplier.defaultEwtRate || 0) * 100).toFixed(0)}%</div>
              <div><strong style={{ color: '#94a3b8' }}>Contact Person:</strong> {selectedSupplier.contactPerson || 'N/A'}</div>
              <div><strong style={{ color: '#94a3b8' }}>Email:</strong> {selectedSupplier.email || 'N/A'}</div>
              <div><strong style={{ color: '#94a3b8' }}>Phone:</strong> {selectedSupplier.phone || 'N/A'}</div>
              <div><strong style={{ color: '#94a3b8' }}>Status:</strong> {selectedSupplier.isActive !== false ? 'Active' : 'Inactive'}</div>
              <div style={{ gridColumn: 'span 2' }}><strong style={{ color: '#94a3b8' }}>Registered Address:</strong> {selectedSupplier.address || 'N/A'}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <button
                onClick={() => setSelectedSupplier(null)}
                style={{ background: '#475569', color: '#fff', border: 'none', borderRadius: 4, padding: '8px 16px', cursor: 'pointer' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Supplier Modal */}
      {showCreateModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <form onSubmit={handleCreate} style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 24, maxWidth: 550, width: '100%', color: '#f8fafc', maxHeight: '90vh', overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 16px 0', fontSize: 18 }}>Add New Supplier</h3>
            {formError && (
              <div style={{ background: '#451a1a', color: '#fca5a5', padding: 8, borderRadius: 4, marginBottom: 12, fontSize: 13 }}>
                ⚠️ {formError}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Supplier Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>TIN Number</label>
                <input
                  type="text"
                  placeholder="123-456-789-000"
                  disabled={form.missingTin}
                  value={form.tin}
                  onChange={(e) => setForm({ ...form, tin: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 20 }}>
                <input
                  type="checkbox"
                  id="missingTin"
                  checked={form.missingTin}
                  onChange={(e) => setForm({ ...form, missingTin: e.target.checked })}
                />
                <label htmlFor="missingTin" style={{ fontSize: 12, color: '#cbd5e1', cursor: 'pointer' }}>
                  Missing TIN
                </label>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>VAT Status</label>
                <select
                  value={form.vatStatus}
                  onChange={(e: any) => setForm({ ...form, vatStatus: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                >
                  <option value="VAT_REGISTERED">VAT Registered</option>
                  <option value="NON_VAT">Non-VAT</option>
                  <option value="EXEMPT_ENTITY">Exempt Entity</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>RDO Code</label>
                <input
                  type="text"
                  placeholder="044"
                  value={form.rdoCode}
                  onChange={(e) => setForm({ ...form, rdoCode: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Default ATC Code</label>
                <input
                  type="text"
                  placeholder="WC160"
                  value={form.defaultAtcCode}
                  onChange={(e) => setForm({ ...form, defaultAtcCode: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Default EWT Rate</label>
                <select
                  value={form.defaultEwtRate}
                  onChange={(e) => setForm({ ...form, defaultEwtRate: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                >
                  <option value="0.01">1% (Goods / Suppliers)</option>
                  <option value="0.02">2% (Services / Professionals)</option>
                  <option value="0.05">5% (Rental / Real Property)</option>
                  <option value="0.10">10% (High Professional)</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Contact Person</label>
                <input
                  type="text"
                  value={form.contactPerson}
                  onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                />
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Registered Address</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                style={{ background: '#475569', color: '#fff', border: 'none', borderRadius: 4, padding: '8px 16px', cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: 4, padding: '8px 16px', cursor: 'pointer' }}
              >
                {submitting ? 'Creating...' : 'Create Supplier'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Supplier Modal */}
      {editingSupplier && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
          <form onSubmit={handleUpdate} style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 24, maxWidth: 550, width: '100%', color: '#f8fafc', maxHeight: '90vh', overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 16px 0', fontSize: 18 }}>Edit Supplier Record</h3>
            {formError && (
              <div style={{ background: '#451a1a', color: '#fca5a5', padding: 8, borderRadius: 4, marginBottom: 12, fontSize: 13 }}>
                ⚠️ {formError}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Supplier Name *</label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>TIN Number</label>
                <input
                  type="text"
                  disabled={editForm.missingTin}
                  value={editForm.tin}
                  onChange={(e) => setEditForm({ ...editForm, tin: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 20 }}>
                <input
                  type="checkbox"
                  id="editMissingTin"
                  checked={editForm.missingTin}
                  onChange={(e) => setEditForm({ ...editForm, missingTin: e.target.checked })}
                />
                <label htmlFor="editMissingTin" style={{ fontSize: 12, color: '#cbd5e1', cursor: 'pointer' }}>
                  Missing TIN
                </label>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>VAT Status</label>
                <select
                  value={editForm.vatStatus}
                  onChange={(e: any) => setEditForm({ ...editForm, vatStatus: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                >
                  <option value="VAT_REGISTERED">VAT Registered</option>
                  <option value="NON_VAT">Non-VAT</option>
                  <option value="EXEMPT_ENTITY">Exempt Entity</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Status</label>
                <select
                  value={editForm.isActive ? 'active' : 'inactive'}
                  onChange={(e) => setEditForm({ ...editForm, isActive: e.target.value === 'active' })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Default ATC Code</label>
                <input
                  type="text"
                  value={editForm.defaultAtcCode}
                  onChange={(e) => setEditForm({ ...editForm, defaultAtcCode: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Default EWT Rate</label>
                <select
                  value={editForm.defaultEwtRate}
                  onChange={(e) => setEditForm({ ...editForm, defaultEwtRate: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                >
                  <option value="0.01">1% (Goods / Suppliers)</option>
                  <option value="0.02">2% (Services / Professionals)</option>
                  <option value="0.05">5% (Rental / Real Property)</option>
                  <option value="0.10">10% (High Professional)</option>
                </select>
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Registered Address</label>
                <input
                  type="text"
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', boxSizing: 'border-box' }}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
              <button
                type="button"
                onClick={() => setEditingSupplier(null)}
                style={{ background: '#475569', color: '#fff', border: 'none', borderRadius: 4, padding: '8px 16px', cursor: 'pointer' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: 4, padding: '8px 16px', cursor: 'pointer' }}
              >
                {submitting ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
