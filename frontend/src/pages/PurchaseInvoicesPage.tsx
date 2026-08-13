import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import Button from '../components/Button';

type PurchaseInvoiceStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';
type VatType = 'VATABLE' | 'ZERO_RATED' | 'EXEMPT';

interface PurchaseLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  vatType: VatType;
  vatAmount: number;
  atcCode?: string;
  ewtRate?: number;
  ewtAmount?: number;
}

interface PurchaseInvoice {
  purchaseInvoiceId: string;
  supplierId: string;
  supplierInvoiceNumber: string;
  supplierName: string;
  supplierTin: string;
  supplierAddress?: string;
  status: PurchaseInvoiceStatus;
  invoiceDate: string;
  dueDate: string;
  lineItems: PurchaseLineItem[];
  subtotal: number;
  totalVatAmount: number;
  taxableSales: number;
  zeroRatedSales: number;
  vatExemptSales: number;
  totalWithholdingTax: number;
  totalAmountDue: number;
  atcCode?: string;
  ewtAtcCode?: string;
  ewtAtcSource?: 'INVOICE_OVERRIDE' | 'SUPPLIER_DEFAULT' | 'NONE';
  ewtApplicable?: boolean;
  ewtRate?: number | null;
  ewtTaxBase?: number;
  supplierNetPayable?: number;
  ewtComputedAt?: string;
  notes?: string;
  version: number;
  createdAt: string;
}

const statusColors: Record<PurchaseInvoiceStatus, string> = {
  DRAFT: '#854d0e',
  POSTED: '#065f46',
  CANCELLED: '#991b1b',
};

const statusTabs: PurchaseInvoiceStatus[] = ['DRAFT', 'POSTED', 'CANCELLED'];

const thStyle =
  'text-left text-slate-500 text-[11px] font-semibold uppercase tracking-[0.5px] border-b border-slate-700 px-3 py-2.5';

const tdStyle =
  'p-3 text-[13px] border-b border-slate-900 align-middle';

const formatCurrency = (n: number): string => '₱' + (isNaN(n) ? 0 : n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDate = (d: string): string => {
  const parsed = new Date(d);
  return isNaN(parsed.getTime()) ? d : parsed.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
};

export default function PurchaseInvoicesPage() {
  const navigate = useNavigate();
  const [invoices, setInvoices] = useState<PurchaseInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<PurchaseInvoiceStatus | 'ALL'>('ALL');

  const fetchInvoices = useCallback(async (status?: string) => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = {};
      if (status && status !== 'ALL') params.status = status;
      const res = await api.listPurchaseInvoices(params);
      setInvoices(res.success && Array.isArray(res.data) ? res.data : []);
    } catch (err: any) {
      setError(err.message || 'Failed to load purchase invoices');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchInvoices(statusFilter); }, [statusFilter, fetchInvoices]);

  const filtered = statusFilter === 'ALL' ? invoices : invoices.filter((inv) => inv.status === statusFilter);

  return (
    <div className="text-slate-100">
      <div className="flex justify-between items-start mb-6">
        <div>
          <h1 className="text-2xl font-bold m-0 mb-1 text-slate-50">Purchase Invoices</h1>
          <p className="text-slate-400 m-0 text-sm">Track supplier invoices and compute withholding tax (EWT)</p>
        </div>
        <Button variant="primary" onClick={() => navigate('/purchase-invoices/new')}>
          + New Purchase Invoice
        </Button>
      </div>

      {error && (
        <div className="bg-red-900 text-red-300 px-4 py-2.5 rounded-md text-[13px] mb-4">{error}</div>
      )}

      <div className="flex gap-2 mb-5">
        {(['ALL', ...statusTabs] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setStatusFilter(tab)}
            className={[
              'border border-slate-700 rounded-md px-4 py-1.5 text-[13px] font-medium cursor-pointer text-white',
              statusFilter === tab ? 'bg-blue-500' : 'bg-slate-900',
            ].join(' ')}
          >
            {tab === 'ALL' ? 'All' : tab}
            {tab !== 'ALL' && <span className="ml-1.5 text-[11px] opacity-70">({invoices.filter((i) => i.status === tab).length})</span>}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-slate-400">Loading purchase invoices...</p>
      ) : filtered.length === 0 ? (
        <div className="text-center p-15 bg-slate-900 rounded-xl border border-slate-700">
          <p className="text-slate-500 text-base m-0 mb-2">No purchase invoices found</p>
          <p className="text-slate-600 text-[13px] m-0">Record a supplier invoice to get started.</p>
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-700 rounded-[10px] overflow-hidden">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-slate-950">
                {['Supplier Invoice #', 'Supplier', 'TIN', 'Invoice Date', 'Due Date', 'Status', 'Amount Due', 'EWT', 'Actions'].map((h, i) => (
                  <th key={h} className={`${thStyle} ${i === 6 || i === 7 ? 'text-right' : i === 8 ? 'text-center' : ''}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((inv) => (
                <tr
                  key={inv.purchaseInvoiceId}
                  onClick={() => navigate(`/purchase-invoices/${inv.purchaseInvoiceId}`)}
                  className="cursor-pointer transition-colors duration-150"
                  onMouseEnter={(e) => (e.currentTarget.style.background = '#263449')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  <td className={`${tdStyle} font-semibold text-slate-200`}>{inv.supplierInvoiceNumber}</td>
                  <td className={tdStyle}>{inv.supplierName}</td>
                  <td className={`${tdStyle} text-slate-400 font-mono text-xs`}>{inv.supplierTin || '\u2014'}</td>
                  <td className={`${tdStyle} text-slate-400`}>{formatDate(inv.invoiceDate)}</td>
                  <td className={`${tdStyle} text-slate-400`}>{formatDate(inv.dueDate)}</td>
                  <td className={tdStyle}>
                    <span className="text-white text-[11px] px-2 py-0.5 rounded font-semibold" style={{ background: statusColors[inv.status] }}>{inv.status}</span>
                  </td>
                  <td className={`${tdStyle} text-right font-bold text-sky-400`}>{formatCurrency(inv.totalAmountDue)}</td>
                  <td className={`${tdStyle} text-right ${(inv.totalWithholdingTax || 0) > 0 ? 'text-amber-400' : 'text-slate-500'}`}>
                    {(inv.totalWithholdingTax || 0) > 0 ? formatCurrency(inv.totalWithholdingTax) : '\u2014'}
                  </td>
                  <td className={`${tdStyle} text-center`} onClick={(e) => e.stopPropagation()}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => navigate(`/purchase-invoices/${inv.purchaseInvoiceId}`)}
                    >
                      View
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}