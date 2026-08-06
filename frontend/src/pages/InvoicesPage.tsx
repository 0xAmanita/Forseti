import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import { validateTIN } from '../utils/validation/tin';

type InvoiceStatus = 'DRAFT' | 'ISSUED';

type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'CHECK' | 'ONLINE_TRANSFER';
type Bir2307Status = 'EXPECTED' | 'RECEIVED';

interface LineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

interface Invoice {
  invoiceId: string;
  invoiceNumber: string;
  status: InvoiceStatus;
  customerName: string;
  customerAddress: string;
  customerTin: string;
  lineItems: LineItem[];
  subtotal: number;
  vatRate: number;
  vatAmount: number;
  grandTotal: number;
  invoiceDate: string;
  dueDate: string;
  notes?: string;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedBy?: string;
  updatedAt?: string;
  issuedAt?: string;
  issuedBy?: string;
  appliedAmount?: number;
  outstandingAmount?: number;
  paymentStatus?: PaymentStatus;
}

interface Payment {
  paymentId: string;
  invoiceId: string;
  paymentDate: string;
  amount: number;
  appliedAmount: number;
  ewtAmount: number;
  ewtRate?: number;
  paymentMethod: PaymentMethod;
  referenceNumber?: string;
  notes?: string;
  bir2307?: { status: Bir2307Status; referenceNumber?: string; taxPeriod?: string; issuedAt?: string };
  createdBy: string;
  createdAt: string;
}

type LineItemType = 'item' | 'service';

interface LineItemInput {
  type: LineItemType;
  description: string;
  quantity: string;
  unitPrice: string;
}

interface ValidationError {
  field: string;
  message: string;
}

const emptyLineItem: LineItemInput = { type: 'item', description: '', quantity: '1', unitPrice: '0' };

const statusColors: Record<InvoiceStatus, string> = {
  DRAFT: '#854d0e',
  ISSUED: '#065f46',
};

const paymentStatusColors: Record<PaymentStatus, string> = {
  UNPAID: '#b91c1c',
  PARTIALLY_PAID: '#b45309',
  PAID: '#065f46',
};

const paymentMethodLabels: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank Transfer',
  CHECK: 'Check',
  ONLINE_TRANSFER: 'Online Transfer',
};

const thStyle: React.CSSProperties = {
  textAlign: 'left', padding: '10px 12px', fontSize: 11, fontWeight: 600, color: '#64748b',
  textTransform: 'uppercase', letterSpacing: '0.5px', borderBottom: '1px solid #334155',
};

const tdStyle: React.CSSProperties = {
  padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', verticalAlign: 'middle',
};

