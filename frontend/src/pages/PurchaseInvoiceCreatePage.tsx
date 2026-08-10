import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import { validateTIN } from '../utils/validation/tin';

type VatType = 'VATABLE' | 'ZERO_RATED' | 'EXEMPT';

interface SupplierOption {
  supplierId: string;
  name: string;
  registeredName: string;
  tin: string | null;
  address?: { line1?: string; line2?: string; city?: string; province?: string; zipCode?: string };
  defaultEwtRate?: number;
  defaultAtcCode?: string;
  isActive: boolean;
}

interface LineItemInput {
  description: string;
  quantity: string;
  unitPrice: string;
  vatType: VatType;
}

const vatTypeLabels: Record<VatType, string> = {
  VATABLE: 'VATable',
  ZERO_RATED: 'Zero-rated',
  EXEMPT: 'Exempt',
};

const emptyLineItem: LineItemInput = { description: '', quantity: '1', unitPrice: '0', vatType: 'VATABLE' };

const inputStyle: React.CSSProperties = {
  background: '#0f172a', border: '1px solid #334155', borderRadius: 4, padding: '8px 12px', color: '#f1f5f9', fontSize: 13, width: '100%', boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4, fontWeight: 500,
};

const selectStyle: React.CSSProperties = { ...inputStyle, background: '#0f172a' };

