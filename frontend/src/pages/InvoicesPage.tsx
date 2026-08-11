import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import { validateTIN } from '../utils/validation/tin';
import { useAuth } from '../contexts/AuthHook';
import { useRBAC } from '../hooks/useRBAC';
import CustomerAutocomplete, { type CustomerItem } from '../components/CustomerAutocomplete';
import CreditDebitMemoModal from '../components/CreditDebitMemoModal';
import type { ApiResponse, InvoicePdfResponse, Memo, MemoType } from '../types';

type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'VOID';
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
  totalCreditMemos?: number;
  totalDebitMemos?: number;
  netPayableBalance?: number;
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
  VOID: '#6b7280',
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
  const { user } = useAuth();
  const {
    canEditSalesInvoice,
    canIssueSalesInvoice,
    canRecordPayments,
    canIssueMemos,
  } = useRBAC();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | 'ALL'>('ALL');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>([]);
  const [validatingId, setValidatingId] = useState<string | null>(null);
  const [validatedSuccess, setValidatedSuccess] = useState<boolean | null>(null);

  // Sales-invoice PDF (SI-08) states
  const [pdfLoading, setPdfLoading] = useState<{ invoiceId: string; action: 'view' | 'download' } | null>(null);
  const [pdfBlocked, setPdfBlocked] = useState<{ invoiceId: string; url: string } | null>(null);

  // Company, Seller Profile, and BIR Series States
  const [companyId, setCompanyId] = useState<string>('COMP01');
  const [sellerAddress, setSellerAddress] = useState<string>('');
  const [activeSeries, setActiveSeries] = useState<any[]>([]);
  const [issuingId, setIssuingId] = useState<string | null>(null);
  const [isPaidUpfront, setIsPaidUpfront] = useState<boolean>(false);

  // Payments States
  const [paymentsByInvoice, setPaymentsByInvoice] = useState<Record<string, Payment[]>>({});
  const [paymentsLoading, setPaymentsLoading] = useState<string | null>(null);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [paymentInvoiceId, setPaymentInvoiceId] = useState<string | null>(null);
  const [recordingPayment, setRecordingPayment] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState<string | null>(null);

  // Credit / Debit Memo States
  const [memoInvoice, setMemoInvoice] = useState<Invoice | null>(null);
  const [memoType, setMemoType] = useState<MemoType>('CREDIT');
  const [memosByInvoice, setMemosByInvoice] = useState<Record<string, Memo[]>>({});
  const [memosLoading, setMemosLoading] = useState<string | null>(null);
  const [memosError, setMemosError] = useState<string | null>(null);
  const [memoSuccess, setMemoSuccess] = useState<string | null>(null);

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
    invoiceDate: new Date().toISOString().slice(0, 10),
    dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    notes: '',
  });
  const [lineItems, setLineItems] = useState<LineItemInput[]>([{ ...emptyLineItem }]);

  // Resolve Seller Profile Company Context & Default Business Address
  useEffect(() => {
    const profileId = localStorage.getItem('sellerProfileId');
    if (profileId) {
      setCompanyId(profileId);
      api.getProfile(profileId).then((res) => {
        if (res.success && res.data?.registeredAddress) {
          const addr = res.data.registeredAddress;
          setSellerAddress(addr);
          setForm((prev) => ({
            ...prev,
            customerAddress: prev.customerAddress || addr,
          }));
        }
      }).catch(() => { });
    } else {
      api.getActiveProfile().then((res) => {
        if (res.success && res.data) {
          setCompanyId(res.data.profileId);
          localStorage.setItem('sellerProfileId', res.data.profileId);
          if (res.data.registeredAddress) {
            const addr = res.data.registeredAddress;
            setSellerAddress(addr);
            setForm((prev) => ({
              ...prev,
              customerAddress: prev.customerAddress || addr,
            }));
          }
        }
      }).catch(() => { });
    }
  }, []);

  // Dynamically resolve active VAT tax rate when opening form or changing invoiceDate
  useEffect(() => {
    if (!showForm || editingId) return;
    if (!form.invoiceDate) return;

    api.getTaxRate({ rateType: 'VAT', asOfDate: form.invoiceDate })
      .then((res) => {
        if (res.success && res.data && typeof res.data.rate === 'number') {
          const resolvedStr = String(res.data.rate);
          setForm((prev) => ({ ...prev, vatRate: resolvedStr }));
        }
      })
      .catch(() => {
        // Fallback gracefully if offline
      });
  }, [showForm, editingId, form.invoiceDate]);

  // Fetch active invoice series registers
  const fetchActiveSeries = useCallback(async () => {
    if (!companyId) return;
    try {
      const res = await api.listInvoiceSeries(companyId);
      if (res.success && Array.isArray(res.data)) {
        setActiveSeries(res.data.filter((s: any) => s.status === 'ACTIVE'));
      }
    } catch {
      // Ignore series fetch errors gracefully
    }
  }, [companyId]);

  useEffect(() => {
    fetchActiveSeries();
  }, [fetchActiveSeries]);

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listInvoicesV2({});
      setInvoices(res.success && res.data?.invoices ? res.data.invoices : []);
    } catch (err: any) {
      setError(err.message || 'Failed to load invoices');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchInvoices(); }, [fetchInvoices]);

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

  // Handle Automatic BIR Invoice Series Number Issuance
  const handleIssueInvoice = async (inv: Invoice) => {
    setError(null);
    setSuccessMsg(null);

    // Fetch active series registers
    let seriesToUse = activeSeries;
    if (seriesToUse.length === 0) {
      try {
        const res = await api.listInvoiceSeries(companyId);
        if (res.success && Array.isArray(res.data)) {
          seriesToUse = res.data.filter((s: any) => s.status === 'ACTIVE');
          setActiveSeries(seriesToUse);
        }
      } catch {
        // Fallback
      }
    }

    if (seriesToUse.length === 0) {
      setError(
        `No ACTIVE BIR Invoice Series register configured for Company ID ${companyId}. Please go to the Invoice Series page and activate an Authority to Print (ATP) register first.`
      );
      return;
    }

    // Default to first active series matching SALES_INVOICE or generic active series
    const series = seriesToUse.find((s) => s.document_type === 'SALES_INVOICE') || seriesToUse[0];

    const confirmIssue = window.confirm(
      `Are you sure you want to issue this sales invoice for ${inv.customerName}? This will consume the next available BIR sequence number from register "${series.series_prefix || series.document_type}" (Next: #${series.next_number}).`
    );
    if (!confirmIssue) return;

    setIssuingId(inv.invoiceId);
    try {
      // 0. Re-fetch fresh invoice from server to obtain latest version number before issuing
      let latestVersion = inv.version;
      try {
        const freshRes = await api.getInvoiceV2(inv.invoiceId);
        if (freshRes.success && freshRes.data?.version) {
          latestVersion = freshRes.data.version;
          if (freshRes.data.status !== 'DRAFT') {
            throw new Error(`Invoice is already in ${freshRes.data.status} status.`);
          }
        }
      } catch (err: any) {
        if (err.message?.includes('already in')) throw err;
      }

      // 1. Issue atomic number from series service
      const issueRes = await api.issueInvoiceNumber(series.id, companyId, { invoiceId: inv.invoiceId });
      if (!issueRes.success || !issueRes.data) {
        throw new Error(issueRes.error || issueRes.message || 'Failed to issue number from BIR series register.');
      }

      const formattedNumber =
        issueRes.data.formattedNumber ||
        issueRes.data.formatted_number ||
        (issueRes.data.issuedNumber !== undefined ? String(issueRes.data.issuedNumber) : undefined) ||
        (issueRes.data.issued_number !== undefined ? String(issueRes.data.issued_number) : undefined);

      if (!formattedNumber || formattedNumber === 'undefined') {
        throw new Error('Series service did not return a valid formatted invoice number.');
      }

      // 2. Issue invoice in backend invoice-service (transitions status to ISSUED & sets invoiceNumber)
      let updateRes = await api.issueInvoiceV2(
        inv.invoiceId,
        latestVersion,
        { invoiceNumber: formattedNumber }
      );

      // 3. Robust Retry Strategy: If 409 Conflict occurred (version mismatch), re-fetch fresh version and retry issue once
      if (!updateRes.success) {
        const retryFresh = await api.getInvoiceV2(inv.invoiceId);
        if (retryFresh.success && retryFresh.data?.version) {
          updateRes = await api.issueInvoiceV2(
            inv.invoiceId,
            retryFresh.data.version,
            { invoiceNumber: formattedNumber }
          );
        }
      }

      if (updateRes.success && updateRes.data) {
        setSuccessMsg(`Invoice successfully issued with official BIR Number: ${formattedNumber}`);
        fetchInvoices();
        fetchActiveSeries();
      } else {
        throw new Error(updateRes.error || updateRes.message || 'Failed to update invoice status to ISSUED');
      }
    } catch (err: any) {
      setError(err.message || 'Error issuing BIR invoice sequence number.');
    } finally {
      setIssuingId(null);
    }
  };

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

  // Helper to auto-calculate EWT Withholding (1% Goods or 2% Services)
  const applyEwtRate = (ratePercent: number) => {
    const baseAmount = parseFloat(paymentForm.amount || '0');
    if (isNaN(baseAmount) || baseAmount <= 0) return;
    const rateDecimal = ratePercent / 100;
    const computedEwt = Math.round(baseAmount * rateDecimal * 100) / 100;
    setPaymentForm((prev) => ({
      ...prev,
      ewtRate: String(rateDecimal),
      ewtAmount: String(computedEwt),
      bir2307Status: prev.bir2307Status || 'EXPECTED',
    }));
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

  const loadMemos = useCallback(async (invoiceId: string) => {
    setMemosLoading(invoiceId);
    setMemosError(null);
    try {
      const res = await api.getInvoiceMemos(invoiceId);
      const memos: Memo[] =
        res.success && Array.isArray(res.data) ? res.data : [];
      setMemosByInvoice((prev) => ({ ...prev, [invoiceId]: memos }));
      if (!res.success || !Array.isArray(res.data)) {
        setMemosError(res.error || 'Failed to load memo history');
      }
    } catch (err: any) {
      setMemosByInvoice((prev) => ({ ...prev, [invoiceId]: [] }));
      setMemosError(err.message || 'Failed to load memo history');
    } finally {
      setMemosLoading(null);
    }
  }, []);

  useEffect(() => {
    if (selectedId && memosByInvoice[selectedId] === undefined && !memosLoading) {
      loadMemos(selectedId);
    }
  }, [selectedId, memosByInvoice, memosLoading, loadMemos]);

  const openMemoModal = (inv: Invoice, type: MemoType) => {
    setError(null);
    setMemoType(type);
    setMemoInvoice(inv);
  };

  const closeMemoModal = () => {
    setMemoInvoice(null);
  };

  const handleMemoIssued = async (memo: Memo) => {
    const invoiceId = memo.originalInvoiceId;

    // Ensure the newly-created memo appears immediately (GSI propagation is
    // eventually consistent) and refresh memo history in the background.
    setMemosByInvoice((prev) => ({
      ...prev,
      [invoiceId]: [
        memo,
        ...(prev[invoiceId] || []).filter((m) => m.memoId !== memo.memoId),
      ],
    }));
    void loadMemos(invoiceId);

    // The backend updates the invoice's memo balances (totalCreditMemos,
    // totalDebitMemos, netPayableBalance) — re-fetch the authoritative invoice.
    try {
      const freshRes = await api.getInvoiceV2(invoiceId);
      if (freshRes.success && freshRes.data) {
        setInvoices((prev) =>
          prev.map((inv) => (inv.invoiceId === invoiceId ? freshRes.data : inv))
        );
      }
    } catch {
      // Keep the existing row data if the refresh fails.
    }

    setMemoSuccess(
      `${memo.type === 'CREDIT' ? 'Credit Memo' : 'Debit Memo'} ${memo.memoNumber} issued successfully. ` +
        `Adjustment: ${formatCurrency(memo.totalAdjustmentAmount)}`
    );
    setTimeout(() => setMemoSuccess(null), 6000);
    closeMemoModal();
  };

  const resetForm = () => {
    setForm({
      customerName: '',
      customerAddress: sellerAddress,
      customerTin: '',
      vatRate: '0.12',
      invoiceDate: new Date().toISOString().slice(0, 10),
      dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      notes: '',
    });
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
    if (!form.customerTin || !form.customerTin.trim()) {
      return 'Customer TIN is required for BIR-compliant sales invoices. Please select a customer with a registered TIN or enter the TIN manually.';
    }
    const tinResult = validateTIN(form.customerTin);
    if (!tinResult.valid) return `Customer TIN: ${tinResult.message}`;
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
      const formattedTin = form.customerTin && form.customerTin.trim()
        ? (validateTIN(form.customerTin).normalized || form.customerTin)
        : '';

      const res = await api.createInvoiceV2({
        customerName: form.customerName,
        customerAddress: form.customerAddress,
        customerTin: formattedTin,
        lineItems: mapLineItems(),
        vatRate: parseFloat(form.vatRate),
        invoiceDate: form.invoiceDate,
        dueDate: form.dueDate,
        notes: form.notes || undefined,
      });

      if (res.success && res.data) {
        let createdInv = res.data;
        if (isPaidUpfront) {
          try {
            const payRes = await api.recordPaymentV2(createdInv.invoiceId, {
              paymentDate: form.invoiceDate,
              amount: createdInv.grandTotal,
              paymentMethod: 'CASH',
              notes: 'Immediate Cash Sale Payment (Paid Upfront)',
            });
            if (payRes.success && payRes.data?.invoice) {
              createdInv = payRes.data.invoice;
            }
          } catch {
            // Ignore payment auto-record errors
          }
        }
        setInvoices((prev) => [createdInv, ...prev]);
        resetForm();
        setIsPaidUpfront(false);
        setSuccessMsg(isPaidUpfront ? 'Sales invoice created and marked as PAID upfront.' : 'Sales invoice draft created successfully.');
      } else {
        const errMsg = res.error || res.message || (res.details ? JSON.stringify(res.details) : 'Failed to create invoice');
        alert(errMsg);
      }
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
      const formattedTin = form.customerTin && form.customerTin.trim()
        ? (validateTIN(form.customerTin).normalized || form.customerTin)
        : '';

      const res = await api.updateInvoiceV2(editingId, {
        customerName: form.customerName,
        customerAddress: form.customerAddress,
        customerTin: formattedTin,
        lineItems: mapLineItems(),
        vatRate: parseFloat(form.vatRate),
        invoiceDate: form.invoiceDate,
        dueDate: form.dueDate,
        notes: form.notes || undefined,
      }, target.version);

      if (res.success && res.data) {
        setInvoices((prev) => prev.map((inv) => (inv.invoiceId === editingId ? res.data : inv)));
        resetForm();
        setSuccessMsg('Invoice draft updated successfully.');
      } else {
        alert(res.error || 'Failed to update invoice');
      }
    } catch (err: any) { alert(err.message || 'Failed to update invoice'); }
    finally { setSaving(false); }
  };

  const openEdit = (inv: Invoice) => {
    setEditingId(inv.invoiceId);
    setForm({
      customerName: inv.customerName,
      customerAddress: inv.customerAddress,
      customerTin: inv.customerTin,
      vatRate: String(inv.vatRate),
      invoiceDate: inv.invoiceDate,
      dueDate: inv.dueDate,
      notes: inv.notes || '',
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

  // Map known backend error codes from GET /sales-invoices/:invoiceId/pdf to
  // user-friendly messages without exposing internal backend details.
  const pdfErrorMessage = (res: ApiResponse<InvoicePdfResponse> | undefined): string => {
    const code = res?.code;
    if (code === 'INVOICE_NOT_ISSUED') {
      return 'This invoice has not been issued yet. Please issue the invoice before generating its PDF.';
    }
    if (code === 'COMPANY_PROFILE_NOT_CONFIGURED') {
      return 'Company profile is not configured. Please complete the company profile before generating the invoice PDF.';
    }
    if (code === 'NOT_FOUND') {
      return 'Invoice not found. Please refresh the page and try again.';
    }
    return 'Unable to generate the invoice PDF. Please try again.';
  };

  // GET /sales-invoices/:invoiceId/pdf returns a short-lived presigned S3 URL
  // whose response already carries Content-Disposition: attachment. Viewing
  // therefore fetches the bytes as a blob (S3 CORS allows GET) and loads the
  // object URL into a popup so the browser renders the PDF inline, while
  // Download navigates straight to the presigned URL to save the file.
  const handleViewPdf = async (inv: Invoice) => {
    if (pdfLoading) return;
    setError(null);
    setPdfBlocked(null);
    setPdfLoading({ invoiceId: inv.invoiceId, action: 'view' });

    // Open a blank popup synchronously (within the user gesture) so the browser
    // does not block it once the async API + blob fetch resolves.
    const pdfWindow = window.open('', '_blank');
    if (pdfWindow) {
      pdfWindow.document.write(
        '<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;font-family:system-ui,sans-serif;background:#0f172a;color:#94a3b8;font-size:14px">Generating invoice PDF...</body></html>'
      );
    }

    try {
      const res = await api.getInvoicePdf(inv.invoiceId);
      if (!(res.success && res.data?.downloadUrl)) {
        setError(pdfErrorMessage(res));
        if (pdfWindow) pdfWindow.close();
        return;
      }

      const response = await fetch(res.data.downloadUrl);
      if (!response.ok) throw new Error('PDF download failed');
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);

      if (pdfWindow) {
        pdfWindow.document.open();
        pdfWindow.document.write(
          `<!doctype html><html><body style="margin:0;height:100vh"><iframe src="${objectUrl}" style="width:100vw;height:100vh;border:0"></iframe></body></html>`
        );
        pdfWindow.document.close();
        // The popup renders the blob (object URLs carry no Content-Disposition),
        // so release it once the iframe has had time to load it.
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      } else {
        setPdfBlocked({ invoiceId: inv.invoiceId, url: res.data.downloadUrl });
      }
    } catch {
      setError('Unable to generate the invoice PDF. Please try again.');
      if (pdfWindow) pdfWindow.close();
    } finally {
      setPdfLoading(null);
    }
  };

  const handleDownloadPdf = async (inv: Invoice) => {
    if (pdfLoading) return;
    setError(null);
    setPdfBlocked(null);
    setPdfLoading({ invoiceId: inv.invoiceId, action: 'download' });

    try {
      const res = await api.getInvoicePdf(inv.invoiceId);
      if (res.success && res.data?.downloadUrl) {
        // The presigned URL already returns Content-Disposition: attachment, so
        // clicking it saves the file with the server-provided filename.
        const a = document.createElement('a');
        a.href = res.data.downloadUrl;
        a.download = res.data.fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        setError(pdfErrorMessage(res));
      }
    } catch {
      setError('Unable to generate the invoice PDF. Please try again.');
    } finally {
      setPdfLoading(null);
    }
  };

  const formatCurrency = (n: number): string => '₱' + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const formatDate = (d: string): string => {
    const parsed = new Date(d);
    return isNaN(parsed.getTime()) ? d : parsed.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  // Memo history helpers. Net adjusted invoice totals are derived from the
  // backend's memo records using the same formula the memo service persists on
  // the invoice (grandTotal - credit memos + debit memos); the backend does not
  // expose these on the invoice read model.
  const invoiceMemoTotals = (inv: Invoice) => {
    const memos = memosByInvoice[inv.invoiceId] || [];
    const credits = memos.filter((m) => m.type === 'CREDIT').reduce((s, m) => s + m.totalAdjustmentAmount, 0);
    const debits = memos.filter((m) => m.type === 'DEBIT').reduce((s, m) => s + m.totalAdjustmentAmount, 0);
    const netAdjusted = Math.round((inv.grandTotal - credits + debits) * 100) / 100;
    return { credits, debits, netAdjusted };
  };

  const memoHistoryCards = (inv: Invoice): Array<{ memo: Memo; netTotal: number }> => {
    const memos = [...(memosByInvoice[inv.invoiceId] || [])]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    let runningTotal = inv.grandTotal || 0;
    return memos.map((m) => {
      runningTotal = Math.round((runningTotal + (m.type === 'CREDIT' ? -m.totalAdjustmentAmount : m.totalAdjustmentAmount)) * 100) / 100;
      return { memo: m, netTotal: runningTotal };
    });
  };

  const filtered = statusFilter === 'ALL' ? invoices : invoices.filter((inv) => inv.status === statusFilter);

  const canEdit = user?.role === 'Admin' || user?.role === 'Accountant' || user?.role === 'Encoder' || !user?.role;

  return (
    <div style={{ color: '#f1f5f9', maxWidth: 1100, margin: '0 auto', paddingBottom: 40 }}>
      {/* Header Banner */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>
            Sales Invoices
          </h1>
          <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>
            Create draft sales invoices, auto-fill B2B customer TINs, and issue official BIR sequence numbers.
          </p>
        </div>
        {canEdit && (
          <button onClick={() => { resetForm(); setShowForm(true); }} style={primaryBtnStyle}>
            + Create Invoice
          </button>
        )}
      </div>

      {/* Alert Messages */}
      {error && (
        <div style={{ background: '#451a03', border: '1px solid #f59e0b', color: '#fef3c7', padding: '12px 16px', borderRadius: 6, marginBottom: 20, fontSize: 13 }}>
          <strong>Error:</strong> {error}
        </div>
      )}

      {pdfBlocked && (
        <div style={{ background: '#451a03', border: '1px solid #f59e0b', color: '#fef3c7', padding: '12px 16px', borderRadius: 6, marginBottom: 20, fontSize: 13 }}>
          <strong>Popup blocked:</strong> Your browser blocked opening the invoice PDF.{' '}
          <a href={pdfBlocked.url} target="_blank" rel="noopener noreferrer" style={{ color: '#fde047', fontWeight: 700 }}>
            Open the PDF now
          </a>
        </div>
      )}

      {successMsg && (
        <div style={{ background: '#064e3b', border: '1px solid #34d399', color: '#a7f3d0', padding: '12px 16px', borderRadius: 6, marginBottom: 20, fontSize: 13 }}>
          <strong>Success:</strong> {successMsg}
        </div>
      )}

      {paymentSuccess && (
        <div style={{ background: '#064e3b', border: '1px solid #34d399', color: '#a7f3d0', padding: '12px 16px', borderRadius: 6, marginBottom: 20, fontSize: 13 }}>
          {paymentSuccess}
        </div>
      )}

      {memoSuccess && (
        <div style={{ background: '#064e3b', border: '1px solid #34d399', color: '#a7f3d0', padding: '12px 16px', borderRadius: 6, marginBottom: 20, fontSize: 13 }}>
          <strong>Success:</strong> {memoSuccess}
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

      {/* Filter Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {(['ALL', 'DRAFT', 'ISSUED', 'VOID'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setStatusFilter(tab)}
            style={{
              background: statusFilter === tab ? '#3b82f6' : '#1e293b',
              color: '#fff', border: '1px solid #334155', borderRadius: 6, padding: '6px 16px', fontSize: 13, fontWeight: 500, cursor: 'pointer',
            }}
          >
            {tab === 'ALL' ? 'All Invoices' : tab}
            {tab !== 'ALL' && <span style={{ marginLeft: 6, fontSize: 11, opacity: 0.7 }}>({invoices.filter((i) => i.status === tab).length})</span>}
          </button>
        ))}
      </div>

      {loading ? (
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 40, textAlign: 'center', color: '#94a3b8' }}>
          Loading sales invoices...
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 60, background: '#1e293b', borderRadius: 12, border: '1px solid #334155' }}>
          <p style={{ color: '#64748b', fontSize: 16, margin: '0 0 8px 0' }}>No invoices found</p>
          <p style={{ color: '#475569', fontSize: 13, margin: 0 }}>Create a new sales invoice draft to get started.</p>
        </div>
      ) : (
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#0f172a' }}>
                {['Invoice #', 'Customer Name', 'TIN Status', 'Date', 'Due Date', 'Status', 'Grand Total', 'Actions'].map((h, i) => (
                  <th key={h} style={i === 6 ? { ...thStyle, textAlign: 'right' } : i === 7 ? { ...thStyle, textAlign: 'right' } : thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((inv) => {
                const isMissingTin = !inv.customerTin || inv.customerTin.trim() === '';

                return (
                  <React.Fragment key={inv.invoiceId}>
                    <tr
                      onClick={() => setSelectedId(selectedId === inv.invoiceId ? null : inv.invoiceId)}
                      style={{ cursor: 'pointer', background: selectedId === inv.invoiceId ? '#334155' : 'transparent', transition: 'background 0.15s' }}
                    >
                      <td style={{ ...tdStyle, fontWeight: 700, color: '#e2e8f0' }}>{inv.invoiceNumber}</td>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{inv.customerName}</td>
                      <td style={tdStyle}>
                        {isMissingTin ? (
                          <span style={missingTinBadgeStyle}>Missing TIN</span>
                        ) : (
                          <span style={tinBadgeStyle}>{inv.customerTin}</span>
                        )}
                      </td>
                      <td style={{ ...tdStyle, color: '#94a3b8' }}>{formatDate(inv.invoiceDate)}</td>
                      <td style={{ ...tdStyle, color: '#94a3b8' }}>{formatDate(inv.dueDate)}</td>
                      <td style={tdStyle}>
                        <span style={{ background: statusColors[inv.status], color: '#fff', fontSize: 11, padding: '3px 8px', borderRadius: 4, fontWeight: 600 }}>{inv.status}</span>
                      </td>
                      <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700, color: '#38bdf8' }}>{formatCurrency(inv.grandTotal)}</td>
                      <td style={{ ...tdStyle, textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                          {inv.status === 'DRAFT' && (
                            <>
                              {canIssueSalesInvoice && (
                                <button
                                  onClick={() => handleIssueInvoice(inv)}
                                  disabled={issuingId === inv.invoiceId}
                                  style={issueBtnStyle}
                                >
                                  {issuingId === inv.invoiceId ? 'Issuing...' : 'Issue Invoice'}
                                </button>
                              )}
                              {canEditSalesInvoice && (
                                <button onClick={() => openEdit(inv)} style={secondaryBtnStyle}>Edit</button>
                              )}
                              <button onClick={() => handleValidate(inv)} disabled={validatingId === inv.invoiceId} style={secondaryBtnStyle}>
                                {validatingId === inv.invoiceId ? '...' : 'Validate'}
                              </button>
                            </>
                          )}
                          {inv.status === 'ISSUED' && (
                            <>
                              <button
                                onClick={() => handleViewPdf(inv)}
                                disabled={pdfLoading !== null}
                                style={secondaryBtnStyle}
                                title="Open the official backend-generated invoice PDF in a popup"
                              >
                                {pdfLoading?.invoiceId === inv.invoiceId && pdfLoading.action === 'view' ? 'Generating...' : 'View PDF'}
                              </button>
                              <button
                                onClick={() => handleDownloadPdf(inv)}
                                disabled={pdfLoading !== null}
                                style={secondaryBtnStyle}
                                title="Download the official backend-generated invoice PDF"
                              >
                                {pdfLoading?.invoiceId === inv.invoiceId && pdfLoading.action === 'download' ? 'Generating...' : 'Download PDF'}
                              </button>
                              {canIssueMemos && (
                                <>
                                  <button onClick={() => openMemoModal(inv, 'CREDIT')} style={creditMemoBtnStyle}>
                                    Issue Credit Memo
                                  </button>
                                  <button onClick={() => openMemoModal(inv, 'DEBIT')} style={debitMemoBtnStyle}>
                                    Issue Debit Memo
                                  </button>
                                </>
                              )}
                              {canRecordPayments && (
                                <button onClick={() => openPaymentForm(inv)} style={secondaryBtnStyle}>
                                  Collection
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>

                    {/* Detailed Invoice Panel */}
                    {selectedId === inv.invoiceId && (
                      <tr>
                        <td colSpan={8} style={{ padding: 0, borderBottom: '1px solid #334155' }}>
                          <div style={{ padding: '16px 24px', background: '#0f172a' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
                              <div>
                                <h4 style={{ margin: '0 0 8px 0', fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>B2B Customer Buyer</h4>
                                <p style={{ margin: 0, fontSize: 13, color: '#e2e8f0', fontWeight: 700 }}>{inv.customerName}</p>
                                <p style={{ margin: '2px 0', fontSize: 12, color: '#94a3b8' }}>{inv.customerAddress}</p>
                                {isMissingTin ? (
                                  <span style={{ ...missingTinBadgeStyle, marginTop: 4 }}>Missing TIN</span>
                                ) : (
                                  <p style={{ margin: '4px 0 0 0', fontSize: 12, color: '#38bdf8', fontFamily: 'monospace' }}>TIN: {inv.customerTin}</p>
                                )}
                              </div>
                              <div>
                                <h4 style={{ margin: '0 0 8px 0', fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Invoice Metadata</h4>
                                <p style={{ margin: 0, fontSize: 12, color: '#94a3b8' }}>Invoice ID: <span style={{ color: '#38bdf8', fontFamily: 'monospace' }}>{inv.invoiceId}</span></p>
                                <p style={{ margin: '2px 0', fontSize: 12, color: '#94a3b8' }}>Version Lock: {inv.version}</p>
                                {inv.notes && <p style={{ margin: '2px 0', fontSize: 12, color: '#94a3b8' }}>Notes: {inv.notes}</p>}
                              </div>
                            </div>

                            {/* Line Items Table */}
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 16 }}>
                              <thead>
                                <tr style={{ color: '#64748b', borderBottom: '1px solid #334155' }}>
                                  <th style={{ textAlign: 'left', padding: '6px 8px' }}>Description</th>
                                  <th style={{ textAlign: 'center', padding: '6px 8px' }}>Type</th>
                                  <th style={{ textAlign: 'right', padding: '6px 8px' }}>Qty</th>
                                  <th style={{ textAlign: 'right', padding: '6px 8px' }}>Unit Price</th>
                                  <th style={{ textAlign: 'right', padding: '6px 8px' }}>Amount</th>
                                </tr>
                              </thead>
                              <tbody>
                                {inv.lineItems.map((li, idx) => (
                                  <tr key={idx} style={{ borderBottom: '1px solid #1e293b' }}>
                                    <td style={{ padding: '6px 8px', color: '#e2e8f0' }}>{li.description}</td>
                                    <td style={{ padding: '6px 8px', textAlign: 'center', color: '#94a3b8' }}>Item</td>
                                    <td style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>{li.quantity}</td>
                                    <td style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>{formatCurrency(li.unitPrice)}</td>
                                    <td style={{ padding: '6px 8px', textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(li.amount || li.quantity * li.unitPrice)}</td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot>
                                <tr><td colSpan={4} style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>Subtotal</td><td style={{ padding: '6px 8px', textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(inv.subtotal)}</td></tr>
                                <tr><td colSpan={4} style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>Output VAT ({(inv.vatRate * 100).toFixed(0)}%)</td><td style={{ padding: '6px 8px', textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(inv.vatAmount)}</td></tr>
                                <tr><td colSpan={4} style={{ padding: '6px 8px', textAlign: 'right', color: '#38bdf8', fontWeight: 700, fontSize: 13 }}>Grand Total</td><td style={{ padding: '6px 8px', textAlign: 'right', color: '#38bdf8', fontWeight: 700 }}>{formatCurrency(inv.grandTotal)}</td></tr>
                              </tfoot>
                            </table>

                            {/* Outstanding & Applied Amounts */}
                            {(inv.outstandingAmount !== undefined || inv.paymentStatus) && (
                              <div style={{ display: 'flex', gap: 24, alignItems: 'center', marginTop: 16, padding: '12px 16px', background: '#1e293b', borderRadius: 8, border: '1px solid #334155' }}>
                                <div>
                                  <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Payment Status</div>
                                  <span style={{ background: paymentStatusColors[inv.paymentStatus || 'UNPAID'], color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600, marginTop: 4 }}>
                                    {inv.paymentStatus || 'UNPAID'}
                                  </span>
                                </div>
                                <div>
                                  <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Applied Cash + EWT</div>
                                  <div style={{ fontSize: 14, fontWeight: 600, color: '#e2e8f0', marginTop: 4 }}>{formatCurrency(inv.appliedAmount || 0)}</div>
                                </div>
                                <div>
                                  <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Outstanding Balance</div>
                                  <div style={{ fontSize: 14, fontWeight: 700, color: (inv.outstandingAmount || 0) > 0 ? '#fbbf24' : '#4ade80', marginTop: 4 }}>{formatCurrency(inv.outstandingAmount || 0)}</div>
                                </div>
                                <div>
                                  <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Credit Balance / Excess Payment</div>
                                  <div style={{ fontSize: 14, fontWeight: 700, color: Math.max(0, (inv.appliedAmount || 0) - invoiceMemoTotals(inv).netAdjusted) > 0 ? '#38bdf8' : '#64748b', marginTop: 4 }}>
                                    {formatCurrency(Math.max(0, (inv.appliedAmount || 0) - invoiceMemoTotals(inv).netAdjusted))}
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Collections / Payments History */}
                            <div style={{ marginTop: 20 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                                <h4 style={{ margin: 0, fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Collections / Payments</h4>
                                {canRecordPayments && (
                                  <button
                                    onClick={() => openPaymentForm(inv)}
                                    disabled={(inv.outstandingAmount || 0) <= 0}
                                    style={{ background: '#16a34a', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 14px', fontSize: 12, fontWeight: 600, cursor: (inv.outstandingAmount || 0) > 0 ? 'pointer' : 'not-allowed', opacity: (inv.outstandingAmount || 0) > 0 ? 1 : 0.5 }}
                                  >
                                    + Record Payment
                                  </button>
                                )}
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
                                      <th style={{ textAlign: 'left', padding: '6px 8px' }}>BIR 2307 Status</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(paymentsByInvoice[inv.invoiceId] || []).map((p) => (
                                      <tr key={p.paymentId} style={{ borderBottom: '1px solid #1e293b' }}>
                                        <td style={{ padding: '6px 8px', color: '#94a3b8' }}>{formatDate(p.paymentDate)}</td>
                                        <td style={{ padding: '6px 8px', color: '#e2e8f0' }}>{paymentMethodLabels[p.paymentMethod]}</td>
                                        <td style={{ padding: '6px 8px', color: '#94a3b8', fontFamily: 'monospace', fontSize: 11 }}>{p.referenceNumber || '-'}</td>
                                        <td style={{ padding: '6px 8px', textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(p.amount)}</td>
                                        <td style={{ padding: '6px 8px', textAlign: 'right', color: p.ewtAmount > 0 ? '#fbbf24' : '#64748b' }}>{p.ewtAmount > 0 ? formatCurrency(p.ewtAmount) : '-'}</td>
                                        <td style={{ padding: '6px 8px', textAlign: 'right', color: '#38bdf8', fontWeight: 600 }}>{formatCurrency(p.appliedAmount)}</td>
                                        <td style={{ padding: '6px 8px', color: '#94a3b8' }}>
                                          {p.bir2307 ? (
                                            <span style={{ background: p.bir2307.status === 'RECEIVED' ? '#065f46' : '#b45309', color: '#fff', fontSize: 10, padding: '1px 6px', borderRadius: 3, fontWeight: 600 }}>
                                              {p.bir2307.status === 'RECEIVED' ? `2307: ${p.bir2307.referenceNumber || 'RECEIVED'}` : '2307: EXPECTED'}
                                            </span>
                                          ) : '-'}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </div>

                            {/* Credit / Debit Memos */}
                            <div style={{ marginTop: 20 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                                <h4 style={{ margin: 0, fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Credit / Debit Memos</h4>
                                <div style={{ display: 'flex', gap: 6 }}>
                                  {canIssueMemos && (
                                    <>
                                      <button onClick={() => openMemoModal(inv, 'CREDIT')} style={creditMemoBtnStyle}>Issue Credit Memo</button>
                                      <button onClick={() => openMemoModal(inv, 'DEBIT')} style={debitMemoBtnStyle}>Issue Debit Memo</button>
                                    </>
                                  )}
                                </div>
                              </div>

                              {memosError && (
                                <p style={{ color: '#fca5a5', fontSize: 12, margin: '0 0 8px 0' }}>{memosError}</p>
                              )}

                              {memosLoading === inv.invoiceId ? (
                                <p style={{ color: '#94a3b8', fontSize: 12, margin: 0 }}>Loading memo history...</p>
                              ) : (memosByInvoice[inv.invoiceId] || []).length === 0 ? (
                                <p style={{ color: '#64748b', fontSize: 12, margin: 0 }}>
                                  No credit or debit memos issued for this invoice.
                                </p>
                              ) : (
                                <>
                                  <div style={{ display: 'flex', gap: 24, alignItems: 'center', padding: '12px 16px', background: '#1e293b', borderRadius: 8, border: '1px solid #334155', marginBottom: 12 }}>
                                    <div>
                                      <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Total Credit Memos</div>
                                      <div style={{ fontSize: 14, fontWeight: 700, color: '#f87171', marginTop: 4 }}>{formatCurrency(invoiceMemoTotals(inv).credits)}</div>
                                    </div>
                                    <div>
                                      <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Total Debit Memos</div>
                                      <div style={{ fontSize: 14, fontWeight: 700, color: '#4ade80', marginTop: 4 }}>{formatCurrency(invoiceMemoTotals(inv).debits)}</div>
                                    </div>
                                    <div>
                                      <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Net Adjusted Invoice Total</div>
                                      <div style={{ fontSize: 14, fontWeight: 700, color: '#38bdf8', marginTop: 4 }}>{formatCurrency(invoiceMemoTotals(inv).netAdjusted)}</div>
                                    </div>
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                                    {memoHistoryCards(inv).map(({ memo: m, netTotal }) => (
                                      <div key={m.memoId} style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 12 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                                          <strong style={{ color: '#f8fafc', fontSize: 13, fontFamily: 'monospace' }}>{m.memoNumber}</strong>
                                          <span style={m.type === 'CREDIT' ? creditMemoBadgeStyle : debitMemoBadgeStyle}>
                                            {m.type === 'CREDIT' ? 'Credit Memo' : 'Debit Memo'}
                                          </span>
                                        </div>
                                        <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>
                                          {formatDate(m.issuedDate)} · Reason: {m.reasonDescription}
                                        </div>
                                        <div style={{ display: 'flex', gap: 20, fontSize: 12, flexWrap: 'wrap' }}>
                                          <span>Base: <strong style={{ color: '#e2e8f0' }}>{formatCurrency(m.adjustedBaseAmount)}</strong></span>
                                          <span>VAT: <strong style={{ color: '#e2e8f0' }}>{formatCurrency(m.adjustedVatAmount)}</strong></span>
                                          <span>Adjustment: <strong style={{ color: m.type === 'CREDIT' ? '#f87171' : '#4ade80' }}>{formatCurrency(m.totalAdjustmentAmount)}</strong></span>
                                          <span>Net Invoice Total: <strong style={{ color: '#38bdf8' }}>{formatCurrency(netTotal)}</strong></span>
                                        </div>
                                        {m.notes && <div style={{ fontSize: 11, color: '#64748b', marginTop: 6 }}>Notes: {m.notes}</div>}
                                      </div>
                                    ))}
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Sales Invoice Create / Edit Modal */}
      {showForm && (
        <div style={modalOverlayStyle} onClick={resetForm}>
          <div style={modalContainerStyle} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 20px 0', color: '#f8fafc' }}>
              {editingId ? 'Edit Draft Invoice' : 'Create Sales Invoice Draft'}
            </h2>
            <form onSubmit={editingId ? handleEdit : handleCreate}>
              <div style={{ marginBottom: 16 }}>
                <CustomerAutocomplete
                  value={form.customerName}
                  onSelectCustomer={(cust: CustomerItem) => {
                    setForm((prev) => ({
                      ...prev,
                      customerName: cust.customerName,
                      customerTin: cust.tin || '',
                      customerAddress: cust.registeredAddress || sellerAddress,
                    }));
                  }}
                  placeholder="Search registered customer by name..."
                  label="Customer Registered Name *"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                    <label style={labelStyle}>Customer TIN *</label>
                    {(!form.customerTin || form.customerTin.trim() === '') ? (
                      <span style={missingTinBadgeStyle}>Required for BIR Compliance</span>
                    ) : (
                      <span style={{ fontSize: 10, color: '#34d399', fontWeight: 600 }}>Master Data Auto-Filled</span>
                    )}
                  </div>
                  <input
                    name="customerTin"
                    value={form.customerTin}
                    onChange={handleFormChange}
                    style={form.customerTin ? lockedInputStyle : inputStyle}
                    placeholder="000-000-000-000"
                    title={form.customerTin ? 'TIN auto-populated from customer master data' : 'Enter customer TIN'}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Output VAT Classification *</label>
                  <select name="vatRate" value={form.vatRate} onChange={handleFormChange as any} style={inputStyle}>
                    <option value={form.vatRate}>
                      {(parseFloat(form.vatRate) * 100).toFixed(0)}% Active Output VAT
                    </option>
                    <option value="0.00">0% Zero-Rated / Exempt Sales</option>
                  </select>
                </div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle}>Registered Business Address *</label>
                <input name="customerAddress" value={form.customerAddress} onChange={handleFormChange} style={inputStyle} placeholder="Full tax registered address" />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div>
                  <label style={labelStyle}>Invoice Date *</label>
                  <input
                    name="invoiceDate"
                    type="date"
                    value={form.invoiceDate}
                    onChange={(e) => {
                      const newDate = e.target.value;
                      setForm((prev) => ({
                        ...prev,
                        invoiceDate: newDate,
                        ...(isPaidUpfront ? { dueDate: newDate } : {}),
                      }));
                    }}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>Due Date {isPaidUpfront ? '(Paid Upfront)' : '*'}</label>
                  <input
                    name="dueDate"
                    type="date"
                    value={form.dueDate}
                    onChange={handleFormChange}
                    style={isPaidUpfront ? lockedInputStyle : inputStyle}
                    disabled={isPaidUpfront}
                  />
                </div>
              </div>

              {!editingId && (
                <div style={{ marginBottom: 16 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#38bdf8', cursor: 'pointer', userSelect: 'none', background: '#0f172a', padding: '10px 12px', borderRadius: 6, border: '1px solid #334155' }}>
                    <input
                      type="checkbox"
                      checked={isPaidUpfront}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setIsPaidUpfront(checked);
                        if (checked) {
                          setForm((prev) => ({ ...prev, dueDate: prev.invoiceDate }));
                        }
                      }}
                      style={{ cursor: 'pointer' }}
                    />
                    <strong>Paid Upfront (Immediate Full Cash Collection)</strong>
                  </label>
                </div>
              )}

              <div style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <label style={{ ...labelStyle, margin: 0 }}>Line Items *</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" onClick={() => addLineItem('item')} style={{ background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 10px', fontSize: 11, cursor: 'pointer' }}>+ Item</button>
                    <button type="button" onClick={() => addLineItem('service')} style={{ background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 10px', fontSize: 11, cursor: 'pointer' }}>+ Service</button>
                  </div>
                </div>

                {/* Line Items Table Column Header Labels */}
                <div style={{ display: 'grid', gridTemplateColumns: '70px 3fr 1fr 1fr 36px', gap: 8, marginBottom: 6, fontSize: 11, fontWeight: 600, color: '#94a3b8', textTransform: 'uppercase' }}>
                  <span>Type</span>
                  <span>Description</span>
                  <span>Quantity</span>
                  <span>Unit Price (₱)</span>
                  <span></span>
                </div>

                {lineItems.map((li, idx) => (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: li.type === 'item' ? '70px 3fr 1fr 1fr 36px' : '70px 3fr 1fr 36px', gap: 8, marginBottom: 6, alignItems: 'center' }}>
                    <span
                      onClick={() => setLineItems((prev) => { const n = [...prev]; n[idx] = { ...n[idx], type: n[idx].type === 'item' ? 'service' : 'item', quantity: '1' }; return n; })}
                      style={{ background: li.type === 'item' ? '#3b82f6' : '#8b5cf6', color: '#fff', fontSize: 10, padding: '6px 8px', borderRadius: 4, fontWeight: 600, cursor: 'pointer', textAlign: 'center', textTransform: 'uppercase' }}
                    >
                      {li.type}
                    </span>
                    <input value={li.description} onChange={(e) => handleLineItemChange(idx, 'description', e.target.value)} style={inputStyle} placeholder="Item or service description" />
                    {li.type === 'item' ? (
                      <>
                        <input type="number" min="1" value={li.quantity} onChange={(e) => handleLineItemChange(idx, 'quantity', e.target.value)} style={inputStyle} placeholder="Qty" />
                        <input type="number" min="0" step="0.01" value={li.unitPrice} onChange={(e) => handleLineItemChange(idx, 'unitPrice', e.target.value)} style={inputStyle} placeholder="Price (₱)" />
                      </>
                    ) : (
                      <input type="number" min="0" step="0.01" value={li.unitPrice} onChange={(e) => handleLineItemChange(idx, 'unitPrice', e.target.value)} style={inputStyle} placeholder="Fee (₱)" />
                    )}
                    <button type="button" onClick={() => removeLineItem(idx)} disabled={lineItems.length <= 1} style={{ background: 'transparent', border: 'none', color: '#ef4444', fontSize: 18, cursor: 'pointer', padding: 0 }}>&times;</button>
                  </div>
                ))}
              </div>

              {/* Subtotal & Output VAT Preview */}
              <div style={{ background: '#0f172a', padding: 12, borderRadius: 6, marginBottom: 20, fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8', marginBottom: 4 }}>
                  <span>Subtotal:</span>
                  <strong style={{ color: '#f8fafc' }}>{formatCurrency(calcSubtotal())}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8', marginBottom: 4 }}>
                  <span>Output VAT ({(parseFloat(form.vatRate) * 100).toFixed(0)}%):</span>
                  <strong style={{ color: '#f8fafc' }}>{formatCurrency(calcVat())}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#38bdf8', fontWeight: 700, fontSize: 14, borderTop: '1px solid #334155', paddingTop: 6, marginTop: 6 }}>
                  <span>Grand Total:</span>
                  <span>{formatCurrency(calcGrandTotal())}</span>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" onClick={resetForm} style={secondaryBtnStyle}>Cancel</button>
                <button type="submit" disabled={saving} style={primaryBtnStyle}>
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Invoice Draft'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment & BIR 2307 Modal */}
      {showPaymentForm && (
        <div style={modalOverlayStyle} onClick={closePaymentForm}>
          <div style={modalContainerStyle} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 16px 0', color: '#f8fafc' }}>
              Record Payment Collection & BIR Form 2307 EWT
            </h2>

            {paymentsError && (
              <div style={{ background: '#7f1d1d', border: '1px solid #f87171', color: '#fecaca', padding: '10px 14px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
                <strong>Error:</strong> {paymentsError}
              </div>
            )}

            <form onSubmit={handleRecordPayment}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
                <div>
                  <label style={labelStyle}>Payment Date *</label>
                  <input name="paymentDate" type="date" value={paymentForm.paymentDate} onChange={handlePaymentFormChange} style={inputStyle} required />
                </div>
                <div>
                  <label style={labelStyle}>Payment Method *</label>
                  <select name="paymentMethod" value={paymentForm.paymentMethod} onChange={handlePaymentFormChange} style={inputStyle}>
                    <option value="CASH">Cash</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CHECK">Check</option>
                    <option value="ONLINE_TRANSFER">Online Transfer</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
                <div>
                  <label style={labelStyle}>Cash Payment Amount (₱) *</label>
                  <input name="amount" type="number" step="0.01" value={paymentForm.amount} onChange={handlePaymentFormChange} style={inputStyle} required />
                </div>
                <div>
                  <label style={labelStyle}>Reference Number</label>
                  <input name="referenceNumber" value={paymentForm.referenceNumber} onChange={handlePaymentFormChange} style={inputStyle} placeholder="Bank ref / Check #" />
                </div>
              </div>

              {/* BIR EWT 2307 Section */}
              <div style={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 6, padding: 14, marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <label style={{ ...labelStyle, margin: 0, color: '#38bdf8', fontWeight: 700 }}>
                    Creditable EWT Withholding (BIR Form 2307)
                  </label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" onClick={() => applyEwtRate(1)} style={quickCalcBtnStyle}>1% Goods</button>
                    <button type="button" onClick={() => applyEwtRate(2)} style={quickCalcBtnStyle}>2% Services</button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 10 }}>
                  <div>
                    <label style={labelStyle}>EWT Withholding Amount (₱)</label>
                    <input name="ewtAmount" type="number" step="0.01" value={paymentForm.ewtAmount} onChange={handlePaymentFormChange} style={inputStyle} placeholder="0.00" />
                  </div>
                  <div>
                    <label style={labelStyle}>BIR 2307 Status</label>
                    <select name="bir2307Status" value={paymentForm.bir2307Status} onChange={handlePaymentFormChange} style={inputStyle}>
                      <option value="">No EWT Withheld</option>
                      <option value="EXPECTED">2307 EXPECTED</option>
                      <option value="RECEIVED">2307 RECEIVED</option>
                    </select>
                  </div>
                </div>

                {paymentForm.bir2307Status === 'RECEIVED' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div>
                      <label style={labelStyle}>2307 Certificate Ref # *</label>
                      <input name="bir2307ReferenceNumber" value={paymentForm.bir2307ReferenceNumber} onChange={handlePaymentFormChange} style={inputStyle} placeholder="Cert Ref #" />
                    </div>
                    <div>
                      <label style={labelStyle}>Tax Period (e.g. Q3 2026)</label>
                      <input name="bir2307TaxPeriod" value={paymentForm.bir2307TaxPeriod} onChange={handlePaymentFormChange} style={inputStyle} placeholder="YYYY-Q#" />
                    </div>
                  </div>
                )}
              </div>

              <div style={{ marginBottom: 20 }}>
                <label style={labelStyle}>Notes</label>
                <textarea name="notes" value={paymentForm.notes} onChange={handlePaymentFormChange} style={{ ...inputStyle, height: 50, resize: 'none' }} />
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" onClick={closePaymentForm} style={secondaryBtnStyle}>Cancel</button>
                <button type="submit" disabled={recordingPayment} style={primaryBtnStyle}>
                  {recordingPayment ? 'Recording...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Issue Credit / Debit Memo Modal */}
      {memoInvoice && (
        <CreditDebitMemoModal
          invoice={memoInvoice}
          initialType={memoType}
          onClose={closeMemoModal}
          onIssued={handleMemoIssued}
        />
      )}
    </div>
  );
}

// Styling Definitions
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
  maxWidth: 600,
  maxHeight: '90vh',
  overflowY: 'auto',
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
  padding: '6px 12px',
  borderRadius: 4,
  fontWeight: 600,
  fontSize: 12,
  cursor: 'pointer',
};

const issueBtnStyle: React.CSSProperties = {
  background: '#059669',
  color: '#ffffff',
  border: 'none',
  padding: '6px 12px',
  borderRadius: 4,
  fontWeight: 600,
  fontSize: 12,
  cursor: 'pointer',
};

const quickCalcBtnStyle: React.CSSProperties = {
  background: '#1e293b',
  border: '1px solid #3b82f6',
  color: '#60a5fa',
  padding: '2px 8px',
  borderRadius: 4,
  fontSize: 11,
  fontWeight: 600,
  cursor: 'pointer',
};

const missingTinBadgeStyle: React.CSSProperties = {
  background: '#78350f',
  color: '#fde047',
  border: '1px solid #d97706',
  padding: '2px 6px',
  borderRadius: 4,
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: '0.04em',
  display: 'inline-block',
};

const tinBadgeStyle: React.CSSProperties = {
  background: '#0f172a',
  color: '#38bdf8',
  border: '1px solid #0284c7',
  padding: '2px 6px',
  borderRadius: 4,
  fontSize: 11,
  fontWeight: 600,
  display: 'inline-block',
  fontFamily: 'monospace',
};

const creditMemoBtnStyle: React.CSSProperties = {
  background: '#7f1d1d',
  color: '#ffffff',
  border: 'none',
  padding: '6px 12px',
  borderRadius: 4,
  fontWeight: 600,
  fontSize: 12,
  cursor: 'pointer',
};

const debitMemoBtnStyle: React.CSSProperties = {
  background: '#166534',
  color: '#ffffff',
  border: 'none',
  padding: '6px 12px',
  borderRadius: 4,
  fontWeight: 600,
  fontSize: 12,
  cursor: 'pointer',
};

const creditMemoBadgeStyle: React.CSSProperties = {
  background: '#7f1d1d',
  color: '#fecaca',
  border: '1px solid #f87171',
  padding: '2px 8px',
  borderRadius: 4,
  fontSize: 11,
  fontWeight: 700,
  display: 'inline-block',
};

const debitMemoBadgeStyle: React.CSSProperties = {
  background: '#166534',
  color: '#bbf7d0',
  border: '1px solid #4ade80',
  padding: '2px 8px',
  borderRadius: 4,
  fontSize: 11,
  fontWeight: 700,
  display: 'inline-block',
};
