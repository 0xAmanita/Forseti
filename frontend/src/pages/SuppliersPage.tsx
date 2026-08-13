import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';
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
    <div className="text-slate-100">
      {/* Header Bar */}
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-2xl font-bold mb-1 text-slate-50">
            Supplier Master Data
          </h1>
          <p className="text-slate-400 m-0 text-sm">
            Manage supplier records, TIN validations, VAT classification, and default EWT rates
          </p>
        </div>
        {canEdit && (
          <Button
            variant="primary"
            onClick={() => { setShowCreateModal(true); setFormError(null); }}
          >
            + Add Supplier
          </Button>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4 mb-6">
        <div className="bg-slate-900 border border-slate-700 rounded-lg p-4">
          <div className="text-xs text-slate-400 uppercase font-semibold">
            Total Suppliers
          </div>
          <div className="text-2xl font-bold text-slate-50 mt-1">
            {suppliers.length}
          </div>
        </div>
        <div className="bg-slate-900 border border-slate-700 rounded-lg p-4">
          <div className="text-xs text-slate-400 uppercase font-semibold">
            Active Suppliers
          </div>
          <div className="text-2xl font-bold text-green-400 mt-1">
            {activeCount}
          </div>
        </div>
        <div className="bg-slate-900 border border-slate-700 rounded-lg p-4">
          <div className="text-xs text-slate-400 uppercase font-semibold">
            VAT Registered
          </div>
          <div className="text-2xl font-bold text-blue-400 mt-1">
            {vatCount}
          </div>
        </div>
        <div className="bg-slate-900 border border-slate-700 rounded-lg p-4">
          <div className="text-xs text-slate-400 uppercase font-semibold">
            Missing TIN
          </div>
          <div className={`text-2xl font-bold mt-1 ${missingTinCount > 0 ? 'text-red-400' : 'text-slate-400'}`}>
            {missingTinCount}
          </div>
        </div>
      </div>

      {/* Success Notification */}
      {successMsg && (
        <div className="bg-emerald-900 border border-emerald-600 text-emerald-300 p-3 rounded-md mb-5">
          ✅ {successMsg}
        </div>
      )}

      {/* Error Notification */}
      {error && (
        <div className="bg-[#451a1a] border border-red-900 text-red-300 p-3 rounded-md mb-5">
          ⚠️ {error}
        </div>
      )}

      {/* Filters Bar */}
      <div className="bg-slate-900 border border-slate-700 rounded-lg p-4 mb-6 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4 items-end">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Search Name:</label>
          <input
            type="text"
            placeholder="Supplier name..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 text-[13px] box-border"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Search TIN:</label>
          <input
            type="text"
            placeholder="TIN number..."
            value={searchTin}
            onChange={(e) => setSearchTin(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 text-[13px] box-border"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Status Filter:</label>
          <select
            value={statusFilter}
            onChange={(e: any) => setStatusFilter(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 text-[13px] box-border"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-slate-900 border border-slate-700 rounded-lg overflow-hidden">
        <table className="w-full border-collapse text-[13px] text-left">
          <thead>
            <tr className="bg-slate-950 text-slate-400 border-b border-slate-700">
              <th className="px-4 py-3">Supplier Name</th>
              <th className="px-4 py-3">TIN</th>
              <th className="px-4 py-3">VAT Status</th>
              <th className="px-4 py-3">Default ATC / EWT</th>
              <th className="px-4 py-3">Contact Person</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-center">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-slate-400">
                  Loading supplier master records...
                </td>
              </tr>
            ) : suppliers.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-slate-400">
                  No supplier records found.
                </td>
              </tr>
            ) : (
              suppliers.map((s) => (
                <tr key={s.supplierId} className="border-b border-slate-700">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-50">{s.name}</div>
                    {s.registeredName && s.registeredName !== s.name && (
                      <div className="text-[11px] text-slate-400">{s.registeredName}</div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {s.missingTin ? (
                      <span className="bg-red-900 text-red-300 text-[11px] px-2 py-0.5 rounded font-semibold">
                        MISSING TIN
                      </span>
                    ) : (
                      <span className="font-mono text-slate-200">{s.tin || 'N/A'}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`text-[11px] px-2 py-0.5 rounded font-semibold ${s.vatStatus === 'VAT_REGISTERED' ? 'bg-blue-900 text-blue-300' : 'bg-slate-700 text-slate-300'}`}>
                      {s.vatStatus || 'VAT_REGISTERED'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-200">
                    {s.defaultAtcCode || 'WC160'} ({(Number(s.defaultEwtRate || 0.02) * 100).toFixed(0)}%)
                  </td>
                  <td className="px-4 py-3 text-slate-400">
                    {s.contactPerson || s.email || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`text-[11px] px-2 py-0.5 rounded font-semibold ${s.isActive !== false ? 'bg-emerald-900 text-emerald-300' : 'bg-[#451a1a] text-red-300'}`}>
                      {s.isActive !== false ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <div className="flex gap-2 justify-center">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setSelectedSupplier(s)}
                      >
                        View
                      </Button>
                      {canEdit && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => startEdit(s)}
                        >
                          Edit
                        </Button>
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
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100]">
          <div className="bg-slate-900 border border-slate-700 rounded-lg p-6 max-w-[500px] w-full text-slate-50">
            <h3 className="mb-4 text-lg border-b border-slate-700 pb-3">
              Supplier Details
            </h3>
            <div className="grid grid-cols-2 gap-3 text-[13px] mb-5">
              <div><strong className="text-slate-400">Name:</strong> {selectedSupplier.name}</div>
              <div><strong className="text-slate-400">TIN:</strong> {selectedSupplier.missingTin ? 'MISSING TIN' : selectedSupplier.tin}</div>
              <div><strong className="text-slate-400">VAT Status:</strong> {selectedSupplier.vatStatus}</div>
              <div><strong className="text-slate-400">RDO Code:</strong> {selectedSupplier.rdoCode || 'N/A'}</div>
              <div><strong className="text-slate-400">Default ATC:</strong> {selectedSupplier.defaultAtcCode}</div>
              <div><strong className="text-slate-400">Default EWT:</strong> {(Number(selectedSupplier.defaultEwtRate || 0) * 100).toFixed(0)}%</div>
              <div><strong className="text-slate-400">Contact Person:</strong> {selectedSupplier.contactPerson || 'N/A'}</div>
              <div><strong className="text-slate-400">Email:</strong> {selectedSupplier.email || 'N/A'}</div>
              <div><strong className="text-slate-400">Phone:</strong> {selectedSupplier.phone || 'N/A'}</div>
              <div><strong className="text-slate-400">Status:</strong> {selectedSupplier.isActive !== false ? 'Active' : 'Inactive'}</div>
              <div className="col-span-2"><strong className="text-slate-400">Registered Address:</strong> {selectedSupplier.address || 'N/A'}</div>
            </div>
            <div className="text-right">
              <Button
                variant="secondary"
                onClick={() => setSelectedSupplier(null)}
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Create Supplier Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100]">
          <form onSubmit={handleCreate} className="bg-slate-900 border border-slate-700 rounded-lg p-6 max-w-[550px] w-full text-slate-50 max-h-[90vh] overflow-y-auto">
            <h3 className="mb-4 text-lg">Add New Supplier</h3>
            {formError && (
              <div className="bg-[#451a1a] text-red-300 p-2 rounded mb-3 text-[13px]">
                ⚠️ {formError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Supplier Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">TIN Number</label>
                <input
                  type="text"
                  placeholder="123-456-789-000"
                  disabled={form.missingTin}
                  value={form.tin}
                  onChange={(e) => setForm({ ...form, tin: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                />
              </div>
              <div className="flex items-center gap-2 pt-5">
                <input
                  type="checkbox"
                  id="missingTin"
                  checked={form.missingTin}
                  onChange={(e) => setForm({ ...form, missingTin: e.target.checked })}
                />
                <label htmlFor="missingTin" className="text-xs text-slate-300 cursor-pointer">
                  Missing TIN
                </label>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">VAT Status</label>
                <select
                  value={form.vatStatus}
                  onChange={(e: any) => setForm({ ...form, vatStatus: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                >
                  <option value="VAT_REGISTERED">VAT Registered</option>
                  <option value="NON_VAT">Non-VAT</option>
                  <option value="EXEMPT_ENTITY">Exempt Entity</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">RDO Code</label>
                <input
                  type="text"
                  placeholder="044"
                  value={form.rdoCode}
                  onChange={(e) => setForm({ ...form, rdoCode: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Default ATC Code</label>
                <input
                  type="text"
                  placeholder="WC160"
                  value={form.defaultAtcCode}
                  onChange={(e) => setForm({ ...form, defaultAtcCode: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Default EWT Rate</label>
                <select
                  value={form.defaultEwtRate}
                  onChange={(e) => setForm({ ...form, defaultEwtRate: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                >
                  <option value="0.01">1% (Goods / Suppliers)</option>
                  <option value="0.02">2% (Services / Professionals)</option>
                  <option value="0.05">5% (Rental / Real Property)</option>
                  <option value="0.10">10% (High Professional)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Contact Person</label>
                <input
                  type="text"
                  value={form.contactPerson}
                  onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Registered Address</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <Button
                variant="secondary"
                type="button"
                onClick={() => setShowCreateModal(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                type="submit"
                disabled={submitting}
              >
                {submitting ? 'Creating...' : 'Create Supplier'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Supplier Modal */}
      {editingSupplier && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100]">
          <form onSubmit={handleUpdate} className="bg-slate-900 border border-slate-700 rounded-lg p-6 max-w-[550px] w-full text-slate-50 max-h-[90vh] overflow-y-auto">
            <h3 className="mb-4 text-lg">Edit Supplier Record</h3>
            {formError && (
              <div className="bg-[#451a1a] text-red-300 p-2 rounded mb-3 text-[13px]">
                ⚠️ {formError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Supplier Name *</label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">TIN Number</label>
                <input
                  type="text"
                  disabled={editForm.missingTin}
                  value={editForm.tin}
                  onChange={(e) => setEditForm({ ...editForm, tin: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                />
              </div>
              <div className="flex items-center gap-2 pt-5">
                <input
                  type="checkbox"
                  id="editMissingTin"
                  checked={editForm.missingTin}
                  onChange={(e) => setEditForm({ ...editForm, missingTin: e.target.checked })}
                />
                <label htmlFor="editMissingTin" className="text-xs text-slate-300 cursor-pointer">
                  Missing TIN
                </label>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">VAT Status</label>
                <select
                  value={editForm.vatStatus}
                  onChange={(e: any) => setEditForm({ ...editForm, vatStatus: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                >
                  <option value="VAT_REGISTERED">VAT Registered</option>
                  <option value="NON_VAT">Non-VAT</option>
                  <option value="EXEMPT_ENTITY">Exempt Entity</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Status</label>
                <select
                  value={editForm.isActive ? 'active' : 'inactive'}
                  onChange={(e) => setEditForm({ ...editForm, isActive: e.target.value === 'active' })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Default ATC Code</label>
                <input
                  type="text"
                  value={editForm.defaultAtcCode}
                  onChange={(e) => setEditForm({ ...editForm, defaultAtcCode: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Default EWT Rate</label>
                <select
                  value={editForm.defaultEwtRate}
                  onChange={(e) => setEditForm({ ...editForm, defaultEwtRate: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                >
                  <option value="0.01">1% (Goods / Suppliers)</option>
                  <option value="0.02">2% (Services / Professionals)</option>
                  <option value="0.05">5% (Rental / Real Property)</option>
                  <option value="0.10">10% (High Professional)</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-slate-400 mb-1">Registered Address</label>
                <input
                  type="text"
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 text-white rounded px-3 py-1.5 box-border"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <Button
                variant="secondary"
                type="button"
                onClick={() => setEditingSupplier(null)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                type="submit"
                disabled={submitting}
              >
                {submitting ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
