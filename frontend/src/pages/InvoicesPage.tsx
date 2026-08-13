import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import Button from '../components/Button';
import { validateTIN } from '../utils/validation/tin';
import { useAuth } from '../contexts/AuthHook';
import { useRBAC } from '../hooks/useRBAC';
import CustomerAutocomplete, { type CustomerItem } from '../components/CustomerAutocomplete';
import CreditDebitMemoModal from '../components/CreditDebitMemoModal';
import ConfirmDialog from '../components/ConfirmDialog';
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
  DRAFT: '#475569',
  ISSUED: '#065f46',
  VOID: '#b91c1c',
};

const paymentStatusColors: Record<PaymentStatus, string> = {
  UNPAID: '#92400e',
  PARTIALLY_PAID: '#b45309',
  PAID: '#065f46',
};

const paymentMethodLabels: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank Transfer',
  CHECK: 'Check',
  ONLINE_TRANSFER: 'Online Transfer',
};

const thStyle =
  'text-left px-3 py-2.5 text-[11px] font-semibold text-slate-500 uppercase tracking-[0.5px] border-b border-slate-700';

const tdStyle = 'p-3 text-[13px] border-b border-slate-800 align-middle';

export default function InvoicesPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    canEditSalesInvoice,
    canIssueSalesInvoice,
    canRecordPayments,
    canIssueMemos,
    canVoidSalesInvoice,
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
  const [formError, setFormError] = useState<string | null>(null);

  // Company, Seller Profile, and BIR Series States
  const [companyId, setCompanyId] = useState<string>('COMP01');
  const [sellerAddress, setSellerAddress] = useState<string>('');
  const [activeSeries, setActiveSeries] = useState<any[]>([]);
  const [issuingId, setIssuingId] = useState<string | null>(null);
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [pendingIssue, setPendingIssue] = useState<{ inv: Invoice; series: any } | null>(null);
  const [pendingVoid, setPendingVoid] = useState<Invoice | null>(null);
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

    setPendingIssue({ inv, series });
    setDialogOpen(true);
  };

  const performIssue = async () => {
    if (!pendingIssue) return;
    const { inv, series } = pendingIssue;

    setDialogBusy(true);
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
      setDialogBusy(false);
      setDialogOpen(false);
      setPendingIssue(null);
    }
  };

  const handleVoidInvoice = (inv: Invoice) => {
    setError(null);
    setSuccessMsg(null);

    if (inv.status !== 'ISSUED') {
      setError('Only issued invoices can be voided.');
      return;
    }

    setPendingVoid(inv);
    setDialogOpen(true);
  };

  const performVoid = async (trimmedReason: string) => {
    if (!pendingVoid) return;
    const inv = pendingVoid;

    setDialogBusy(true);
    setVoidingId(inv.invoiceId);
    try {
      // 0. Re-fetch fresh invoice from server to obtain the latest version number before voiding
      let latestVersion = inv.version;
      try {
        const freshRes = await api.getInvoiceV2(inv.invoiceId);
        if (freshRes.success && freshRes.data?.version) {
          latestVersion = freshRes.data.version;
          if (freshRes.data.status !== 'ISSUED') {
            throw new Error(`Invoice is no longer in ISSUED status (current: ${freshRes.data.status}).`);
          }
        }
      } catch (err: any) {
        if (err.message?.includes('no longer in ISSUED')) throw err;
      }

      let voidRes = await api.voidInvoiceV2(inv.invoiceId, latestVersion, trimmedReason);

      // 1. Robust Retry Strategy: If 409 Conflict (version mismatch), re-fetch fresh version and retry once
      if (!voidRes.success) {
        const retryFresh = await api.getInvoiceV2(inv.invoiceId);
        if (retryFresh.success && retryFresh.data?.version) {
          voidRes = await api.voidInvoiceV2(
            inv.invoiceId,
            retryFresh.data.version,
            trimmedReason
          );
        }
      }

      if (voidRes.success && voidRes.data) {
        setSuccessMsg(`Invoice ${inv.invoiceNumber} successfully voided.`);
        fetchInvoices();
      } else {
        throw new Error(voidRes.error || voidRes.message || 'Failed to void invoice.');
      }
    } catch (err: any) {
      setError(err.message || 'Error voiding invoice.');
    } finally {
      setVoidingId(null);
      setDialogBusy(false);
      setDialogOpen(false);
      setPendingVoid(null);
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
    setFormError(null);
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
    if (err) { setFormError(err); return; }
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
        const errMsg = res.error || res.message || 'Unable to create the invoice. Please check the entered details and try again.';
        setFormError(errMsg);
      }
    } catch (err: any) {
      setFormError(err.message || 'Unable to create the invoice. Please try again.');
    }
    finally { setSaving(false); }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    const err = validateForm();
    if (err) { setFormError(err); return; }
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
        setFormError(res.error || 'Unable to update the invoice. Please try again.');
      }
    } catch (err: any) {
      setFormError(err.message || 'Unable to update the invoice. Please try again.');
    }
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
    setFormError(null);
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

  // GET /sales-invoices/:invoiceId/pdf returns a short-lived presigned S3 URL.
  // Viewing opens a dedicated in-app page (mirrors the BIR Form 2307 viewer)
  // that renders the official PDF; Download navigates to the presigned URL
  // (Content-Disposition: attachment) to save the file.
  const openPdfPage = (inv: Invoice) => {
    setError(null);
    navigate(`/invoices/${inv.invoiceId}/pdf`);
  };

  const handleDownloadPdf = async (inv: Invoice) => {
    setError(null);

    try {
      const res = await api.getInvoicePdf(inv.invoiceId);
      if (res.success && res.data?.downloadUrl) {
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
    <div className="text-slate-100 max-w-[1100px] mx-auto pb-10">
      {/* Header Banner */}
      <div className="flex justify-between items-start mb-6">
        <div>
          <h1 className="text-2xl font-bold m-0 mb-1 text-slate-50">
            Sales Invoices
          </h1>
          <p className="text-slate-400 m-0 text-sm">
            Create draft sales invoices, auto-fill B2B customer TINs, and issue official BIR sequence numbers.
          </p>
        </div>
        {canEdit && (
          <Button variant="primary" onClick={() => { resetForm(); setShowForm(true); }}>
            + Create Invoice
          </Button>
        )}
      </div>

      {/* Alert Messages */}
      {error && (
        <div className="bg-[#450a0a] border border-[#991b1b] text-red-300 px-4 py-3 rounded-md mb-5 text-[13px]">
          <strong>Error:</strong> {error}
        </div>
      )}

      {successMsg && (
        <div className="bg-[#064e3b] border border-emerald-400 text-[#a7f3d0] px-4 py-3 rounded-md mb-5 text-[13px]">
          <strong>Success:</strong> {successMsg}
        </div>
      )}

      {paymentSuccess && (
        <div className="bg-[#064e3b] border border-emerald-400 text-[#a7f3d0] px-4 py-3 rounded-md mb-5 text-[13px]">
          {paymentSuccess}
        </div>
      )}

      {memoSuccess && (
        <div className="bg-[#064e3b] border border-emerald-400 text-[#a7f3d0] px-4 py-3 rounded-md mb-5 text-[13px]">
          <strong>Success:</strong> {memoSuccess}
        </div>
      )}

      {validatedSuccess === false && validationErrors.length > 0 && (
        <div className="bg-[#450a0a] border border-[#991b1b] rounded-md px-4 py-3 mb-4">
          <h4 className="m-0 mb-2 text-xs text-red-300">Validation Failed</h4>
          <ul className="m-0 pl-4 text-xs text-red-300">
            {validationErrors.map((ve, idx) => <li key={idx}><strong>{ve.field}:</strong> {ve.message}</li>)}
          </ul>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex gap-2 mb-5">
        {(['ALL', 'DRAFT', 'ISSUED', 'VOID'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setStatusFilter(tab)}
            className={statusFilter === tab
              ? 'bg-blue-500 text-white border border-slate-700 rounded-md px-4 py-1.5 text-[13px] font-medium cursor-pointer'
              : 'bg-slate-900 text-white border border-slate-700 rounded-md px-4 py-1.5 text-[13px] font-medium cursor-pointer'}
          >
            {tab === 'ALL' ? 'All Invoices' : tab}
            {tab !== 'ALL' && <span className="ml-1.5 text-[11px] opacity-70">({invoices.filter((i) => i.status === tab).length})</span>}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-slate-900 border border-slate-700 rounded-[10px] overflow-hidden">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-slate-950">
                {['Invoice #', 'Customer Name', 'TIN Status', 'Date', 'Due Date', 'Status', 'Payment', 'Grand Total', 'Actions'].map((h) => (
                  <th key={h} className={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[0, 1, 2, 3, 4].map((r) => (
                <tr key={r} className="border-b border-slate-800">
                  {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((c) => (
                    <td key={c} className="px-3 py-4">
                      <div
                        className="skeleton h-3 bg-slate-700"
                        style={{
                          width: c === 1 ? '70%' : c === 7 ? '45%' : c === 8 ? '80%' : '55%',
                        }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center p-[60px] bg-slate-900 rounded-xl border border-slate-700">
          <p className="text-slate-400 text-[17px] font-bold m-0 mb-2">
            {statusFilter !== 'ALL' ? 'No sales invoices match this filter' : 'No sales invoices yet'}
          </p>
          <p className="text-slate-500 text-[13px] m-0 mb-5">
            {statusFilter !== 'ALL'
              ? 'There are no invoices with the selected status.'
              : 'Create your first sales invoice draft to get started.'}
          </p>
          {statusFilter !== 'ALL' ? (
            <Button variant="secondary" onClick={() => setStatusFilter('ALL')}>
              Clear Filters
            </Button>
          ) : (
            canEdit && (
              <Button variant="primary" onClick={() => { resetForm(); setShowForm(true); }}>
                + Create Invoice
              </Button>
            )
          )}
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-700 rounded-[10px] overflow-hidden">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-slate-950">
                {['Invoice #', 'Customer Name', 'TIN Status', 'Date', 'Due Date', 'Status', 'Payment', 'Grand Total', 'Actions'].map((h, i) => (
                  <th key={h} className={i === 7 ? `${thStyle} text-right` : i === 8 ? `${thStyle} text-right` : thStyle}>{h}</th>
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
                      className={selectedId === inv.invoiceId ? 'cursor-pointer bg-slate-700 transition-colors' : 'cursor-pointer bg-transparent transition-colors'}
                    >
                      <td className={`${tdStyle} font-bold text-slate-200`}>{inv.invoiceNumber}</td>
                      <td className={`${tdStyle} font-semibold`}>{inv.customerName}</td>
                      <td className={tdStyle}>
                        {isMissingTin ? (
                          <span className={missingTinBadgeStyle}>Missing TIN</span>
                        ) : (
                          <span className={tinBadgeStyle}>{inv.customerTin}</span>
                        )}
                      </td>
                      <td className={`${tdStyle} text-slate-400`}>{formatDate(inv.invoiceDate)}</td>
                      <td className={`${tdStyle} text-slate-400`}>{formatDate(inv.dueDate)}</td>
                      <td className={tdStyle}>
                        <span className="text-white text-[11px] px-2 py-[3px] rounded font-semibold" style={{ background: statusColors[inv.status] }}>{inv.status}</span>
                      </td>
                      <td className={tdStyle}>
                        <span className="text-white text-[10px] px-2 py-[3px] rounded font-semibold whitespace-nowrap" style={{ background: paymentStatusColors[inv.paymentStatus || 'UNPAID'] }}>
                          {inv.paymentStatus || 'UNPAID'}
                        </span>
                      </td>
                      <td className={`${tdStyle} text-right font-bold text-sky-400`}>{formatCurrency(inv.grandTotal)}</td>
                      <td className={`${tdStyle} text-right`} onClick={(e) => e.stopPropagation()}>
                        <div className="flex gap-1.5 justify-end flex-wrap">
                          {inv.status === 'DRAFT' && (
                            <>
                              {canIssueSalesInvoice && (
                                <Button
                                  variant="success"
                                  size="sm"
                                  onClick={() => handleIssueInvoice(inv)}
                                  disabled={issuingId === inv.invoiceId}
                                >
                                  {issuingId === inv.invoiceId ? 'Issuing...' : 'Issue Invoice'}
                                </Button>
                              )}
                              {canEditSalesInvoice && (
                                <Button variant="secondary" size="sm" onClick={() => openEdit(inv)}>Edit</Button>
                              )}
                              <Button variant="secondary" size="sm" onClick={() => handleValidate(inv)} disabled={validatingId === inv.invoiceId}>
                                {validatingId === inv.invoiceId ? '...' : 'Validate'}
                              </Button>
                            </>
                          )}
                          {inv.status === 'ISSUED' && (
                            <>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => openPdfPage(inv)}
                                title="Open the official invoice PDF inside the application"
                              >
                                View PDF
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleDownloadPdf(inv)}
                                title="Download the official invoice PDF"
                              >
                                Download PDF
                              </Button>
                              {canIssueMemos && (
                                <>
                                  <Button variant="danger" size="sm" onClick={() => openMemoModal(inv, 'CREDIT')}>
                                    Issue Credit Memo
                                  </Button>
                                  <Button variant="success" size="sm" onClick={() => openMemoModal(inv, 'DEBIT')}>
                                    Issue Debit Memo
                                  </Button>
                                </>
                              )}
                              {canRecordPayments && (
                                <Button variant="secondary" size="sm" onClick={() => openPaymentForm(inv)}>
                                  Collection
                                </Button>
                              )}
                              {canVoidSalesInvoice && (
                                <Button
                                  variant="danger"
                                  size="sm"
                                  onClick={() => handleVoidInvoice(inv)}
                                  disabled={voidingId === inv.invoiceId}
                                  title="Void the issued sales invoice"
                                >
                                  {voidingId === inv.invoiceId ? 'Voiding...' : 'Void Invoice'}
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>

                    {/* Detailed Invoice Panel */}
                    {selectedId === inv.invoiceId && (
                      <tr>
                        <td colSpan={9} className="p-0 border-b border-slate-700">
                          <div className="px-6 py-4 bg-slate-950">
                            <div className="grid grid-cols-2 gap-4 mb-4">
                              <div>
                                <h4 className="m-0 mb-2 text-[11px] text-slate-500 uppercase tracking-[0.5px]">B2B Customer Buyer</h4>
                                <p className="m-0 text-[13px] text-slate-200 font-bold">{inv.customerName}</p>
                                <p className="my-0.5 text-xs text-slate-400">{inv.customerAddress}</p>
                                {isMissingTin ? (
                                  <span className={`${missingTinBadgeStyle} mt-1`}>Missing TIN</span>
                                ) : (
                                  <p className="m-0 mt-1 text-xs text-sky-400 font-mono">TIN: {inv.customerTin}</p>
                                )}
                              </div>
                              <div>
                                <h4 className="m-0 mb-2 text-[11px] text-slate-500 uppercase tracking-[0.5px]">Invoice Metadata</h4>
                                <p className="m-0 text-xs text-slate-400">Invoice ID: <span className="text-sky-400 font-mono">{inv.invoiceId}</span></p>
                                <p className="my-0.5 text-xs text-slate-400">Version Lock: {inv.version}</p>
                                {inv.notes && <p className="my-0.5 text-xs text-slate-400">Notes: {inv.notes}</p>}
                              </div>
                            </div>

                            {/* Line Items Table */}
                            <table className="w-full border-collapse text-xs mb-4">
                              <thead>
                                <tr className="text-slate-500 border-b border-slate-700">
                                  <th className="text-left px-2 py-1.5">Description</th>
                                  <th className="text-center px-2 py-1.5">Type</th>
                                  <th className="text-right px-2 py-1.5">Qty</th>
                                  <th className="text-right px-2 py-1.5">Unit Price</th>
                                  <th className="text-right px-2 py-1.5">Amount</th>
                                </tr>
                              </thead>
                              <tbody>
                                {inv.lineItems.map((li, idx) => (
                                  <tr key={idx} className="border-b border-slate-800">
                                    <td className="px-2 py-1.5 text-slate-200">{li.description}</td>
                                    <td className="px-2 py-1.5 text-center text-slate-400">Item</td>
                                    <td className="px-2 py-1.5 text-right text-slate-400">{li.quantity}</td>
                                    <td className="px-2 py-1.5 text-right text-slate-400">{formatCurrency(li.unitPrice)}</td>
                                    <td className="px-2 py-1.5 text-right text-slate-200">{formatCurrency(li.amount || li.quantity * li.unitPrice)}</td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot>
                                <tr><td colSpan={4} className="px-2 py-1.5 text-right text-slate-400">Subtotal</td><td className="px-2 py-1.5 text-right text-slate-200">{formatCurrency(inv.subtotal)}</td></tr>
                                <tr><td colSpan={4} className="px-2 py-1.5 text-right text-slate-400">Output VAT ({(inv.vatRate * 100).toFixed(0)}%)</td><td className="px-2 py-1.5 text-right text-slate-200">{formatCurrency(inv.vatAmount)}</td></tr>
                                <tr><td colSpan={4} className="px-2 py-1.5 text-right text-sky-400 font-bold text-[13px]">Grand Total</td><td className="px-2 py-1.5 text-right text-sky-400 font-bold">{formatCurrency(inv.grandTotal)}</td></tr>
                              </tfoot>
                            </table>

                            {/* Outstanding & Applied Amounts */}
                            {(inv.outstandingAmount !== undefined || inv.paymentStatus) && (
                              <div className="flex gap-6 items-center mt-4 px-4 py-3 bg-slate-900 rounded-lg border border-slate-700">
                                <div>
                                  <div className="text-[11px] text-slate-400 uppercase tracking-[0.5px]">Payment Status</div>
                                  <span className="text-white text-[11px] px-2 py-0.5 rounded font-semibold mt-1" style={{ background: paymentStatusColors[inv.paymentStatus || 'UNPAID'] }}>
                                    {inv.paymentStatus || 'UNPAID'}
                                  </span>
                                </div>
                                <div>
                                  <div className="text-[11px] text-slate-400 uppercase tracking-[0.5px]">Applied Cash + EWT</div>
                                  <div className="text-sm font-semibold text-slate-200 mt-1">{formatCurrency(inv.appliedAmount || 0)}</div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-slate-400 uppercase tracking-[0.5px]">Outstanding Balance</div>
                                  <div className={(inv.outstandingAmount || 0) > 0 ? 'text-sm font-bold text-[#fbbf24] mt-1' : 'text-sm font-bold text-[#4ade80] mt-1'}>{formatCurrency(inv.outstandingAmount || 0)}</div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-slate-400 uppercase tracking-[0.5px]">Credit Balance / Excess Payment</div>
                                  <div className={Math.max(0, (inv.appliedAmount || 0) - invoiceMemoTotals(inv).netAdjusted) > 0 ? 'text-sm font-bold text-sky-400 mt-1' : 'text-sm font-bold text-slate-500 mt-1'}>
                                    {formatCurrency(Math.max(0, (inv.appliedAmount || 0) - invoiceMemoTotals(inv).netAdjusted))}
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Collections / Payments History */}
                            <div className="mt-5">
                              <div className="flex justify-between items-center mb-2.5">
                                <h4 className="m-0 text-xs text-slate-400 uppercase tracking-[0.5px]">Collections / Payments</h4>
                                {canRecordPayments && (
                                  <Button
                                    variant="success"
                                    size="sm"
                                    onClick={() => openPaymentForm(inv)}
                                    disabled={(inv.outstandingAmount || 0) <= 0}
                                  >
                                    + Record Payment
                                  </Button>
                                )}
                              </div>

                              {paymentsLoading === inv.invoiceId ? (
                                <p className="text-slate-400 text-xs m-0">Loading payments...</p>
                              ) : (paymentsByInvoice[inv.invoiceId] || []).length === 0 ? (
                                <p className="text-slate-500 text-xs m-0">No payments recorded for this invoice.</p>
                              ) : (
                                <table className="w-full border-collapse text-xs">
                                  <thead>
                                    <tr className="text-slate-500 border-b border-slate-700">
                                      <th className="text-left px-2 py-1.5">Date</th>
                                      <th className="text-left px-2 py-1.5">Method</th>
                                      <th className="text-left px-2 py-1.5">Reference</th>
                                      <th className="text-right px-2 py-1.5">Cash</th>
                                      <th className="text-right px-2 py-1.5">EWT</th>
                                      <th className="text-right px-2 py-1.5">Applied</th>
                                      <th className="text-left px-2 py-1.5">BIR 2307 Status</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(paymentsByInvoice[inv.invoiceId] || []).map((p) => (
                                      <tr key={p.paymentId} className="border-b border-slate-800">
                                        <td className="px-2 py-1.5 text-slate-400">{formatDate(p.paymentDate)}</td>
                                        <td className="px-2 py-1.5 text-slate-200">{paymentMethodLabels[p.paymentMethod]}</td>
                                        <td className="px-2 py-1.5 text-slate-400 font-mono text-[11px]">{p.referenceNumber || '-'}</td>
                                        <td className="px-2 py-1.5 text-right text-slate-200">{formatCurrency(p.amount)}</td>
                                        <td className={p.ewtAmount > 0 ? 'px-2 py-1.5 text-right text-[#fbbf24]' : 'px-2 py-1.5 text-right text-slate-500'}>{p.ewtAmount > 0 ? formatCurrency(p.ewtAmount) : '-'}</td>
                                        <td className="px-2 py-1.5 text-right text-sky-400 font-semibold">{formatCurrency(p.appliedAmount)}</td>
                                        <td className="px-2 py-1.5 text-slate-400">
                                          {p.bir2307 ? (
                                            <span className={p.bir2307.status === 'RECEIVED' ? 'bg-emerald-900 text-white text-[10px] px-1.5 py-[1px] rounded-[3px] font-semibold' : 'bg-[#b45309] text-white text-[10px] px-1.5 py-[1px] rounded-[3px] font-semibold'}>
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
                            <div className="mt-5">
                              <div className="flex justify-between items-center mb-2.5">
                                <h4 className="m-0 text-xs text-slate-400 uppercase tracking-[0.5px]">Credit / Debit Memos</h4>
                                <div className="flex gap-1.5">
                                  {canIssueMemos && (
                                    <>
                                      <Button variant="danger" size="sm" onClick={() => openMemoModal(inv, 'CREDIT')}>Issue Credit Memo</Button>
                                      <Button variant="success" size="sm" onClick={() => openMemoModal(inv, 'DEBIT')}>Issue Debit Memo</Button>
                                    </>
                                  )}
                                </div>
                              </div>

                              {memosError && (
                                <p className="text-red-300 text-xs m-0 mb-2">{memosError}</p>
                              )}

                              {memosLoading === inv.invoiceId ? (
                                <p className="text-slate-400 text-xs m-0">Loading memo history...</p>
                              ) : (memosByInvoice[inv.invoiceId] || []).length === 0 ? (
                                <p className="text-slate-500 text-xs m-0">
                                  No credit or debit memos issued for this invoice.
                                </p>
                              ) : (
                                <>
                                  <div className="flex gap-6 items-center px-4 py-3 bg-slate-900 rounded-lg border border-slate-700 mb-3">
                                    <div>
                                      <div className="text-[11px] text-slate-400 uppercase tracking-[0.5px]">Total Credit Memos</div>
                                      <div className="text-sm font-bold text-[#f87171] mt-1">{formatCurrency(invoiceMemoTotals(inv).credits)}</div>
                                    </div>
                                    <div>
                                      <div className="text-[11px] text-slate-400 uppercase tracking-[0.5px]">Total Debit Memos</div>
                                      <div className="text-sm font-bold text-[#4ade80] mt-1">{formatCurrency(invoiceMemoTotals(inv).debits)}</div>
                                    </div>
                                    <div>
                                      <div className="text-[11px] text-slate-400 uppercase tracking-[0.5px]">Net Adjusted Invoice Total</div>
                                      <div className="text-sm font-bold text-sky-400 mt-1">{formatCurrency(invoiceMemoTotals(inv).netAdjusted)}</div>
                                    </div>
                                  </div>
                                  <div className="flex flex-col gap-2.5">
                                    {memoHistoryCards(inv).map(({ memo: m, netTotal }) => (
                                      <div key={m.memoId} className="bg-slate-900 border border-slate-700 rounded-lg p-3">
                                        <div className="flex justify-between items-center mb-1.5">
                                          <strong className="text-slate-50 text-[13px] font-mono">{m.memoNumber}</strong>
                                          <span className={m.type === 'CREDIT' ? creditMemoBadgeStyle : debitMemoBadgeStyle}>
                                            {m.type === 'CREDIT' ? 'Credit Memo' : 'Debit Memo'}
                                          </span>
                                        </div>
                                        <div className="text-xs text-slate-400 mb-1">
                                          {formatDate(m.issuedDate)} · Reason: {m.reasonDescription}
                                        </div>
                                        <div className="flex gap-5 text-xs flex-wrap">
                                          <span>Base: <strong className="text-slate-200">{formatCurrency(m.adjustedBaseAmount)}</strong></span>
                                          <span>VAT: <strong className="text-slate-200">{formatCurrency(m.adjustedVatAmount)}</strong></span>
                                          <span>Adjustment: <strong className={m.type === 'CREDIT' ? 'text-[#f87171]' : 'text-[#4ade80]'}>{formatCurrency(m.totalAdjustmentAmount)}</strong></span>
                                          <span>Net Invoice Total: <strong className="text-sky-400">{formatCurrency(netTotal)}</strong></span>
                                        </div>
                                        {m.notes && <div className="text-[11px] text-slate-500 mt-1.5">Notes: {m.notes}</div>}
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
        <div className={modalOverlayStyle} onClick={resetForm}>
          <div className={modalContainerStyle} onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold m-0 mb-5 text-slate-50">
              {editingId ? 'Edit Draft Invoice' : 'Create Sales Invoice Draft'}
            </h2>

            {formError && (
              <div className="bg-[#450a0a] border border-[#991b1b] text-red-300 px-3.5 py-2.5 rounded-md text-[13px] mb-4">
                {formError}
              </div>
            )}

            <form onSubmit={editingId ? handleEdit : handleCreate}>
              <div className="mb-4">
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

              <div className="grid grid-cols-2 gap-3 mb-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className={labelStyle}>Customer TIN *</label>
                    {(!form.customerTin || form.customerTin.trim() === '') ? (
                      <span className={missingTinBadgeStyle}>Required for BIR Compliance</span>
                    ) : (
                      <span className="text-[10px] text-emerald-400 font-semibold">Master Data Auto-Filled</span>
                    )}
                  </div>
                  <input
                    name="customerTin"
                    value={form.customerTin}
                    onChange={handleFormChange}
                    className={form.customerTin ? lockedInputStyle : inputStyle}
                    placeholder="000-000-000-000"
                    title={form.customerTin ? 'TIN auto-populated from customer master data' : 'Enter customer TIN'}
                  />
                </div>
                <div>
                  <label className={labelStyle}>Output VAT Classification *</label>
                  <select name="vatRate" value={form.vatRate} onChange={handleFormChange as any} className={inputStyle}>
                    <option value={form.vatRate}>
                      {(parseFloat(form.vatRate) * 100).toFixed(0)}% Active Output VAT
                    </option>
                    <option value="0.00">0% Zero-Rated / Exempt Sales</option>
                  </select>
                </div>
              </div>

              <div className="mb-4">
                <label className={labelStyle}>Registered Business Address *</label>
                <input name="customerAddress" value={form.customerAddress} onChange={handleFormChange} className={inputStyle} placeholder="Full tax registered address" />
              </div>

              <div className="grid grid-cols-2 gap-3 mb-4">
                <div>
                  <label className={labelStyle}>Invoice Date *</label>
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
                    className={inputStyle}
                  />
                </div>
                <div>
                  <label className={labelStyle}>Due Date {isPaidUpfront ? '(Paid Upfront)' : '*'}</label>
                  <input
                    name="dueDate"
                    type="date"
                    value={form.dueDate}
                    onChange={handleFormChange}
                    className={isPaidUpfront ? lockedInputStyle : inputStyle}
                    disabled={isPaidUpfront}
                  />
                </div>
              </div>

              {!editingId && (
                <div className="mb-4">
                  <label className="flex items-center gap-2 text-[13px] text-sky-400 cursor-pointer select-none bg-slate-950 px-3 py-2.5 rounded-md border border-slate-700">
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
                      className="cursor-pointer"
                    />
                    <strong>Paid Upfront (Immediate Full Cash Collection)</strong>
                  </label>
                </div>
              )}

              <div className="mb-4">
                <div className="flex justify-between items-center mb-2">
                  <label className={`${labelStyle} m-0`}>Line Items *</label>
                  <div className="flex gap-1.5">
                    <Button variant="subtle" size="sm" type="button" onClick={() => addLineItem('item')}>+ Item</Button>
                    <Button variant="subtle" size="sm" type="button" onClick={() => addLineItem('service')}>+ Service</Button>
                  </div>
                </div>

                {/* Line Items Table Column Header Labels */}
                <div className="grid grid-cols-[70px_3fr_1fr_1fr_36px] gap-2 mb-1.5 text-[11px] font-semibold text-slate-400 uppercase">
                  <span>Type</span>
                  <span>Description</span>
                  <span>Quantity</span>
                  <span>Unit Price (₱)</span>
                  <span></span>
                </div>

                {lineItems.map((li, idx) => (
                  <div key={idx} className={li.type === 'item' ? 'grid grid-cols-[70px_3fr_1fr_1fr_36px] gap-2 mb-1.5 items-center' : 'grid grid-cols-[70px_3fr_1fr_36px] gap-2 mb-1.5 items-center'}>
                    <span
                      onClick={() => setLineItems((prev) => { const n = [...prev]; n[idx] = { ...n[idx], type: n[idx].type === 'item' ? 'service' : 'item', quantity: '1' }; return n; })}
                      className={li.type === 'item'
                        ? 'bg-blue-500 text-white text-[10px] px-2 py-1.5 rounded font-semibold cursor-pointer text-center uppercase'
                        : 'bg-violet-500 text-white text-[10px] px-2 py-1.5 rounded font-semibold cursor-pointer text-center uppercase'}
                    >
                      {li.type}
                    </span>
                    <input value={li.description} onChange={(e) => handleLineItemChange(idx, 'description', e.target.value)} className={inputStyle} placeholder="Item or service description" />
                    {li.type === 'item' ? (
                      <>
                        <input type="number" min="1" value={li.quantity} onChange={(e) => handleLineItemChange(idx, 'quantity', e.target.value)} className={inputStyle} placeholder="Qty" />
                        <input type="number" min="0" step="0.01" value={li.unitPrice} onChange={(e) => handleLineItemChange(idx, 'unitPrice', e.target.value)} className={inputStyle} placeholder="Price (₱)" />
                      </>
                    ) : (
                      <input type="number" min="0" step="0.01" value={li.unitPrice} onChange={(e) => handleLineItemChange(idx, 'unitPrice', e.target.value)} className={inputStyle} placeholder="Fee (₱)" />
                    )}
                    <button type="button" onClick={() => removeLineItem(idx)} disabled={lineItems.length <= 1} className="bg-transparent border-none text-red-500 text-lg cursor-pointer p-0">&times;</button>
                  </div>
                ))}
              </div>

              {/* Subtotal & Output VAT Preview */}
              <div className="bg-slate-950 p-3 rounded-md mb-5 text-[13px]">
                <div className="flex justify-between text-slate-400 mb-1">
                  <span>Subtotal:</span>
                  <strong className="text-slate-50">{formatCurrency(calcSubtotal())}</strong>
                </div>
                <div className="flex justify-between text-slate-400 mb-1">
                  <span>Output VAT ({(parseFloat(form.vatRate) * 100).toFixed(0)}%):</span>
                  <strong className="text-slate-50">{formatCurrency(calcVat())}</strong>
                </div>
                <div className="flex justify-between text-sky-400 font-bold text-sm border-t border-slate-700 pt-1.5 mt-1.5">
                  <span>Grand Total:</span>
                  <span>{formatCurrency(calcGrandTotal())}</span>
                </div>
              </div>

              <div className="flex gap-2.5 justify-end">
                <Button variant="secondary" type="button" onClick={resetForm}>Cancel</Button>
                <Button variant="primary" type="submit" disabled={saving}>
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Invoice Draft'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment & BIR 2307 Modal */}
      {showPaymentForm && (
        <div className={modalOverlayStyle} onClick={closePaymentForm}>
          <div className={modalContainerStyle} onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold m-0 mb-4 text-slate-50">
              Record Payment Collection & BIR Form 2307 EWT
            </h2>

            {paymentsError && (
              <div className="bg-red-900 border border-[#f87171] text-[#fecaca] px-3.5 py-2.5 rounded-md mb-4 text-[13px]">
                <strong>Error:</strong> {paymentsError}
              </div>
            )}

            <form onSubmit={handleRecordPayment}>
              <div className="grid grid-cols-2 gap-3 mb-3.5">
                <div>
                  <label className={labelStyle}>Payment Date *</label>
                  <input name="paymentDate" type="date" value={paymentForm.paymentDate} onChange={handlePaymentFormChange} className={inputStyle} required />
                </div>
                <div>
                  <label className={labelStyle}>Payment Method *</label>
                  <select name="paymentMethod" value={paymentForm.paymentMethod} onChange={handlePaymentFormChange} className={inputStyle}>
                    <option value="CASH">Cash</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CHECK">Check</option>
                    <option value="ONLINE_TRANSFER">Online Transfer</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 mb-3.5">
                <div>
                  <label className={labelStyle}>Cash Payment Amount (₱) *</label>
                  <input name="amount" type="number" step="0.01" value={paymentForm.amount} onChange={handlePaymentFormChange} className={inputStyle} required />
                </div>
                <div>
                  <label className={labelStyle}>Reference Number</label>
                  <input name="referenceNumber" value={paymentForm.referenceNumber} onChange={handlePaymentFormChange} className={inputStyle} placeholder="Bank ref / Check #" />
                </div>
              </div>

              {/* BIR EWT 2307 Section */}
              <div className="bg-slate-950 border border-slate-700 rounded-md p-3.5 mb-4">
                <div className="flex justify-between items-center mb-2">
                  <label className={`${labelStyle} m-0 text-sky-400 font-bold`}>
                    Creditable EWT Withholding (BIR Form 2307)
                  </label>
                  <div className="flex gap-1.5">
                    <Button variant="subtle" size="sm" type="button" onClick={() => applyEwtRate(1)}>1% Goods</Button>
                    <Button variant="subtle" size="sm" type="button" onClick={() => applyEwtRate(2)}>2% Services</Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 mb-2.5">
                  <div>
                    <label className={labelStyle}>EWT Withholding Amount (₱)</label>
                    <input name="ewtAmount" type="number" step="0.01" value={paymentForm.ewtAmount} onChange={handlePaymentFormChange} className={inputStyle} placeholder="0.00" />
                  </div>
                  <div>
                    <label className={labelStyle}>BIR 2307 Status</label>
                    <select name="bir2307Status" value={paymentForm.bir2307Status} onChange={handlePaymentFormChange} className={inputStyle}>
                      <option value="">No EWT Withheld</option>
                      <option value="EXPECTED">2307 EXPECTED</option>
                      <option value="RECEIVED">2307 RECEIVED</option>
                    </select>
                  </div>
                </div>

                {paymentForm.bir2307Status === 'RECEIVED' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelStyle}>2307 Certificate Ref # *</label>
                      <input name="bir2307ReferenceNumber" value={paymentForm.bir2307ReferenceNumber} onChange={handlePaymentFormChange} className={inputStyle} placeholder="Cert Ref #" />
                    </div>
                    <div>
                      <label className={labelStyle}>Tax Period (e.g. Q3 2026)</label>
                      <input name="bir2307TaxPeriod" value={paymentForm.bir2307TaxPeriod} onChange={handlePaymentFormChange} className={inputStyle} placeholder="YYYY-Q#" />
                    </div>
                  </div>
                )}
              </div>

              <div className="mb-5">
                <label className={labelStyle}>Notes</label>
                <textarea name="notes" value={paymentForm.notes} onChange={handlePaymentFormChange} className={`${inputStyle} h-[50px] resize-none`} />
              </div>

              <div className="flex gap-2.5 justify-end">
                <Button variant="secondary" type="button" onClick={closePaymentForm}>Cancel</Button>
                <Button variant="primary" type="submit" disabled={recordingPayment}>
                  {recordingPayment ? 'Recording...' : 'Record Payment'}
                </Button>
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

      {dialogOpen && pendingIssue && (
        <ConfirmDialog
          open={dialogOpen}
          title="Confirm Sales Invoice Issuance"
          message={`Are you sure you want to issue this sales invoice for ${pendingIssue.inv.customerName}?

This will consume the next available BIR sequence number from register "${pendingIssue.series.series_prefix || pendingIssue.series.document_type}" (Next: #${pendingIssue.series.next_number}).`}
          confirmLabel="Issue Invoice"
          busy={dialogBusy}
          onConfirm={() => performIssue()}
          onClose={() => {
            if (!dialogBusy) {
              setDialogOpen(false);
              setPendingIssue(null);
            }
          }}
        />
      )}

      {dialogOpen && !pendingIssue && pendingVoid && (
        <ConfirmDialog
          open={dialogOpen}
          title="Void Sales Invoice"
          message={`Voiding sales invoice ${pendingVoid.invoiceNumber} (${pendingVoid.customerName}) for ${formatCurrency(pendingVoid.grandTotal)} is irreversible and will be recorded in the audit log.

Provide a reason to continue.`}
          confirmLabel="Void Invoice"
          danger
          requireReason
          reasonLabel="Void Reason"
          reasonPlaceholder="e.g. Duplicate billing, cancelled per customer request"
          busy={dialogBusy}
          onConfirm={(reason) => reason && performVoid(reason)}
          onClose={() => {
            if (!dialogBusy) {
              setDialogOpen(false);
              setPendingVoid(null);
            }
          }}
        />
      )}
    </div>
  );
}

// Styling Definitions
const modalOverlayStyle =
  'fixed inset-0 bg-black/75 backdrop-blur flex items-center justify-center z-[100] p-4';

const modalContainerStyle =
  'bg-slate-900 border border-slate-700 rounded-[10px] p-6 w-full max-w-[600px] max-h-[90vh] overflow-y-auto shadow-[0_20px_25px_-5px_rgba(0,0,0,0.5)]';

const inputStyle =
  'w-full bg-slate-950 border border-slate-700 text-slate-50 px-3 py-2 rounded-md text-[13px] outline-none box-border';

const lockedInputStyle =
  'w-full bg-slate-950 border border-slate-700 text-slate-400 px-3 py-2 rounded-md text-[13px] box-border cursor-not-allowed';

const labelStyle = 'block text-xs font-semibold text-slate-400 mb-1';

const missingTinBadgeStyle =
  'bg-[#78350f] text-[#fde047] border border-amber-600 px-1.5 py-0.5 rounded text-[10px] font-bold tracking-[0.04em] inline-block';

const tinBadgeStyle =
  'bg-slate-950 text-sky-400 border border-[#2b8a87] px-1.5 py-0.5 rounded text-[11px] font-semibold inline-block font-mono';

const creditMemoBadgeStyle =
  'bg-red-900 text-[#fecaca] border border-[#f87171] px-2 py-0.5 rounded text-[11px] font-bold inline-block';

const debitMemoBadgeStyle =
  'bg-[#166534] text-[#bbf7d0] border border-[#4ade80] px-2 py-0.5 rounded text-[11px] font-bold inline-block';
