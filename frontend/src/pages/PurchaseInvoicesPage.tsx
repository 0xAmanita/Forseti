import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';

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

const thStyle: React.CSSProperties = {
  textAlign: 'left', padding: '10px 12px', fontSize: 11, fontWeight: 600, color: '#64748b',
  textTransform: 'uppercase', letterSpacing: '0.5px', borderBottom: '1px solid #334155',
};

const tdStyle: React.CSSProperties = {
  padding: '12px', fontSize: 13, borderBottom: '1px solid #1e293b', verticalAlign: 'middle',
};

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
    <div style={{ color: '#f1f5f9' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>Purchase Invoices</h1>
          <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>Track supplier invoices and compute withholding tax (EWT)</p>
        </div>
        <button
          onClick={() => navigate('/purchase-invoices/new')}
          style={{ background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 6, padding: '10px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
        >
          + New Purchase Invoice
        </button>
      </div>

      {error && (
        <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginBottom: 16 }}>{error}</div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {(['ALL', ...statusTabs] as const).map((tab) => (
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
        <p style={{ color: '#94a3b8' }}>Loading purchase invoices...</p>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 60, background: '#1e293b', borderRadius: 12, border: '1px solid #334155' }}>
          <p style={{ color: '#64748b', fontSize: 16, margin: '0 0 8px 0' }}>No purchase invoices found</p>
          <p style={{ color: '#475569', fontSize: 13, margin: 0 }}>Record a supplier invoice to get started.</p>
        </div>
      ) : (
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#0f172a' }}>
                {['Supplier Invoice #', 'Supplier', 'TIN', 'Invoice Date', 'Due Date', 'Status', 'Amount Due', 'EWT', 'Actions'].map((h, i) => (
                  <th key={h} style={i === 6 ? { ...thStyle, textAlign: 'right' } : i === 7 ? { ...thStyle, textAlign: 'right' } : i === 8 ? { ...thStyle, textAlign: 'center' } : thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((inv) => (
                <tr
                  key={inv.purchaseInvoiceId}
                  onClick={() => navigate(`/purchase-invoices/${inv.purchaseInvoiceId}`)}
                  style={{ cursor: 'pointer', transition: 'background 0.15s' }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = '#263449')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  <td style={{ ...tdStyle, fontWeight: 600, color: '#e2e8f0' }}>{inv.supplierInvoiceNumber}</td>
                  <td style={tdStyle}>{inv.supplierName}</td>
                  <td style={{ ...tdStyle, color: '#94a3b8', fontFamily: 'monospace', fontSize: 12 }}>{inv.supplierTin || '\u2014'}</td>
                  <td style={{ ...tdStyle, color: '#94a3b8' }}>{formatDate(inv.invoiceDate)}</td>
                  <td style={{ ...tdStyle, color: '#94a3b8' }}>{formatDate(inv.dueDate)}</td>
                  <td style={tdStyle}>
                    <span style={{ background: statusColors[inv.status], color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>{inv.status}</span>
                  </td>
                  <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 700, color: '#38bdf8' }}>{formatCurrency(inv.totalAmountDue)}</td>
                  <td style={{ ...tdStyle, textAlign: 'right', color: (inv.totalWithholdingTax || 0) > 0 ? '#fbbf24' : '#64748b' }}>
                    {(inv.totalWithholdingTax || 0) > 0 ? formatCurrency(inv.totalWithholdingTax) : '\u2014'}
                  </td>
                  <td style={{ ...tdStyle, textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => navigate(`/purchase-invoices/${inv.purchaseInvoiceId}`)}
                      style={{ background: '#1e293b', border: '1px solid #475569', borderRadius: 4, color: '#94a3b8', padding: '4px 10px', fontSize: 11, cursor: 'pointer' }}
                    >
                      View
                    </button>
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