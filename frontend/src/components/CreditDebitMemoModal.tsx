import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { api } from '../services/api';
import type {
  ApiResponse,
  CreateMemoInput,
  Memo,
  MemoReasonCode,
  MemoType,
} from '../types';

/**
 * Issue Credit / Debit Memo modal.
 *
 * Thin UI layer over the existing memo backend (invoice-service
 * memo.routes / memo.service). Submits only the user-requested adjustment and
 * reason; the backend computes VAT and total adjustment amounts (source of
 * truth). HTTP 423 (PERIOD_LOCKED) is surfaced as a specific
 * accounting-period message rather than a generic error.
 */

interface MemoLineItemReference {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

interface MemoInvoiceContext {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  status: string;
  grandTotal: number;
  vatRate: number;
  lineItems: MemoLineItemReference[];
}

interface CreditDebitMemoModalProps {
  invoice: MemoInvoiceContext;
  initialType: MemoType;
  onClose: () => void;
  onIssued: (memo: Memo) => void;
}

const REASON_LABELS: Record<MemoReasonCode, string> = {
  SALES_RETURN: 'Sales Return',
  SALES_ALLOWANCE: 'Sales Allowance',
  PRICE_CORRECTION: 'Price Correction',
  UNDERBILLING_CORRECTION: 'Underbilling Correction',
  OTHER: 'Other',
};

const REASON_PLACEHOLDERS: Partial<Record<MemoReasonCode, string>> = {
  SALES_RETURN: 'e.g. Damaged goods returned by the customer',
  SALES_ALLOWANCE: 'e.g. Post-sale allowance granted to the customer',
  PRICE_CORRECTION: 'e.g. Price discrepancy corrected on the invoice',
  UNDERBILLING_CORRECTION: 'e.g. Additional charges underbilled on the original invoice',
  OTHER: 'Describe the reason for the adjustment',
};

const TYPE_LABELS: Record<MemoType, string> = {
  CREDIT: 'Credit Memo',
  DEBIT: 'Debit Memo',
};

interface MemoSubmitError {
  kind:
    | 'period_locked'
    | 'validation'
    | 'not_eligible'
    | 'not_found'
    | 'conflict'
    | 'generic';
  message: string;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatCurrency(n: number): string {
  return '₱' + n.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatPeriod(period: string): string {
  const [year, month] = period.split('-');
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const monthName = monthNames[Number(month) - 1];
  return monthName && year ? `${monthName} ${year}` : period;
}

function buildSubmitError(res: ApiResponse<Memo> | undefined): MemoSubmitError {
  const code = res?.code;

  if (code === 'PERIOD_LOCKED') {
    const period = res?.details?.period as string | undefined;
    return {
      kind: 'period_locked',
      message: period
        ? `The ${formatPeriod(period)} reporting period is locked. You cannot issue a memo against this invoice.`
        : 'This accounting period is locked. A credit/debit memo cannot be issued for an invoice in a locked reporting period.',
    };
  }

  if (code === 'INVOICE_NOT_ISSUED') {
    return {
      kind: 'not_eligible',
      message:
        res?.error ||
        'This invoice is not eligible for memos. Only invoices with ISSUED status can have credit/debit memos issued against them.',
    };
  }

  if (code === 'INVOICE_OVER_CREDIT_EXCEEDED') {
    return {
      kind: 'validation',
      message:
        res?.error ||
        'The adjustment amount exceeds the allowed invoice amount.',
    };
  }

  if (code === 'INVALID_INPUT') {
    return {
      kind: 'validation',
      message:
        res?.error || 'The memo details provided are invalid. Please review the entered values.',
    };
  }

  if (code === 'NOT_FOUND') {
    return {
      kind: 'not_found',
      message: 'The invoice could not be found. It may have been deleted.',
    };
  }

  if (code === 'CONFLICT') {
    return {
      kind: 'conflict',
      message:
        'The invoice was changed by another user. Please refresh the invoice and try again.',
    };
  }

  return { kind: 'generic', message: 'Unable to issue the memo. Please try again.' };
}

export default function CreditDebitMemoModal({
  invoice,
  initialType,
  onClose,
  onIssued,
}: CreditDebitMemoModalProps) {
  const [type, setType] = useState<MemoType>(initialType);
  const [reasonCode, setReasonCode] = useState<MemoReasonCode | ''>('');
  const [reasonDescription, setReasonDescription] = useState('');
  const [adjustedBaseAmount, setAdjustedBaseAmount] = useState('');
  const [adjustedVatAmount, setAdjustedVatAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<MemoSubmitError | null>(null);
  const reasonRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [submitting, onClose]);

  useEffect(() => {
    reasonRef.current?.focus();
  }, []);

  const handleTypeChange = (next: MemoType) => {
    setType(next);
    setError(null);
  };

  const validate = (): string | null => {
    if (!reasonCode) return 'Select an adjustment reason.';
    if (!reasonDescription.trim()) return 'Adjustment reason description is required.';
    const base = parseFloat(adjustedBaseAmount);
    if (adjustedBaseAmount.trim() === '' || isNaN(base) || base <= 0) {
      return 'Adjustment amount must be a positive number.';
    }
    if (adjustedVatAmount.trim() !== '') {
      const vat = parseFloat(adjustedVatAmount);
      if (isNaN(vat) || vat < 0) return 'VAT amount must be a non-negative number.';
    }
    return null;
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    const validationMessage = validate();
    if (validationMessage) {
      setError({ kind: 'validation', message: validationMessage });
      return;
    }

    const payload: CreateMemoInput = {
      originalInvoiceId: invoice.invoiceId,
      adjustedBaseAmount: round2(parseFloat(adjustedBaseAmount)),
      reasonCode: reasonCode as MemoReasonCode,
      reasonDescription: reasonDescription.trim(),
      ...(adjustedVatAmount.trim() !== ''
        ? { adjustedVatAmount: round2(parseFloat(adjustedVatAmount)) }
        : {}),
      ...(notes.trim() !== '' ? { notes: notes.trim() } : {}),
    };

    setSubmitting(true);
    setError(null);
    try {
      const res =
        type === 'CREDIT'
          ? await api.createCreditMemo(payload)
          : await api.createDebitMemo(payload);

      if (res.success && res.data) {
        onIssued(res.data);
      } else {
        setError(buildSubmitError(res));
      }
    } catch {
      setError({ kind: 'generic', message: 'Unable to reach the server. Please try again.' });
    } finally {
      setSubmitting(false);
    }
  };

  const vatRatePercent = (invoice.vatRate * 100).toFixed(0);
  const title = `Issue ${TYPE_LABELS[type]}`;
  const submitLabel = submitting
    ? `Issuing ${TYPE_LABELS[type]}...`
    : `Issue ${TYPE_LABELS[type]}`;

  return (
    <div style={overlayStyle} onClick={() => !submitting && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="credit-debit-memo-title"
        style={containerStyle}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={headerStyle}>
          <h2 id="credit-debit-memo-title" style={titleStyle}>
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            style={closeBtnStyle}
          >
            &times;
          </button>
        </div>

        {error && (
          <div style={errorStyle}>
            <strong>
              {error.kind === 'period_locked' ? 'Period Locked' : 'Unable to issue memo'}:
            </strong>{' '}
            {error.message}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {/* Memo Type */}
          <div style={{ marginBottom: 16 }}>
            <span style={labelStyle}>Memo Type</span>
            <div style={{ display: 'flex', gap: 18, marginTop: 6 }}>
              <label style={radioLabelStyle}>
                <input
                  type="radio"
                  name="memoType"
                  value="CREDIT"
                  checked={type === 'CREDIT'}
                  onChange={() => handleTypeChange('CREDIT')}
                  disabled={submitting}
                />
                Credit Memo
              </label>
              <label style={radioLabelStyle}>
                <input
                  type="radio"
                  name="memoType"
                  value="DEBIT"
                  checked={type === 'DEBIT'}
                  onChange={() => handleTypeChange('DEBIT')}
                  disabled={submitting}
                />
                Debit Memo
              </label>
            </div>
          </div>

          {/* Invoice context */}
          <div style={contextBoxStyle}>
            <div style={contextRowStyle}>
              <span style={contextLabelStyle}>Invoice</span>
              <strong style={contextValueStyle}>{invoice.invoiceNumber}</strong>
            </div>
            <div style={contextRowStyle}>
              <span style={contextLabelStyle}>Customer</span>
              <strong style={contextValueStyle}>{invoice.customerName}</strong>
            </div>
            <div style={contextRowStyle}>
              <span style={contextLabelStyle}>Invoice Status</span>
              <strong style={contextValueStyle}>{invoice.status}</strong>
            </div>
            <div style={contextRowStyle}>
              <span style={contextLabelStyle}>Grand Total</span>
              <strong style={{ ...contextValueStyle, color: '#38bdf8' }}>
                {formatCurrency(invoice.grandTotal)}
              </strong>
            </div>
          </div>

          {/* Adjustment Reason */}
          <div style={{ marginBottom: 16 }}>
            <label htmlFor="memo-reason-code" style={labelStyle}>
              Adjustment Reason *
            </label>
            <select
              id="memo-reason-code"
              ref={reasonRef}
              value={reasonCode}
              onChange={(e) => {
                setReasonCode(e.target.value as MemoReasonCode);
                setError(null);
              }}
              disabled={submitting}
              style={inputStyle}
            >
              <option value="">Select a reason...</option>
              {(Object.keys(REASON_LABELS) as MemoReasonCode[]).map((code) => (
                <option key={code} value={code}>
                  {REASON_LABELS[code]}
                </option>
              ))}
            </select>
          </div>

          <div style={{ marginBottom: 16 }}>
            <label htmlFor="memo-reason-description" style={labelStyle}>
              Reason Description *
            </label>
            <textarea
              id="memo-reason-description"
              value={reasonDescription}
              onChange={(e) => {
                setReasonDescription(e.target.value);
                setError(null);
              }}
              disabled={submitting}
              style={{ ...inputStyle, height: 60, resize: 'none' }}
              placeholder={reasonCode ? REASON_PLACEHOLDERS[reasonCode] : 'Describe the reason for the adjustment'}
            />
          </div>

          {/* Invoice line items (reference) */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 6 }}>
              Invoice Line Items (reference)
            </div>
            <div style={{ maxHeight: 120, overflowY: 'auto', border: '1px solid #334155', borderRadius: 6 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ color: '#64748b', background: '#0f172a' }}>
                    <th style={{ textAlign: 'left', padding: '6px 8px' }}>Description</th>
                    <th style={{ textAlign: 'right', padding: '6px 8px' }}>Qty</th>
                    <th style={{ textAlign: 'right', padding: '6px 8px' }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.lineItems.map((li, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #1e293b' }}>
                      <td style={{ padding: '6px 8px', color: '#e2e8f0' }}>{li.description}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>{li.quantity}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(li.amount || li.quantity * li.unitPrice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Adjustment Amount */}
          <div style={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 6, padding: 14, marginBottom: 16 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 10 }}>
              Memo Adjustment
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 8 }}>
              <div>
                <label htmlFor="memo-adjusted-base" style={labelStyle}>
                  Adjustment Amount (₱) *
                </label>
                <input
                  id="memo-adjusted-base"
                  type="number"
                  min="0"
                  step="0.01"
                  value={adjustedBaseAmount}
                  onChange={(e) => {
                    setAdjustedBaseAmount(e.target.value);
                    setError(null);
                  }}
                  disabled={submitting}
                  style={inputStyle}
                  placeholder="0.00"
                />
                <div style={{ fontSize: 10, color: '#64748b', marginTop: 3 }}>
                  Net of VAT
                </div>
              </div>
              <div>
                <label htmlFor="memo-adjusted-vat" style={labelStyle}>
                  VAT Amount (₱)
                </label>
                <input
                  id="memo-adjusted-vat"
                  type="number"
                  min="0"
                  step="0.01"
                  value={adjustedVatAmount}
                  onChange={(e) => {
                    setAdjustedVatAmount(e.target.value);
                    setError(null);
                  }}
                  disabled={submitting}
                  style={inputStyle}
                  placeholder="Leave blank to auto-compute"
                />
                <div style={{ fontSize: 10, color: '#64748b', marginTop: 3 }}>
                  Optional — system computes at {vatRatePercent}% VAT
                </div>
              </div>
            </div>
            <div style={{ fontSize: 11, color: '#64748b' }}>
              VAT and the total adjustment amount are calculated and validated by
              the system when the memo is issued.
            </div>
          </div>

          <div style={{ marginBottom: 16 }}>
            <label htmlFor="memo-notes" style={labelStyle}>
              Notes
            </label>
            <input
              id="memo-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={submitting}
              style={inputStyle}
              placeholder="Optional internal notes"
            />
          </div>

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button type="button" onClick={onClose} disabled={submitting} style={secondaryBtnStyle}>
              Cancel
            </button>
            <button type="submit" disabled={submitting} style={primaryBtnStyle}>
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Styling Definitions (mirrors the dark-theme conventions used in pages)
const overlayStyle: CSSProperties = {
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

const containerStyle: CSSProperties = {
  background: '#1e293b',
  border: '1px solid #334155',
  borderRadius: 10,
  padding: 24,
  width: '100%',
  maxWidth: 620,
  maxHeight: '90vh',
  overflowY: 'auto',
  boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: 16,
};

const titleStyle: CSSProperties = {
  fontSize: 18,
  fontWeight: 700,
  margin: 0,
  color: '#f8fafc',
};

const closeBtnStyle: CSSProperties = {
  background: 'transparent',
  border: 'none',
  color: '#94a3b8',
  fontSize: 22,
  lineHeight: 1,
  cursor: 'pointer',
  padding: 0,
};

const errorStyle: CSSProperties = {
  background: '#7f1d1d',
  border: '1px solid #f87171',
  color: '#fecaca',
  padding: '10px 14px',
  borderRadius: 6,
  marginBottom: 16,
  fontSize: 13,
};

const labelStyle: CSSProperties = {
  display: 'block',
  fontSize: 12,
  fontWeight: 600,
  color: '#94a3b8',
  marginBottom: 4,
};

const radioLabelStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  fontSize: 13,
  fontWeight: 600,
  color: '#e2e8f0',
  cursor: 'pointer',
  userSelect: 'none',
};

const inputStyle: CSSProperties = {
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

const contextBoxStyle: CSSProperties = {
  background: '#0f172a',
  border: '1px solid #334155',
  borderRadius: 6,
  padding: '10px 14px',
  marginBottom: 16,
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: '6px 16px',
};

const contextRowStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 12,
};

const contextLabelStyle: CSSProperties = {
  fontSize: 11,
  color: '#64748b',
  textTransform: 'uppercase',
  letterSpacing: '0.4px',
};

const contextValueStyle: CSSProperties = {
  fontSize: 12,
  color: '#e2e8f0',
};

const primaryBtnStyle: CSSProperties = {
  background: '#2563eb',
  color: '#ffffff',
  border: 'none',
  padding: '8px 16px',
  borderRadius: 6,
  fontWeight: 600,
  fontSize: 13,
  cursor: 'pointer',
};

const secondaryBtnStyle: CSSProperties = {
  background: '#334155',
  color: '#f8fafc',
  border: 'none',
  padding: '8px 16px',
  borderRadius: 6,
  fontWeight: 600,
  fontSize: 13,
  cursor: 'pointer',
};
