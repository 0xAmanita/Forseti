import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../services/api';
import Button from './Button';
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
    <div className={overlayStyle} onClick={() => !submitting && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="credit-debit-memo-title"
        className={containerStyle}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={headerStyle}>
          <h2 id="credit-debit-memo-title" className={titleStyle}>
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            className={closeBtnStyle}
          >
            &times;
          </button>
        </div>

        {error && (
          <div className={errorStyle}>
            <strong>
              {error.kind === 'period_locked' ? 'Period Locked' : 'Unable to issue memo'}:
            </strong>{' '}
            {error.message}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {/* Memo Type */}
          <div className="mb-4">
            <span className={labelStyle}>Memo Type</span>
            <div className="flex gap-[18px] mt-1.5">
              <label className={radioLabelStyle}>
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
              <label className={radioLabelStyle}>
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
          <div className={contextBoxStyle}>
            <div className={contextRowStyle}>
              <span className={contextLabelStyle}>Invoice</span>
              <strong className={contextValueStyle}>{invoice.invoiceNumber}</strong>
            </div>
            <div className={contextRowStyle}>
              <span className={contextLabelStyle}>Customer</span>
              <strong className={contextValueStyle}>{invoice.customerName}</strong>
            </div>
            <div className={contextRowStyle}>
              <span className={contextLabelStyle}>Invoice Status</span>
              <strong className={contextValueStyle}>{invoice.status}</strong>
            </div>
            <div className={contextRowStyle}>
              <span className={contextLabelStyle}>Grand Total</span>
              <strong className="text-xs text-sky-400">
                {formatCurrency(invoice.grandTotal)}
              </strong>
            </div>
          </div>

          {/* Adjustment Reason */}
          <div className="mb-4">
            <label htmlFor="memo-reason-code" className={labelStyle}>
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
              className={inputStyle}
            >
              <option value="">Select a reason...</option>
              {(Object.keys(REASON_LABELS) as MemoReasonCode[]).map((code) => (
                <option key={code} value={code}>
                  {REASON_LABELS[code]}
                </option>
              ))}
            </select>
          </div>

          <div className="mb-4">
            <label htmlFor="memo-reason-description" className={labelStyle}>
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
              className={`${inputStyle} h-[60px] resize-none`}
              placeholder={reasonCode ? REASON_PLACEHOLDERS[reasonCode] : 'Describe the reason for the adjustment'}
            />
          </div>

          {/* Invoice line items (reference) */}
          <div className="mb-4">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-[0.5px] mb-1.5">
              Invoice Line Items (reference)
            </div>
            <div className="max-h-[120px] overflow-y-auto border border-slate-700 rounded-md">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="text-slate-500 bg-slate-950">
                    <th className="text-left px-2 py-1.5">Description</th>
                    <th className="text-right px-2 py-1.5">Qty</th>
                    <th className="text-right px-2 py-1.5">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.lineItems.map((li, idx) => (
                    <tr key={idx} className="border-b border-slate-900">
                      <td className="px-2 py-1.5 text-slate-200">{li.description}</td>
                      <td className="px-2 py-1.5 text-right text-slate-400">{li.quantity}</td>
                      <td className="px-2 py-1.5 text-right text-slate-200">{formatCurrency(li.amount || li.quantity * li.unitPrice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Adjustment Amount */}
          <div className="bg-slate-950 border border-slate-700 rounded-md p-3.5 mb-4">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-[0.5px] mb-2.5">
              Memo Adjustment
            </div>
            <div className="grid grid-cols-2 gap-3 mb-2">
              <div>
                <label htmlFor="memo-adjusted-base" className={labelStyle}>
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
                  className={inputStyle}
                  placeholder="0.00"
                />
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Net of VAT
                </div>
              </div>
              <div>
                <label htmlFor="memo-adjusted-vat" className={labelStyle}>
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
                  className={inputStyle}
                  placeholder="Leave blank to auto-compute"
                />
                <div className="text-[10px] text-slate-500 mt-0.5">
                  Optional — system computes at {vatRatePercent}% VAT
                </div>
              </div>
            </div>
            <div className="text-[11px] text-slate-500">
              VAT and the total adjustment amount are calculated and validated by
              the system when the memo is issued.
            </div>
          </div>

          <div className="mb-4">
            <label htmlFor="memo-notes" className={labelStyle}>
              Notes
            </label>
            <input
              id="memo-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={submitting}
              className={inputStyle}
              placeholder="Optional internal notes"
            />
          </div>

          <div className="flex gap-2.5 justify-end">
            <Button variant="secondary" type="button" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" disabled={submitting}>
              {submitLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Styling Definitions (Tailwind utility class constants, dark-theme conventions)
const overlayStyle =
  'fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-[100] p-4';

const containerStyle =
  'bg-slate-900 border border-slate-700 rounded-[10px] p-6 w-full max-w-[620px] max-h-[90vh] overflow-y-auto shadow-[0_20px_25px_-5px_rgba(0,0,0,0.5)]';

const headerStyle = 'flex justify-between items-center mb-4';

const titleStyle = 'text-lg font-bold m-0 text-slate-50';

const closeBtnStyle = 'bg-transparent border-none text-slate-400 text-[22px] leading-none cursor-pointer p-0';

const errorStyle = 'bg-red-900 border border-red-400 text-red-100 px-3.5 py-2.5 rounded-md mb-4 text-[13px]';

const labelStyle = 'block text-xs font-semibold text-slate-400 mb-1';

const radioLabelStyle = 'flex items-center gap-1.5 text-[13px] font-semibold text-slate-200 cursor-pointer select-none';

const inputStyle = 'w-full bg-slate-950 border border-slate-700 text-slate-50 px-3 py-2 rounded-md text-[13px] outline-none box-border';

const contextBoxStyle = 'bg-slate-950 border border-slate-700 rounded-md px-3.5 py-2.5 mb-4 grid grid-cols-2 gap-x-4 gap-y-1.5';

const contextRowStyle = 'flex justify-between gap-3';

const contextLabelStyle = 'text-[11px] text-slate-500 uppercase tracking-[0.4px]';

const contextValueStyle = 'text-xs text-slate-200';