export default function InvoicesPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | 'ALL'>('ALL');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>([]);
  const [validatingId, setValidatingId] = useState<string | null>(null);
  const [validatedSuccess, setValidatedSuccess] = useState<boolean | null>(null);

  const [paymentsByInvoice, setPaymentsByInvoice] = useState<Record<string, Payment[]>>({});
  const [paymentsLoading, setPaymentsLoading] = useState<string | null>(null);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [paymentInvoiceId, setPaymentInvoiceId] = useState<string | null>(null);
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState<string | null>(null);

  const [paymentForm, setPaymentForm] = useState({
    paymentDate: new Date().toISOString().slice(0, 10),
    amount: '',
    paymentMethod: 'BANK_TRANSFER' as PaymentMethod,
    referenceNumber: '',
    notes: '',
    ewtAmount: '',
    ewtRate: '',
    bir2307Status: '' as Bir2307Status | '',
    bir2307ReferenceNumber: '',
    bir2307TaxPeriod: '',
  });

  const [form, setForm] = useState({
    customerName: '',
    customerAddress: '',
    customerTin: '',
    vatRate: '0.12',
    invoiceDate: '',
    dueDate: '',
    notes: '',
  });
  const [lineItems, setLineItems] = useState<LineItemInput[]>([{ ...emptyLineItem }]);

  const fetchInvoices = useCallback(async (status?: string) => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = {};
      if (status && status !== 'ALL') params.status = status;
      const res = await api.listInvoicesV2(params);
      setInvoices(res.success && res.data?.invoices ? res.data.invoices : []);
    } catch (err: any) {
      setError(err.message || 'Failed to load invoices');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchInvoices(statusFilter); }, [statusFilter, fetchInvoices]);

  const loadPayments = useCallback(async (invoiceId: string) => {
    setPaymentsLoading(invoiceId);
    setPaymentsError(null);
    try {
      const res = await api.listPaymentsV2(invoiceId);
      setPaymentsByInvoice((prev) => ({
        ...prev,
        [invoiceId]: res.success && res.data?.payments ? res.data.payments : [],
      }));
    } catch (err: any) {
      setPaymentsError(err.message || 'Failed to load payments');
    } finally {
      setPaymentsLoading(null);
    }
  }, []);

  const openPaymentForm = (inv: Invoice) => {
    const outstanding = inv.outstandingAmount ?? inv.grandTotal;
    setPaymentInvoiceId(inv.invoiceId);
    setPaymentForm({
      paymentDate: new Date().toISOString().slice(0, 10),
      amount: outstanding > 0 ? String(outstanding) : '',
      paymentMethod: 'BANK_TRANSFER',
      referenceNumber: '',
      notes: '',
      ewtAmount: '',
      ewtRate: '',
      bir2307Status: '',
      bir2307ReferenceNumber: '',
      bir2307TaxPeriod: '',
    });
    setShowPaymentForm(true);
  };

  const closePaymentForm = () => {
    setShowPaymentForm(false);
    setPaymentInvoiceId(null);
  };

  const handlePaymentFormChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setPaymentForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentInvoiceId) return;
    setPaymentsError(null);

    const amount = parseFloat(paymentForm.amount);
    if (isNaN(amount) || amount <= 0) { setPaymentsError('Payment amount must be greater than 0'); return; }
    const ewt = parseFloat(paymentForm.ewtAmount || '0') || 0;
    if (ewt < 0) { setPaymentsError('EWT amount cannot be negative'); return; }
    if (ewt > amount) { setPaymentsError('EWT amount cannot exceed the cash payment'); return; }
    const ewtRate = paymentForm.ewtRate.trim() !== '' ? parseFloat(paymentForm.ewtRate) : undefined;
    if (ewtRate !== undefined && (isNaN(ewtRate) || ewtRate < 0 || ewtRate > 1)) { setPaymentsError('EWT rate must be between 0 and 1'); return; }
    if (paymentForm.bir2307Status === 'RECEIVED' && !paymentForm.bir2307ReferenceNumber.trim()) { setPaymentsError('Reference number is required when the 2307 is RECEIVED'); return; }
    if (paymentForm.bir2307Status === 'EXPECTED' && paymentForm.bir2307ReferenceNumber.trim()) { setPaymentsError('Reference number cannot be provided while the 2307 is EXPECTED'); return; }
    if ((paymentForm.bir2307Status || paymentForm.bir2307ReferenceNumber || paymentForm.bir2307TaxPeriod) && ewt <= 0) { setPaymentsError('BIR 2307 information requires an EWT amount'); return; }

    const payload: Record<string, unknown> = {
      paymentDate: paymentForm.paymentDate,
      amount,
      paymentMethod: paymentForm.paymentMethod,
      ...(paymentForm.referenceNumber.trim() ? { referenceNumber: paymentForm.referenceNumber.trim() } : {}),
      ...(paymentForm.notes.trim() ? { notes: paymentForm.notes.trim() } : {}),
      ...(ewt > 0 ? { ewtAmount: ewt } : {}),
      ...(ewtRate !== undefined && ewt > 0 ? { ewtRate } : {}),
      ...(ewt > 0 && paymentForm.bir2307Status ? { bir2307Status: paymentForm.bir2307Status } : {}),
      ...(ewt > 0 && paymentForm.bir2307Status === 'RECEIVED' ? { bir2307ReferenceNumber: paymentForm.bir2307ReferenceNumber.trim() } : {}),
      ...(ewt > 0 && paymentForm.bir2307TaxPeriod ? { bir2307TaxPeriod: paymentForm.bir2307TaxPeriod } : {}),
    };

    setRecordingPayment(true);
    try {
      const res = await api.recordPaymentV2(paymentInvoiceId, payload);
      if (res.success && res.data) {
        setInvoices((prev) => prev.map((inv) => (inv.invoiceId === paymentInvoiceId ? res.data.invoice : inv)));
        setPaymentsByInvoice((prev) => ({
          ...prev,
          [paymentInvoiceId]: [...(prev[paymentInvoiceId] || []), res.data.payment],
        }));
        setPaymentSuccess(`Payment of ${formatCurrency(res.data.payment.appliedAmount)} recorded.`);
        closePaymentForm();
        setTimeout(() => setPaymentSuccess(null), 4000);
      } else {
        setPaymentsError(res.error || 'Failed to record payment');
      }
    } catch (err: any) {
      setPaymentsError(err.message || 'Failed to record payment');
    } finally {
      setRecordingPayment(false);
    }
  };

  useEffect(() => {
    if (selectedId && paymentsByInvoice[selectedId] === undefined && !paymentsLoading) {
      loadPayments(selectedId);
    }
  }, [selectedId, paymentsByInvoice, paymentsLoading, loadPayments]);

  const resetForm = () => {
    setForm({ customerName: '', customerAddress: '', customerTin: '', vatRate: '0.12', invoiceDate: '', dueDate: '', notes: '' });
    setLineItems([{ ...emptyLineItem }]);
    setEditingId(null);
    setShowForm(false);
    setValidationErrors([]);
  };

  const handleFormChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleLineItemChange = (i: number, field: keyof LineItemInput, value: string) => {
    setLineItems((prev) => { const next = [...prev]; next[i] = { ...next[i], [field]: value }; return next; });
  };

  const addLineItem = (type: LineItemType) => {
    setLineItems((prev) => [...prev, { ...emptyLineItem, type, quantity: '1' }]);
  };

  const removeLineItem = (i: number) => {
    setLineItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== i) : prev));
  };

  const calcSubtotal = () => lineItems.reduce((s, li) => s + (parseFloat(li.quantity) || 0) * (parseFloat(li.unitPrice) || 0), 0);
  const calcVat = () => Math.round(calcSubtotal() * parseFloat(form.vatRate || '0') * 100) / 100;
  const calcGrandTotal = () => Math.round((calcSubtotal() + calcVat()) * 100) / 100;

  const validateForm = (): string | null => {
    if (!form.customerName.trim()) return 'Customer name is required';
    if (!form.customerAddress.trim()) return 'Customer address is required';
    if (!form.invoiceDate) return 'Invoice date is required';
    if (!form.dueDate) return 'Due date is required';
    const tinResult = validateTIN(form.customerTin);
    if (!tinResult.valid) return tinResult.message;
    const vat = parseFloat(form.vatRate);
    if (isNaN(vat) || vat < 0 || vat > 1) return 'VAT rate must be between 0 and 1';
    if (lineItems.length === 0) return 'At least one line item is required';
    for (const li of lineItems) {
      if (!li.description.trim()) return 'Each line item needs a description';
      if (li.type === 'item' && parseFloat(li.quantity) <= 0) return 'Quantity must be greater than 0';
      if (parseFloat(li.unitPrice) < 0) return 'Unit price cannot be negative';
    }
    return null;
  };

  const mapLineItems = () =>
    lineItems.map((li) => ({ description: li.description, quantity: li.type === 'service' ? 1 : parseFloat(li.quantity), unitPrice: parseFloat(li.unitPrice) }));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateForm();
    if (err) { alert(err); return; }
    setSaving(true);
    try {
      const res = await api.createInvoiceV2({
        customerName: form.customerName, customerAddress: form.customerAddress,
        customerTin: validateTIN(form.customerTin).normalized || form.customerTin,
        lineItems: mapLineItems(), vatRate: parseFloat(form.vatRate),
        invoiceDate: form.invoiceDate, dueDate: form.dueDate, notes: form.notes || undefined,
      });
      if (res.success && res.data) { setInvoices((prev) => [res.data, ...prev]); resetForm(); }
      else { alert(res.error || 'Failed to create invoice'); }
    } catch (err: any) { alert(err.message || 'Failed to create invoice'); }
    finally { setSaving(false); }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    const err = validateForm();
    if (err) { alert(err); return; }
    setSaving(true);
    try {
      const target = invoices.find((inv) => inv.invoiceId === editingId);
      if (!target) return;
      const res = await api.updateInvoiceV2(editingId, {
        customerName: form.customerName, customerAddress: form.customerAddress,
        customerTin: validateTIN(form.customerTin).normalized || form.customerTin,
        lineItems: mapLineItems(), vatRate: parseFloat(form.vatRate),
        invoiceDate: form.invoiceDate, dueDate: form.dueDate, notes: form.notes || undefined,
      }, target.version);
      if (res.success && res.data) { setInvoices((prev) => prev.map((inv) => (inv.invoiceId === editingId ? res.data : inv))); resetForm(); }
      else { alert(res.error || 'Failed to update invoice'); }
    } catch (err: any) { alert(err.message || 'Failed to update invoice'); }
    finally { setSaving(false); }
  };

  const openEdit = (inv: Invoice) => {
    setEditingId(inv.invoiceId);
    setForm({
      customerName: inv.customerName, customerAddress: inv.customerAddress, customerTin: inv.customerTin,
      vatRate: String(inv.vatRate), invoiceDate: inv.invoiceDate, dueDate: inv.dueDate, notes: inv.notes || '',
    });
    setLineItems(inv.lineItems.map((li) => ({ type: 'item' as const, description: li.description, quantity: String(li.quantity), unitPrice: String(li.unitPrice) })));
    setShowForm(true);
    setValidationErrors([]);
  };