const formatCurrency = (n: number): string => '₱' + (isNaN(n) ? 0 : n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function PurchaseInvoiceCreatePage() {
  const navigate = useNavigate();

  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [supplierQuery, setSupplierQuery] = useState('');
  const [suppliersOpen, setSuppliersOpen] = useState(false);
  const [suppliersLoading, setSuppliersLoading] = useState(false);
  const [selectedSupplier, setSelectedSupplier] = useState<SupplierOption | null>(null);

  const [form, setForm] = useState({
    supplierInvoiceNumber: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    atcCode: '',
    supplierName: '',
    supplierTin: '',
    supplierAddress: '',
    notes: '',
  });
  const [lineItems, setLineItems] = useState<LineItemInput[]>([{ ...emptyLineItem }]);

  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const fetchSuppliers = useCallback(async (query: string) => {
    setSuppliersLoading(true);
    try {
      const params: Record<string, string> = { isActive: 'true' };
      if (query.trim()) params.name = query.trim();
      params.limit = '50';
      const res = await api.listSuppliers(params);
      const items = res.success && res.data?.items ? res.data.items : [];
      setSuppliers(items.filter((s: SupplierOption) => s.isActive));
    } catch {
      setSuppliers([]);
    } finally {
      setSuppliersLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { fetchSuppliers(supplierQuery); }, 300);
    return () => clearTimeout(t);
  }, [supplierQuery, fetchSuppliers]);

  const pickSupplier = (s: SupplierOption) => {
    setSelectedSupplier(s);
    const addr = s.address
      ? [s.address.line1, s.address.line2, s.address.city, s.address.province, s.address.zipCode].filter(Boolean).join(', ')
      : '';
    setForm((prev) => ({
      ...prev,
      supplierName: s.registeredName || s.name || '',
      supplierTin: s.tin || '',
      supplierAddress: addr,
    }));
    setSuppliersOpen(false);
    setSupplierQuery(s.registeredName || s.name || '');
  };

  const clearSupplier = () => {
    setSelectedSupplier(null);
    setSupplierQuery('');
    setForm((prev) => ({ ...prev, supplierName: '', supplierTin: '', supplierAddress: '' }));
  };

  const handleFormChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleLineItemChange = (i: number, field: keyof LineItemInput, value: string | VatType) => {
    setLineItems((prev) => { const next = [...prev]; next[i] = { ...next[i], [field]: value }; return next; });
  };

  const addLineItem = () => setLineItems((prev) => [...prev, { ...emptyLineItem }]);
  const removeLineItem = (i: number) => setLineItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== i) : prev));

  const [activeVatRate, setActiveVatRate] = useState<number>(0.12);

  // Dynamically resolve active VAT rate on invoiceDate change
  useEffect(() => {
    if (!form.invoiceDate) return;
    api.getTaxRate({ rateType: 'VAT', asOfDate: form.invoiceDate })
      .then((res) => {
        if (res.success && res.data && typeof res.data.rate === 'number') {
          setActiveVatRate(res.data.rate);
        }
      })
      .catch(() => {
        // Keep default fallback
      });
  }, [form.invoiceDate]);

  const calcSubtotal = () => lineItems.reduce((s, li) => s + (parseFloat(li.quantity) || 0) * (parseFloat(li.unitPrice) || 0), 0);
  const calcVatable = () => lineItems.filter((li) => li.vatType === 'VATABLE').reduce((s, li) => s + (parseFloat(li.quantity) || 0) * (parseFloat(li.unitPrice) || 0), 0);
  const calcVat = () => Math.round(calcVatable() * activeVatRate * 100) / 100;

  const validateForm = (): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!form.supplierInvoiceNumber.trim()) e.supplierInvoiceNumber = 'Supplier invoice number is required';
    if (!selectedSupplier) e.supplier = 'Select a supplier';
    if (!form.supplierTin.trim()) e.supplierTin = 'Supplier TIN is required';
    if (form.supplierTin.trim()) {
      const tinResult = validateTIN(form.supplierTin);
      if (!tinResult.valid) e.supplierTin = tinResult.message;
    }
    if (!form.invoiceDate) e.invoiceDate = 'Invoice date is required';
    if (!form.dueDate) e.dueDate = 'Due date is required';
    if (form.invoiceDate && form.dueDate && form.dueDate < form.invoiceDate) e.dueDate = 'Due date must be on or after the invoice date';
    if (form.atcCode.trim() && !/^[A-Za-z0-9]+$/.test(form.atcCode.trim())) e.atcCode = 'ATC code may only contain letters and numbers';
    if (lineItems.length === 0) e.lineItems = 'At least one line item is required';
    lineItems.forEach((li, idx) => {
      if (!li.description.trim()) e[`description-${idx}`] = 'Description is required';
      if (parseFloat(li.quantity) <= 0) e[`quantity-${idx}`] = 'Quantity must be greater than 0';
      if (parseFloat(li.unitPrice) < 0) e[`unitPrice-${idx}`] = 'Unit price cannot be negative';
    });
    return e;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSuccess(null);
    const ve = validateForm();
    setErrors(ve);
    if (Object.keys(ve).length > 0) return;

    const payload: Record<string, unknown> = {
      supplierId: selectedSupplier!.supplierId,
      supplierName: form.supplierName.trim(),
      supplierTin: validateTIN(form.supplierTin).normalized || form.supplierTin.trim(),
      supplierInvoiceNumber: form.supplierInvoiceNumber.trim(),
      invoiceDate: form.invoiceDate,
      dueDate: form.dueDate,
      lineItems: lineItems.map((li) => ({
        description: li.description.trim(),
        quantity: parseFloat(li.quantity),
        unitPrice: parseFloat(li.unitPrice),
        vatType: li.vatType,
      })),
      ...(form.supplierAddress.trim() ? { supplierAddress: form.supplierAddress.trim() } : {}),
      ...(form.atcCode.trim() ? { atcCode: form.atcCode.trim().toUpperCase() } : {}),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
    };

    setSaving(true);
    try {
      const res = await api.createPurchaseInvoice(payload);
      if (res.success && res.data) {
        setSuccess('Purchase invoice created. You can now compute EWT from the detail page.');
        navigate(`/purchase-invoices/${res.data.purchaseInvoiceId}`);
      } else {
        setSubmitError(res.error || 'Failed to create purchase invoice');
      }
    } catch (err: any) {
      setSubmitError(err.message || 'Failed to create purchase invoice');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ color: '#f1f5f9', maxWidth: 760, margin: '0 auto' }}>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>New Purchase Invoice</h1>
        <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>Record a supplier invoice. EWT is computed after creation.</p>
      </div>

      {success && (
        <div style={{ background: '#14532d', color: '#86efac', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginBottom: 16 }}>{success}</div>
      )}
      {submitError && (
        <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginBottom: 16 }}>{submitError}</div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 20 }}>
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20 }}>
          <h2 style={{ fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 16px 0' }}>Supplier</h2>
          <div style={{ marginBottom: 12 }}>
            <label style={labelStyle}>Supplier *</label>
            <div style={{ position: 'relative' }}>
              <input
                value={supplierQuery}
                onChange={(e) => { setSupplierQuery(e.target.value); setSuppliersOpen(true); if (selectedSupplier) clearSupplier(); }}
                onFocus={() => { setSuppliersOpen(true); fetchSuppliers(supplierQuery); }}
                onBlur={() => setTimeout(() => setSuppliersOpen(false), 150)}
                style={inputStyle}
                placeholder="Search supplier by name"
              />
              {suppliersOpen && (
                <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#0f172a', border: '1px solid #334155', borderRadius: 6, marginTop: 4, maxHeight: 220, overflowY: 'auto', zIndex: 20 }}>
                  {suppliersLoading && <p style={{ margin: 0, padding: '8px 12px', fontSize: 12, color: '#64748b' }}>Loading...</p>}
                  {!suppliersLoading && suppliers.length === 0 && <p style={{ margin: 0, padding: '8px 12px', fontSize: 12, color: '#64748b' }}>No suppliers found</p>}
                  {suppliers.map((s) => (
                    <button
                      key={s.supplierId}
                      type="button"
                      onMouseDown={() => pickSupplier(s)}
                      style={{ display: 'block', width: '100%', textAlign: 'left', background: 'transparent', border: 'none', padding: '8px 12px', cursor: 'pointer', color: '#e2e8f0' }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{s.registeredName || s.name}</div>
                      <div style={{ fontSize: 11, color: '#94a3b8' }}>TIN: {s.tin || '\u2014'} {s.defaultAtcCode ? `· Default ATC: ${s.defaultAtcCode}` : ''} {s.defaultEwtRate !== undefined ? `· Default EWT: ${(s.defaultEwtRate * 100).toFixed(1)}%` : ''}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {errors.supplier && <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 4 }}>{errors.supplier}</div>}
          </div>

          {selectedSupplier && (
            <div style={{ background: '#0f172a', borderRadius: 6, padding: '10px 14px', marginBottom: 16, border: '1px solid #334155' }}>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>
                <span style={{ color: '#e2e8f0', fontWeight: 600 }}>{form.supplierName}</span> · TIN: {form.supplierTin || '\u2014'}
              </div>
              <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                Supplier default ATC: {selectedSupplier.defaultAtcCode || '\u2014'} · Default EWT rate: {selectedSupplier.defaultEwtRate !== undefined ? (selectedSupplier.defaultEwtRate * 100).toFixed(1) + '%' : '\u2014'} (used unless overridden below)
              </div>
            </div>
          )}
        </div>

        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20 }}>
          <h2 style={{ fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 16px 0' }}>Invoice Details</h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 16 }}>
            <div>
              <label style={labelStyle}>Supplier Invoice # *</label>
              <input name="supplierInvoiceNumber" value={form.supplierInvoiceNumber} onChange={handleFormChange} style={inputStyle} placeholder="e.g. SI-2026-001" />
              {errors.supplierInvoiceNumber && <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 4 }}>{errors.supplierInvoiceNumber}</div>}
            </div>
            <div>
              <label style={labelStyle}>Invoice Date *</label>
              <input name="invoiceDate" type="date" value={form.invoiceDate} onChange={handleFormChange} style={inputStyle} />
              {errors.invoiceDate && <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 4 }}>{errors.invoiceDate}</div>}
            </div>
            <div>
              <label style={labelStyle}>Due Date *</label>
              <input name="dueDate" type="date" value={form.dueDate} onChange={handleFormChange} style={inputStyle} />
              {errors.dueDate && <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 4 }}>{errors.dueDate}</div>}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
            <div>
              <label style={labelStyle}>Supplier TIN *</label>
              <input name="supplierTin" value={form.supplierTin} onChange={handleFormChange} style={inputStyle} placeholder="000-000-000-000" />
              {errors.supplierTin && <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 4 }}>{errors.supplierTin}</div>}
            </div>
            <div>
              <label style={labelStyle}>Supplier Address</label>
              <input name="supplierAddress" value={form.supplierAddress} onChange={handleFormChange} style={inputStyle} placeholder="Full address" />
            </div>
          </div>
          <div>
            <label style={labelStyle}>Notes (optional)</label>
            <textarea name="notes" value={form.notes} onChange={handleFormChange} style={{ ...inputStyle, resize: 'vertical', minHeight: 50 }} placeholder="Additional notes" />
          </div>
        </div>

        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', margin: 0 }}>Line Items *</h2>
            <button type="button" onClick={addLineItem} style={{ background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 10px', fontSize: 11, cursor: 'pointer' }}>+ Add Line</button>
          </div>
          {lineItems.map((li, idx) => (
            <div key={idx} style={{ border: '1px solid #334155', borderRadius: 6, padding: 12, marginBottom: 8, background: '#0f172a' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '110px 3fr 1fr 1fr 36px', gap: 8, alignItems: 'center' }}>
                <select value={li.vatType} onChange={(e) => handleLineItemChange(idx, 'vatType', e.target.value as VatType)} style={selectStyle}>
                  {(Object.keys(vatTypeLabels) as VatType[]).map((v) => (
                    <option key={v} value={v}>{vatTypeLabels[v]}</option>
                  ))}
                </select>
                <div>
                  <input value={li.description} onChange={(e) => handleLineItemChange(idx, 'description', e.target.value)} style={inputStyle} placeholder="Description" />
                  {errors[`description-${idx}`] && <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 4 }}>{errors[`description-${idx}`]}</div>}
                </div>
                <div>
                  <input type="number" min="1" value={li.quantity} onChange={(e) => handleLineItemChange(idx, 'quantity', e.target.value)} style={inputStyle} placeholder="Qty" />
                  {errors[`quantity-${idx}`] && <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 4 }}>{errors[`quantity-${idx}`]}</div>}
                </div>
                <div>
                  <input type="number" min="0" step="0.01" value={li.unitPrice} onChange={(e) => handleLineItemChange(idx, 'unitPrice', e.target.value)} style={inputStyle} placeholder="Price" />
                  {errors[`unitPrice-${idx}`] && <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 4 }}>{errors[`unitPrice-${idx}`]}</div>}
                </div>
                <button type="button" onClick={() => removeLineItem(idx)} disabled={lineItems.length <= 1} style={{ background: 'transparent', border: 'none', color: '#ef4444', fontSize: 18, cursor: 'pointer', padding: 0 }}>&times;</button>
              </div>
            </div>
          ))}
          {errors.lineItems && <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 4 }}>{errors.lineItems}</div>}

          {lineItems.length > 0 && (
            <div style={{ background: '#1e293b', borderRadius: 6, padding: 12, marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}><span>Subtotal</span><span>{formatCurrency(calcSubtotal())}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}><span>VAT ({(activeVatRate * 100).toFixed(0)}%)</span><span>{formatCurrency(calcVat())}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700, color: '#38bdf8' }}><span>Amount Due (before EWT)</span><span>{formatCurrency(calcSubtotal() + calcVat())}</span></div>
              <p style={{ fontSize: 11, color: '#64748b', margin: '8px 0 0 0' }}>Withholding tax (EWT) is computed by the system after the invoice is created.</p>
            </div>
          )}
        </div>

        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 20 }}>
          <h2 style={{ fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 12px 0' }}>EWT Configuration</h2>
          <label style={labelStyle}>Invoice-level ATC override (optional)</label>
          <input name="atcCode" value={form.atcCode} onChange={handleFormChange} style={{ ...inputStyle, textTransform: 'uppercase' }} placeholder="e.g. WC160" />
          <p style={{ fontSize: 11, color: '#64748b', margin: '6px 0 0 0' }}>
            Overrides the supplier&apos;s default ATC for this invoice only. Leave blank to use the supplier&apos;s default when available.
          </p>
          {errors.atcCode && <div style={{ color: '#fca5a5', fontSize: 12, marginTop: 4 }}>{errors.atcCode}</div>}
        </div>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => navigate('/purchase-invoices')} style={{ background: '#334155', border: 'none', color: '#94a3b8', padding: '10px 20px', borderRadius: 6, fontSize: 13, cursor: 'pointer' }}>Cancel</button>
          <button type="submit" disabled={saving} style={{ background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 6, padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: saving ? 'not-allowed' : 'pointer' }}>
            {saving ? 'Creating...' : 'Create Purchase Invoice'}
          </button>
        </div>
      </form>
    </div>
  );
}