import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import Button from '../components/Button';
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

const inputStyle =
  'bg-slate-950 border border-slate-700 rounded px-3 py-2 text-slate-100 text-[13px] w-full box-border';

const labelStyle =
  'block text-[11px] text-slate-400 mb-1 font-medium';

const selectStyle = inputStyle;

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
    <div className="text-slate-100 max-w-[760px] mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold m-0 mb-1 text-slate-50">New Purchase Invoice</h1>
        <p className="text-slate-400 m-0 text-sm">Record a supplier invoice. EWT is computed after creation.</p>
      </div>

      {success && (
        <div className="bg-green-900 text-green-300 px-4 py-2.5 rounded-md text-[13px] mb-4">{success}</div>
      )}
      {submitError && (
        <div className="bg-red-900 text-red-300 px-4 py-2.5 rounded-md text-[13px] mb-4">{submitError}</div>
      )}

      <form onSubmit={handleSubmit} className="grid gap-5">
        <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-5">
          <h2 className="text-[13px] text-slate-400 uppercase tracking-[0.5px] m-0 mb-4">Supplier</h2>
          <div className="mb-3">
            <label className={labelStyle}>Supplier *</label>
            <div className="relative">
              <input
                value={supplierQuery}
                onChange={(e) => { setSupplierQuery(e.target.value); setSuppliersOpen(true); if (selectedSupplier) clearSupplier(); }}
                onFocus={() => { setSuppliersOpen(true); fetchSuppliers(supplierQuery); }}
                onBlur={() => setTimeout(() => setSuppliersOpen(false), 150)}
                className={inputStyle}
                placeholder="Search supplier by name"
              />
              {suppliersOpen && (
                <div className="absolute top-full left-0 right-0 bg-slate-950 border border-slate-700 rounded-md mt-1 max-h-[220px] overflow-y-auto z-20">
                  {suppliersLoading && <p className="m-0 px-3 py-2 text-xs text-slate-500">Loading...</p>}
                  {!suppliersLoading && suppliers.length === 0 && <p className="m-0 px-3 py-2 text-xs text-slate-500">No suppliers found</p>}
                  {suppliers.map((s) => (
                    <button
                      key={s.supplierId}
                      type="button"
                      onMouseDown={() => pickSupplier(s)}
                      className="block w-full text-left bg-transparent border-none px-3 py-2 cursor-pointer text-slate-200"
                    >
                      <div className="text-[13px] font-semibold">{s.registeredName || s.name}</div>
                      <div className="text-[11px] text-slate-400">TIN: {s.tin || '\u2014'} {s.defaultAtcCode ? `· Default ATC: ${s.defaultAtcCode}` : ''} {s.defaultEwtRate !== undefined ? `· Default EWT: ${(s.defaultEwtRate * 100).toFixed(1)}%` : ''}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {errors.supplier && <div className="text-red-300 text-xs mt-1">{errors.supplier}</div>}
          </div>

          {selectedSupplier && (
            <div className="bg-slate-950 rounded-md px-3.5 py-2.5 mb-4 border border-slate-700">
              <div className="text-xs text-slate-400">
                <span className="text-slate-200 font-semibold">{form.supplierName}</span> · TIN: {form.supplierTin || '\u2014'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Supplier default ATC: {selectedSupplier.defaultAtcCode || '\u2014'} · Default EWT rate: {selectedSupplier.defaultEwtRate !== undefined ? (selectedSupplier.defaultEwtRate * 100).toFixed(1) + '%' : '\u2014'} (used unless overridden below)
              </div>
            </div>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-5">
          <h2 className="text-[13px] text-slate-400 uppercase tracking-[0.5px] m-0 mb-4">Invoice Details</h2>
          <div className="grid grid-cols-3 gap-3 mb-4">
            <div>
              <label className={labelStyle}>Supplier Invoice # *</label>
              <input name="supplierInvoiceNumber" value={form.supplierInvoiceNumber} onChange={handleFormChange} className={inputStyle} placeholder="e.g. SI-2026-001" />
              {errors.supplierInvoiceNumber && <div className="text-red-300 text-xs mt-1">{errors.supplierInvoiceNumber}</div>}
            </div>
            <div>
              <label className={labelStyle}>Invoice Date *</label>
              <input name="invoiceDate" type="date" value={form.invoiceDate} onChange={handleFormChange} className={inputStyle} />
              {errors.invoiceDate && <div className="text-red-300 text-xs mt-1">{errors.invoiceDate}</div>}
            </div>
            <div>
              <label className={labelStyle}>Due Date *</label>
              <input name="dueDate" type="date" value={form.dueDate} onChange={handleFormChange} className={inputStyle} />
              {errors.dueDate && <div className="text-red-300 text-xs mt-1">{errors.dueDate}</div>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div>
              <label className={labelStyle}>Supplier TIN *</label>
              <input name="supplierTin" value={form.supplierTin} onChange={handleFormChange} className={inputStyle} placeholder="000-000-000-000" />
              {errors.supplierTin && <div className="text-red-300 text-xs mt-1">{errors.supplierTin}</div>}
            </div>
            <div>
              <label className={labelStyle}>Supplier Address</label>
              <input name="supplierAddress" value={form.supplierAddress} onChange={handleFormChange} className={inputStyle} placeholder="Full address" />
            </div>
          </div>
          <div>
            <label className={labelStyle}>Notes (optional)</label>
            <textarea name="notes" value={form.notes} onChange={handleFormChange} className={`${inputStyle} resize-y min-h-[50px]`} placeholder="Additional notes" />
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-5">
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-[13px] text-slate-400 uppercase tracking-[0.5px] m-0">Line Items *</h2>
            <Button variant="subtle" size="sm" type="button" onClick={addLineItem}>+ Add Line</Button>
          </div>
          {lineItems.map((li, idx) => (
            <div key={idx} className="border border-slate-700 rounded-md p-3 mb-2 bg-slate-950">
              <div className="grid grid-cols-[110px_3fr_1fr_1fr_36px] gap-2 items-center">
                <select value={li.vatType} onChange={(e) => handleLineItemChange(idx, 'vatType', e.target.value as VatType)} className={selectStyle}>
                  {(Object.keys(vatTypeLabels) as VatType[]).map((v) => (
                    <option key={v} value={v}>{vatTypeLabels[v]}</option>
                  ))}
                </select>
                <div>
                  <input value={li.description} onChange={(e) => handleLineItemChange(idx, 'description', e.target.value)} className={inputStyle} placeholder="Description" />
                  {errors[`description-${idx}`] && <div className="text-red-300 text-xs mt-1">{errors[`description-${idx}`]}</div>}
                </div>
                <div>
                  <input type="number" min="1" value={li.quantity} onChange={(e) => handleLineItemChange(idx, 'quantity', e.target.value)} className={inputStyle} placeholder="Qty" />
                  {errors[`quantity-${idx}`] && <div className="text-red-300 text-xs mt-1">{errors[`quantity-${idx}`]}</div>}
                </div>
                <div>
                  <input type="number" min="0" step="0.01" value={li.unitPrice} onChange={(e) => handleLineItemChange(idx, 'unitPrice', e.target.value)} className={inputStyle} placeholder="Price" />
                  {errors[`unitPrice-${idx}`] && <div className="text-red-300 text-xs mt-1">{errors[`unitPrice-${idx}`]}</div>}
                </div>
                <button type="button" onClick={() => removeLineItem(idx)} disabled={lineItems.length <= 1} className="bg-transparent border-none text-red-500 text-lg cursor-pointer p-0">&times;</button>
              </div>
            </div>
          ))}
          {errors.lineItems && <div className="text-red-300 text-xs mt-1">{errors.lineItems}</div>}

          {lineItems.length > 0 && (
            <div className="bg-slate-900 rounded-md p-3 mt-3">
              <div className="flex justify-between text-[13px] text-slate-400 mb-1"><span>Subtotal</span><span>{formatCurrency(calcSubtotal())}</span></div>
              <div className="flex justify-between text-[13px] text-slate-400 mb-1"><span>VAT ({(activeVatRate * 100).toFixed(0)}%)</span><span>{formatCurrency(calcVat())}</span></div>
              <div className="flex justify-between text-[15px] font-bold text-sky-400"><span>Amount Due (before EWT)</span><span>{formatCurrency(calcSubtotal() + calcVat())}</span></div>
              <p className="text-[11px] text-slate-500 m-0 mt-2">Withholding tax (EWT) is computed by the system after the invoice is created.</p>
            </div>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-5">
          <h2 className="text-[13px] text-slate-400 uppercase tracking-[0.5px] m-0 mb-3">EWT Configuration</h2>
          <label className={labelStyle}>Invoice-level ATC override (optional)</label>
          <input name="atcCode" value={form.atcCode} onChange={handleFormChange} className={`${inputStyle} uppercase`} placeholder="e.g. WC160" />
          <p className="text-[11px] text-slate-500 m-0 mt-1.5">
            Overrides the supplier&apos;s default ATC for this invoice only. Leave blank to use the supplier&apos;s default when available.
          </p>
          {errors.atcCode && <div className="text-red-300 text-xs mt-1">{errors.atcCode}</div>}
        </div>

        <div className="flex gap-2.5 justify-end">
          <Button variant="secondary" type="button" onClick={() => navigate('/purchase-invoices')}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={saving}>
            {saving ? 'Creating...' : 'Create Purchase Invoice'}
          </Button>
        </div>
      </form>
    </div>
  );
}