const handleValidate = async (inv: Invoice) => {
    setValidatingId(inv.invoiceId);
    setValidationErrors([]);
    setValidatedSuccess(null);
    try {
      const res = await api.validateInvoiceV2(inv.invoiceId);
      if (res.success) {
        setInvoices((prev) => prev.map((i) => (i.invoiceId === inv.invoiceId ? { ...i, ...res.data } : i)));
        setValidatedSuccess(true);
      } else {
        setValidationErrors(res.errors || [{ field: 'general', message: res.error || 'Validation failed' }]);
        setValidatedSuccess(false);
      }
    } catch (err: any) {
      setValidationErrors([{ field: 'general', message: err?.message || 'Validation failed' }]);
      setValidatedSuccess(false);
    } finally { setValidatingId(null); }
  };

  const formatCurrency = (n: number): string => '₱' + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const formatDate = (d: string): string => {
    const parsed = new Date(d);
    return isNaN(parsed.getTime()) ? d : parsed.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const filtered = statusFilter === 'ALL' ? invoices : invoices.filter((inv) => inv.status === statusFilter);

  return (
    <div style={{ color: '#f1f5f9' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>Sales Invoices</h1>
          <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>Manage and validate sales invoices before issuance</p>
        </div>
        <button
          onClick={() => { resetForm(); setShowForm(true); }}
          style={{ background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 6, padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
        >
          + New Invoice
        </button>
      </div>

{error && (
        <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginBottom: 16 }}>{error}</div>
      )}

      {validatedSuccess === true && (
        <div style={{ background: '#14532d', color: '#86efac', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginBottom: 16 }}>
          Invoice validated successfully.
        </div>
      )}

      {paymentSuccess && (
        <div style={{ background: '#14532d', color: '#86efac', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginBottom: 16 }}>
          {paymentSuccess}
        </div>
      )}

      {validatedSuccess === false && validationErrors.length > 0 && (
        <div style={{ background: '#450a0a', border: '1px solid #991b1b', borderRadius: 6, padding: '12px 16px', marginBottom: 16 }}>
          <h4 style={{ margin: '0 0 8px 0', fontSize: 12, color: '#fca5a5' }}>Validation Failed</h4>
          <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: '#fca5a5' }}>
            {validationErrors.map((ve, idx) => <li key={idx}><strong>{ve.field}:</strong> {ve.message}</li>)}
          </ul>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {(['ALL', 'DRAFT', 'ISSUED'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setStatusFilter(tab)}
            style={{
              background: statusFilter === tab ? '#3b82f6' : '#1e293b',
              color: '#fff', border: '1px solid #334155', borderRadius: 6, padding: '6px 16px', fontSize: 13, fontWeight: 500, cursor: 'pointer',
            }}
          >
            {tab === 'ALL' ? 'All' : tab}
            {tab !== 'ALL' && <span style={{ marginLeft: 6, fontSize: 11, opacity: 0.7 }}>({invoices.filter((i) => i.status === tab).length})</span>}
          </button>
        ))}
      </div>

      {loading ? (
        <p style={{ color: '#94a3b8' }}>Loading invoices...</p>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 60, background: '#1e293b', borderRadius: 12, border: '1px solid #334155' }}>
          <p style={{ color: '#64748b', fontSize: 16, margin: '0 0 8px 0' }}>No invoices found</p>
          <p style={{ color: '#475569', fontSize: 13, margin: 0 }}>Create a new invoice to get started.</p>
        </div>
      ) : (
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#0f172a' }}>
                {['Invoice #', 'Customer', 'TIN', 'Date', 'Due Date', 'Status', 'Total', 'Actions'].map((h, i) => (
                  <th key={h} style={i === 6 ? { ...thStyle, textAlign: 'right' } : i === 7 ? { ...thStyle, textAlign: 'center' } : thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((inv) => (
                <React.Fragment key={inv.invoiceId}>
                  <tr
                    onClick={() => setSelectedId(selectedId === inv.invoiceId ? null : inv.invoiceId)}
                    style={{ cursor: 'pointer', background: selectedId === inv.invoiceId ? '#334155' : 'transparent', transition: 'background 0.15s' }}
                  >
                    <td style={{ ...tdStyle, fontWeight: 600, color: '#e2e8f0' }}>{inv.invoiceNumber}</td>
                    <td style={tdStyle}>{inv.customerName}</td>
                    <td style={{ ...tdStyle, color: '#94a3b8', fontFamily: 'monospace', fontSize: 12 }}>{inv.customerTin}</td>
                    <td style={{ ...tdStyle, color: '#94a3b8' }}>{formatDate(inv.invoiceDate)}</td>
                    <td style={{ ...tdStyle, color: '#94a3b8' }}>{formatDate(inv.dueDate)}</td>
                    <td style={tdStyle}>
                      <span style={{ background: statusColors[inv.status], color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>{inv.status}</span>
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700, color: '#38bdf8' }}>{formatCurrency(inv.grandTotal)}</td>
                    <td style={{ ...tdStyle, textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
                        {inv.status === 'DRAFT' && (
                          <>
                            <button onClick={() => openEdit(inv)} style={{ background: '#1e293b', border: '1px solid #475569', borderRadius: 4, color: '#94a3b8', padding: '4px 10px', fontSize: 11, cursor: 'pointer' }}>Edit</button>
                            <button onClick={() => handleValidate(inv)} disabled={validatingId === inv.invoiceId}
                              style={{ background: '#1e293b', border: '1px solid #475569', borderRadius: 4, color: '#38bdf8', padding: '4px 10px', fontSize: 11, cursor: 'pointer' }}>
                              {validatingId === inv.invoiceId ? '...' : 'Validate'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                  {selectedId === inv.invoiceId && (
                    <tr>
                      <td colSpan={8} style={{ padding: 0, borderBottom: '1px solid #334155' }}>
                        <div style={{ padding: '16px 24px', background: '#0f172a' }}>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
                            <div>
                              <h4 style={{ margin: '0 0 8px 0', fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Customer</h4>
                              <p style={{ margin: 0, fontSize: 13, color: '#e2e8f0' }}>{inv.customerName}</p>
                              <p style={{ margin: '2px 0', fontSize: 12, color: '#94a3b8' }}>{inv.customerAddress}</p>
                              <p style={{ margin: 0, fontSize: 12, color: '#94a3b8', fontFamily: 'monospace' }}>TIN: {inv.customerTin}</p>
                            </div>
                            <div>
                              <h4 style={{ margin: '0 0 8px 0', fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Details</h4>
                              <p style={{ margin: 0, fontSize: 12, color: '#94a3b8' }}>ID: <span style={{ color: '#38bdf8', fontFamily: 'monospace' }}>{inv.invoiceId}</span></p>
                              <p style={{ margin: '2px 0', fontSize: 12, color: '#94a3b8' }}>Version: {inv.version}</p>
                              {inv.notes && <p style={{ margin: '2px 0', fontSize: 12, color: '#94a3b8' }}>Notes: {inv.notes}</p>}
                            </div>
                          </div>

                          {validationErrors.length > 0 && editingId !== inv.invoiceId && (
                            <div style={{ background: '#450a0a', border: '1px solid #991b1b', borderRadius: 6, padding: 12, marginBottom: 16 }}>
                              <h4 style={{ margin: '0 0 8px 0', fontSize: 12, color: '#fca5a5' }}>Validation Errors</h4>
                              <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: '#fca5a5' }}>
                                {validationErrors.map((ve, idx) => <li key={idx}><strong>{ve.field}:</strong> {ve.message}</li>)}
                              </ul>
                            </div>
                          )}

                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                            <thead>
                              <tr style={{ color: '#64748b', borderBottom: '1px solid #334155' }}>
                                <th style={{ textAlign: 'left', padding: '6px 8px', width: 60 }}>Type</th>
                                <th style={{ textAlign: 'left', padding: '6px 8px' }}>Description</th>
                                <th style={{ textAlign: 'right', padding: '6px 8px' }}>Qty</th>
                                <th style={{ textAlign: 'right', padding: '6px 8px' }}>Price</th>
                                <th style={{ textAlign: 'right', padding: '6px 8px' }}>Amount</th>
                              </tr>
                            </thead>
                            <tbody>
                              {inv.lineItems.map((li, idx) => {
                                const isService = li.quantity === 1;
                                return (
                                  <tr key={idx} style={{ borderBottom: '1px solid #1e293b' }}>
                                    <td style={{ padding: '6px 8px' }}>
                                      <span style={{ background: isService ? '#8b5cf6' : '#3b82f6', color: '#fff', fontSize: 10, padding: '1px 6px', borderRadius: 3, fontWeight: 600 }}>{isService ? 'SVC' : 'GOODS'}</span>
                                    </td>
                                    <td style={{ padding: '6px 8px', color: '#e2e8f0' }}>{li.description}</td>
                                    <td style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>{isService ? '\u2014' : li.quantity}</td>
                                    <td style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>{formatCurrency(li.unitPrice)}</td>
                                    <td style={{ padding: '6px 8px', textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(li.amount)}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot>
                              <tr><td colSpan={4} style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>Subtotal</td><td style={{ padding: '6px 8px', textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(inv.subtotal)}</td></tr>
                              <tr><td colSpan={4} style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>VAT ({(inv.vatRate * 100).toFixed(0)}%)</td><td style={{ padding: '6px 8px', textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(inv.vatAmount)}</td></tr>
                              <tr><td colSpan={4} style={{ padding: '6px 8px', textAlign: 'right', color: '#38bdf8', fontWeight: 700, fontSize: 13 }}>Grand Total</td><td style={{ padding: '6px 8px', textAlign: 'right', color: '#38bdf8', fontWeight: 700 }}>{formatCurrency(inv.grandTotal)}</td></tr>
                            </tfoot>
                          </table>

                          {(inv.outstandingAmount !== undefined || inv.paymentStatus) && (
                            <div style={{ display: 'flex', gap: 24, alignItems: 'center', marginTop: 16, padding: '12px 16px', background: '#1e293b', borderRadius: 8, border: '1px solid #334155' }}>
                              <div>
                                <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Status</div>
                                <span style={{ background: paymentStatusColors[inv.paymentStatus || 'UNPAID'], color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600, marginTop: 4 }}>
                                  {inv.paymentStatus || 'UNPAID'}
                                </span>
                              </div>
                              <div>
                                <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Applied</div>
                                <div style={{ fontSize: 14, fontWeight: 600, color: '#e2e8f0', marginTop: 4 }}>{formatCurrency(inv.appliedAmount || 0)}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Outstanding</div>
                                <div style={{ fontSize: 14, fontWeight: 700, color: (inv.outstandingAmount || 0) > 0 ? '#fbbf24' : '#4ade80', marginTop: 4 }}>{formatCurrency(inv.outstandingAmount || 0)}</div>
                              </div>
                            </div>
                          )}

                          <div style={{ marginTop: 20 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                              <h4 style={{ margin: 0, fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Collections / Payments</h4>
                              <button
                                onClick={() => openPaymentForm(inv)}
                                disabled={(inv.outstandingAmount || 0) <= 0}
                                style={{ background: '#16a34a', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 14px', fontSize: 12, fontWeight: 600, cursor: (inv.outstandingAmount || 0) > 0 ? 'pointer' : 'not-allowed', opacity: (inv.outstandingAmount || 0) > 0 ? 1 : 0.5 }}
                              >
                                + Record Payment
                              </button>
                            </div>

                            {paymentsLoading === inv.invoiceId ? (
                              <p style={{ color: '#94a3b8', fontSize: 12, margin: 0 }}>Loading payments...</p>
                            ) : (paymentsByInvoice[inv.invoiceId] || []).length === 0 ? (
                              <p style={{ color: '#64748b', fontSize: 12, margin: 0 }}>No payments recorded for this invoice.</p>
                            ) : (
                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                                <thead>
                                  <tr style={{ color: '#64748b', borderBottom: '1px solid #334155' }}>
                                    <th style={{ textAlign: 'left', padding: '6px 8px' }}>Date</th>
                                    <th style={{ textAlign: 'left', padding: '6px 8px' }}>Method</th>
                                    <th style={{ textAlign: 'left', padding: '6px 8px' }}>Reference</th>
                                    <th style={{ textAlign: 'right', padding: '6px 8px' }}>Cash</th>
                                    <th style={{ textAlign: 'right', padding: '6px 8px' }}>EWT</th>
                                    <th style={{ textAlign: 'right', padding: '6px 8px' }}>Applied</th>
                                    <th style={{ textAlign: 'left', padding: '6px 8px' }}>2307</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(paymentsByInvoice[inv.invoiceId] || []).map((p) => (
                                    <tr key={p.paymentId} style={{ borderBottom: '1px solid #1e293b' }}>
                                      <td style={{ padding: '6px 8px', color: '#94a3b8' }}>{formatDate(p.paymentDate)}</td>
                                      <td style={{ padding: '6px 8px', color: '#e2e8f0' }}>{paymentMethodLabels[p.paymentMethod]}</td>
                                      <td style={{ padding: '6px 8px', color: '#94a3b8', fontFamily: 'monospace', fontSize: 11 }}>{p.referenceNumber || '\u2014'}</td>
                                      <td style={{ padding: '6px 8px', textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(p.amount)}</td>
                                      <td style={{ padding: '6px 8px', textAlign: 'right', color: p.ewtAmount > 0 ? '#fbbf24' : '#64748b' }}>{p.ewtAmount > 0 ? formatCurrency(p.ewtAmount) : '\u2014'}</td>
                                      <td style={{ padding: '6px 8px', textAlign: 'right', color: '#38bdf8', fontWeight: 600 }}>{formatCurrency(p.appliedAmount)}</td>
                                      <td style={{ padding: '6px 8px', color: '#94a3b8' }}>
                                        {p.bir2307 ? (
                                          <span style={{ background: p.bir2307.status === 'RECEIVED' ? '#065f46' : '#b45309', color: '#fff', fontSize: 10, padding: '1px 6px', borderRadius: 3, fontWeight: 600 }}>
                                            {p.bir2307.status === 'RECEIVED' ? `2307: ${p.bir2307.referenceNumber || 'RECEIVED'}` : '2307: EXPECTED'}
                                          </span>
                                        ) : '\u2014'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showForm && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }} onClick={resetForm}>
          <div style={{ background: '#1e293b', borderRadius: 12, padding: 28, width: '90%', maxWidth: 640, maxHeight: '90vh', overflowY: 'auto', border: '1px solid #334155' }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 20px 0', color: '#f8fafc' }}>
              {editingId ? 'Edit Invoice' : 'New Invoice'}
            </h2>
            <form onSubmit={editingId ? handleEdit : handleCreate}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={labelStyle}>Customer Name *</label>
                  <input name="customerName" value={form.customerName} onChange={handleFormChange} style={inputStyle} placeholder="Customer name" />
                </div>
                <div>
                  <label style={labelStyle}>Customer TIN *</label>
                  <input name="customerTin" value={form.customerTin} onChange={handleFormChange} style={inputStyle} placeholder="000-000-000-000" />
                </div>
              </div>
              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle}>Customer Address *</label>
                <input name="customerAddress" value={form.customerAddress} onChange={handleFormChange} style={inputStyle} placeholder="Full address" />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={labelStyle}>VAT Rate *</label>
                  <input name="vatRate" value={form.vatRate} onChange={handleFormChange} style={inputStyle} placeholder="0.12" />
                </div>
                <div>
                  <label style={labelStyle}>Invoice Date *</label>
                  <input name="invoiceDate" type="date" value={form.invoiceDate} onChange={handleFormChange} style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Due Date *</label>
                  <input name="dueDate" type="date" value={form.dueDate} onChange={handleFormChange} style={inputStyle} />
                </div>
              </div>

              <div style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <label style={labelStyle}>Line Items *</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" onClick={() => addLineItem('item')} style={{ background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 10px', fontSize: 11, cursor: 'pointer' }}>+ Item</button>
                    <button type="button" onClick={() => addLineItem('service')} style={{ background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 10px', fontSize: 11, cursor: 'pointer' }}>+ Service</button>
                  </div>
                </div>
                {lineItems.map((li, idx) => (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: li.type === 'item' ? '70px 3fr 1fr 1fr 36px' : '70px 3fr 1fr 36px', gap: 8, marginBottom: 6, alignItems: 'center' }}>
                    <span
                      onClick={() => setLineItems((prev) => { const n = [...prev]; n[idx] = { ...n[idx], type: n[idx].type === 'item' ? 'service' : 'item', quantity: '1' }; return n; })}
                      style={{ background: li.type === 'item' ? '#3b82f6' : '#8b5cf6', color: '#fff', fontSize: 10, padding: '3px 8px', borderRadius: 4, fontWeight: 600, cursor: 'pointer', textAlign: 'center', textTransform: 'uppercase' }}
                    >
                      {li.type}
                    </span>
                    <input value={li.description} onChange={(e) => handleLineItemChange(idx, 'description', e.target.value)} style={inputStyle} placeholder="Description" />
                    {li.type === 'item' ? (
                      <>
                        <input type="number" min="1" value={li.quantity} onChange={(e) => handleLineItemChange(idx, 'quantity', e.target.value)} style={inputStyle} placeholder="Qty" />
                        <input type="number" min="0" step="0.01" value={li.unitPrice} onChange={(e) => handleLineItemChange(idx, 'unitPrice', e.target.value)} style={inputStyle} placeholder="Price" />
                      </>
                    ) : (
                      <input type="number" min="0" step="0.01" value={li.unitPrice} onChange={(e) => handleLineItemChange(idx, 'unitPrice', e.target.value)} style={inputStyle} placeholder="Service fee" />
                    )}
                    <button type="button" onClick={() => removeLineItem(idx)} disabled={lineItems.length <= 1} style={{ background: 'transparent', border: 'none', color: '#ef4444', fontSize: 18, cursor: 'pointer', padding: 0 }}>&times;</button>
                  </div>
                ))}
              </div>

              <div style={{ background: '#0f172a', borderRadius: 6, padding: 12, marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}><span>Subtotal</span><span>{formatCurrency(calcSubtotal())}</span></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}><span>VAT ({(parseFloat(form.vatRate || '0') * 100).toFixed(0)}%)</span><span>{formatCurrency(calcVat())}</span></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700, color: '#38bdf8' }}><span>Grand Total</span><span>{formatCurrency(calcGrandTotal())}</span></div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle}>Notes (optional)</label>
                <textarea name="notes" value={form.notes} onChange={handleFormChange} style={{ ...inputStyle, resize: 'vertical', minHeight: 60 }} placeholder="Additional notes" />
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" onClick={resetForm} style={{ background: '#334155', border: 'none', color: '#94a3b8', padding: '10px 20px', borderRadius: 6, fontSize: 13, cursor: 'pointer' }}>Cancel</button>
                <button type="submit" disabled={saving} style={{ background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 6, padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: saving ? 'not-allowed' : 'pointer' }}>
                  {saving ? 'Saving...' : editingId ? 'Update Invoice' : 'Create Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showPaymentForm && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1001 }} onClick={closePaymentForm}>
          <div style={{ background: '#1e293b', borderRadius: 12, padding: 28, width: '90%', maxWidth: 560, maxHeight: '90vh', overflowY: 'auto', border: '1px solid #334155' }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 20px 0', color: '#f8fafc' }}>Record Payment</h2>

            {paymentsError && (
              <div style={{ background: '#450a0a', border: '1px solid #991b1b', color: '#fca5a5', padding: '10px 14px', borderRadius: 6, fontSize: 12, marginBottom: 16 }}>{paymentsError}</div>
            )}

            <form onSubmit={handleRecordPayment}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={labelStyle}>Payment Date *</label>
                  <input name="paymentDate" type="date" value={paymentForm.paymentDate} onChange={handlePaymentFormChange} style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Amount (Cash Received) *</label>
                  <input name="amount" type="number" min="0" step="0.01" value={paymentForm.amount} onChange={handlePaymentFormChange} style={inputStyle} placeholder="0.00" />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={labelStyle}>Payment Method *</label>
                  <select name="paymentMethod" value={paymentForm.paymentMethod} onChange={handlePaymentFormChange} style={inputStyle}>
                    {(Object.keys(paymentMethodLabels) as PaymentMethod[]).map((m) => (
                      <option key={m} value={m}>{paymentMethodLabels[m]}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Payment / Reference Number</label>
                  <input name="referenceNumber" value={paymentForm.referenceNumber} onChange={handlePaymentFormChange} style={inputStyle} placeholder="e.g. PAY-001" />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={labelStyle}>EWT Amount (if withheld)</label>
                  <input name="ewtAmount" type="number" min="0" step="0.01" value={paymentForm.ewtAmount} onChange={handlePaymentFormChange} style={inputStyle} placeholder="0.00" />
                </div>
                <div>
                  <label style={labelStyle}>EWT Rate (0.02 = 2%)</label>
                  <input name="ewtRate" type="number" min="0" max="1" step="0.001" value={paymentForm.ewtRate} onChange={handlePaymentFormChange} style={inputStyle} placeholder="e.g. 0.02" />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={labelStyle}>BIR 2307 Status</label>
                  <select name="bir2307Status" value={paymentForm.bir2307Status} onChange={handlePaymentFormChange} style={inputStyle}>
                    <option value="">N/A</option>
                    <option value="EXPECTED">Expected</option>
                    <option value="RECEIVED">Received</option>
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>2307 Reference Number</label>
                  <input name="bir2307ReferenceNumber" value={paymentForm.bir2307ReferenceNumber} onChange={handlePaymentFormChange} style={inputStyle} placeholder="e.g. 2307-2026-0001" />
                </div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle}>2307 Tax Period (optional)</label>
                <input name="bir2307TaxPeriod" value={paymentForm.bir2307TaxPeriod} onChange={handlePaymentFormChange} style={inputStyle} placeholder="e.g. 2026-07" />
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle}>Notes (optional)</label>
                <textarea name="notes" value={paymentForm.notes} onChange={handlePaymentFormChange} style={{ ...inputStyle, resize: 'vertical', minHeight: 50 }} placeholder="Additional notes" />
              </div>

              <div style={{ background: '#0f172a', borderRadius: 6, padding: 12, marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}>
                  <span>EWT withheld</span>
                  <span>{formatCurrency(parseFloat(paymentForm.ewtAmount || '0') || 0)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700, color: '#38bdf8' }}>
                  <span>Total applied to invoice</span>
                  <span>{formatCurrency(((parseFloat(paymentForm.amount || '0') || 0) + (parseFloat(paymentForm.ewtAmount || '0') || 0)))}</span>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" onClick={closePaymentForm} style={{ background: '#334155', border: 'none', color: '#94a3b8', padding: '10px 20px', borderRadius: 6, fontSize: 13, cursor: 'pointer' }}>Cancel</button>
                <button type="submit" disabled={recordingPayment} style={{ background: '#16a34a', color: '#fff', border: 'none', borderRadius: 6, padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: recordingPayment ? 'not-allowed' : 'pointer' }}>
                  {recordingPayment ? 'Recording...' : 'Record Payment'}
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
  background: '#0f172a', border: '1px solid #334155', borderRadius: 4, padding: '8px 12px', color: '#f1f5f9', fontSize: 13, width: '100%', boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4, fontWeight: 500,
};
