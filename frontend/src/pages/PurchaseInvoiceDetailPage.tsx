import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import SparkMD5 from 'spark-md5';
import { api } from '../services/api';
import FileDropzone from '../components/FileDropzone';
import { useRBAC } from '../hooks/useRBAC';
import type { PurchaseInvoiceAttachmentListItem } from '../types';

type VatType = 'VATABLE' | 'ZERO_RATED' | 'EXEMPT';
type EwtAtcSource = 'INVOICE_OVERRIDE' | 'SUPPLIER_DEFAULT' | 'NONE';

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
  status: 'DRAFT' | 'POSTED' | 'CANCELLED';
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
  ewtAtcSource?: EwtAtcSource;
  ewtApplicable?: boolean;
  ewtRate?: number | null;
  ewtTaxBase?: number;
  supplierNetPayable?: number;
  ewtComputedAt?: string;
  notes?: string;
  version: number;
  createdAt: string;
  updatedAt?: string;
  postedAt?: string;
}

const statusColors: Record<PurchaseInvoice['status'], string> = {
  DRAFT: '#854d0e',
  POSTED: '#065f46',
  CANCELLED: '#991b1b',
};

const vatTypeLabels: Record<VatType, string> = {
  VATABLE: 'VATable',
  ZERO_RATED: 'Zero-rated',
  EXEMPT: 'Exempt',
};

const vatTypeBadgeColors: Record<VatType, string> = {
  VATABLE: '#3b82f6',
  ZERO_RATED: '#16a34a',
  EXEMPT: '#8b5cf6',
};

const atcSourceLabels: Record<EwtAtcSource, string> = {
  INVOICE_OVERRIDE: 'Invoice override',
  SUPPLIER_DEFAULT: 'Supplier default',
  NONE: 'None',
};

const inputStyle: React.CSSProperties = {
  background: '#0f172a', border: '1px solid #334155', borderRadius: 4, padding: '8px 12px', color: '#f1f5f9', fontSize: 13, width: '100%', boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4, fontWeight: 500,
};

const formatCurrency = (n: number): string => '₱' + (isNaN(n) ? 0 : n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDate = (d: string): string => {
  const parsed = new Date(d);
  return isNaN(parsed.getTime()) ? d : parsed.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
};

const formatAttachBytes = (n: number): string => {
  if (isNaN(n) || n < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(3, Math.floor(Math.log(Math.max(1, n)) / Math.log(1024)));
  const val = n / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : val >= 100 ? 0 : 1)} ${units[i]}`;
};

const attachTypeLabel = (t: string): string => {
  if (t === 'application/pdf') return 'PDF';
  if (t === 'image/jpeg') return 'JPG';
  if (t === 'image/png') return 'PNG';
  return 'FILE';
};

const isImageType = (t: string): boolean => t === 'image/jpeg' || t === 'image/png';

function hexToBase64(hex: string): string {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

// The ph-tax-attachments bucket has Object Lock enabled, so S3 requires a
// signed Content-MD5 header on the upload. The MD5 must be known before the
// presigned URL is requested, so it is computed here and sent to the backend.
function computeFileMD5Base64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const spark = new SparkMD5.ArrayBuffer();
    const reader = new FileReader();
    reader.onload = () => {
      spark.append(reader.result as ArrayBuffer);
      resolve(hexToBase64(spark.end()));
    };
    reader.onerror = () => reject(new Error('Could not read the file to compute its checksum.'));
    reader.readAsArrayBuffer(file);
  });
}

// Upload binary payload directly to S3 via the pre-signed PUT URL. XHR is used
// so real upload progress can be surfaced (progress is never fabricated).
function uploadToS3(url: string, file: File, contentMD5: string, onProgress: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', file.type);
    xhr.setRequestHeader('Content-MD5', contentMD5);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error('s3-status'));
    };
    xhr.onerror = () => reject(new Error('s3-network'));
    xhr.send(file);
  });
}

export default function PurchaseInvoiceDetailPage() {
  const { canPostPurchaseInvoice, canComputeEwt } = useRBAC();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [invoice, setInvoice] = useState<PurchaseInvoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [atcOverride, setAtcOverride] = useState('');
  const [savingAtc, setSavingAtc] = useState(false);
  const [computingEwt, setComputingEwt] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [attachments, setAttachments] = useState<PurchaseInvoiceAttachmentListItem[]>([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<PurchaseInvoiceAttachmentListItem | null>(null);

  const fetchInvoice = useCallback(async (invoiceId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPurchaseInvoice(invoiceId);
      if (res.success && res.data) {
        setInvoice(res.data);
        setAtcOverride(res.data.atcCode || '');
      } else {
        setError(res.error || 'Purchase invoice not found');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load purchase invoice');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (id) fetchInvoice(id); }, [id, fetchInvoice]);

  const reload = useCallback(async () => {
    if (id) fetchInvoice(id);
  }, [id, fetchInvoice]);

  const loadAttachments = useCallback(async () => {
    if (!id) return;
    setAttachmentsLoading(true);
    setAttachmentError(null);
    try {
      const res = await api.listPurchaseInvoiceAttachments(id);
      if (res.success && res.data?.attachments) {
        setAttachments(
          res.data.attachments.filter(
            (a: PurchaseInvoiceAttachmentListItem) => a.status === 'CONFIRMED'
          )
        );
      } else {
        setAttachmentError(res.error || 'Failed to load supporting documents');
      }
    } catch {
      setAttachmentError('Failed to load supporting documents');
    } finally {
      setAttachmentsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id) void loadAttachments();
  }, [id, loadAttachments]);

  const handleUploadAttachment = useCallback(
    async (file: File, reportProgress: (p: number) => void) => {
      if (!invoice) throw new Error('Purchase invoice not available');

      const contentMD5 = await computeFileMD5Base64(file);

      const initiated = await api.initiatePurchaseInvoiceAttachment(
        invoice.purchaseInvoiceId,
        {
          fileName: file.name,
          contentType: file.type,
          fileSizeBytes: file.size,
          contentMD5,
        }
      );
      if (!initiated.success || !initiated.data?.uploadUrl || !initiated.data?.attachmentId) {
        throw new Error('Could not prepare the file upload. Please try again.');
      }

      try {
        await uploadToS3(initiated.data.uploadUrl, file, contentMD5, reportProgress);
      } catch {
        throw new Error('Upload failed. Please try again.');
      }

      const confirmed = await api.confirmAttachment(initiated.data.attachmentId);
      if (!confirmed.success) {
        throw new Error(
          'The file was uploaded but could not be linked to this purchase invoice. Please try again or contact support.'
        );
      }

      await loadAttachments();
    },
    [invoice, loadAttachments]
  );

  const handleSaveAtc = async () => {
    if (!invoice || invoice.status !== 'DRAFT') return;
    setActionError(null);
    setActionSuccess(null);
    setSavingAtc(true);
    try {
      const cleanAtc = atcOverride.trim().toUpperCase();
      const res = await api.updatePurchaseInvoice(invoice.purchaseInvoiceId, { atcCode: cleanAtc });
      if (res.success && res.data) {
        setActionSuccess('ATC override updated. Recompute EWT to apply.');
        await reload();
      } else {
        setActionError(res.error || 'Failed to update ATC');
      }
    } catch (err: any) {
      setActionError(err.message || 'Failed to update ATC');
    } finally {
      setSavingAtc(false);
    }
  };

  const handleComputeEwt = async () => {
    if (!invoice) return;
    setActionError(null);
    setActionSuccess(null);
    setComputingEwt(true);
    try {
      const res = await api.computePurchaseInvoiceEwt(invoice.purchaseInvoiceId);
      if (res.success && res.data) {
        setActionSuccess('EWT computed successfully.');
        await reload();
      } else {
        setActionError(res.error || 'Failed to compute EWT');
      }
    } catch (err: any) {
      setActionError(err.message || 'Failed to compute EWT');
    } finally {
      setComputingEwt(false);
    }
  };

  const [posting, setPosting] = useState(false);

  const handlePostInvoice = async () => {
    if (!invoice || invoice.status !== 'DRAFT') return;
    if (!window.confirm(`Are you sure you want to post purchase invoice ${invoice.supplierInvoiceNumber}? Posted invoices are finalized and eligible for BIR Form 2307 generation.`)) {
      return;
    }
    setActionError(null);
    setActionSuccess(null);
    setPosting(true);

    try {
      // Ensure EWT is computed prior to posting if not computed yet
      if (invoice.ewtAtcSource === undefined) {
        await api.computePurchaseInvoiceEwt(invoice.purchaseInvoiceId);
      }

      const res = await api.updatePurchaseInvoice(invoice.purchaseInvoiceId, { status: 'POSTED' });
      if (res.success && res.data) {
        setActionSuccess('Purchase invoice posted successfully. It is now POSTED and eligible for BIR Form 2307 certificate generation.');
        await reload();
      } else {
        setActionError(res.error || 'Failed to post purchase invoice');
      }
    } catch (err: any) {
      setActionError(err.message || 'Failed to post purchase invoice');
    } finally {
      setPosting(false);
    }
  };

  if (loading) {
    return <p style={{ color: '#94a3b8' }}>Loading purchase invoice...</p>;
  }

  if (error || !invoice) {
    return (
      <div>
        <button onClick={() => navigate('/purchase-invoices')} style={{ background: '#334155', border: 'none', color: '#94a3b8', padding: '8px 14px', borderRadius: 6, fontSize: 13, cursor: 'pointer', marginBottom: 16 }}>&larr; Back to Purchase Invoices</button>
        <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginBottom: 16 }}>{error || 'Purchase invoice not found'}</div>
      </div>
    );
  }

  const computed = invoice.ewtApplicable === true && invoice.ewtAtcCode;
  const ewtComputed = invoice.ewtAtcSource !== undefined;

  return (
    <div style={{ color: '#f1f5f9', maxWidth: 860, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <button onClick={() => navigate('/purchase-invoices')} style={{ background: '#334155', border: 'none', color: '#94a3b8', padding: '8px 14px', borderRadius: 6, fontSize: 13, cursor: 'pointer' }}>&larr; Back to Purchase Invoices</button>
        
        {invoice.status === 'DRAFT' && canPostPurchaseInvoice && (
          <button
            onClick={handlePostInvoice}
            disabled={posting}
            style={{
              background: '#16a34a',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              padding: '9px 18px',
              fontSize: 13,
              fontWeight: 700,
              cursor: posting ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            {posting ? 'Posting Invoice...' : 'Post Purchase Invoice'}
          </button>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>{invoice.supplierInvoiceNumber}</h1>
          <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>{invoice.supplierName} · TIN: {invoice.supplierTin || '\u2014'}</p>
        </div>
        <span style={{ background: statusColors[invoice.status], color: '#fff', fontSize: 12, padding: '3px 10px', borderRadius: 4, fontWeight: 600 }}>{invoice.status}</span>
      </div>

      {actionSuccess && (
        <div style={{ background: '#14532d', color: '#86efac', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginBottom: 16 }}>{actionSuccess}</div>
      )}
      {actionError && (
        <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginBottom: 16 }}>{actionError}</div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20 }}>
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 16 }}>
          <h4 style={{ margin: '0 0 8px 0', fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Supplier</h4>
          <p style={{ margin: 0, fontSize: 13, color: '#e2e8f0' }}>{invoice.supplierName}</p>
          {invoice.supplierAddress && <p style={{ margin: '2px 0', fontSize: 12, color: '#94a3b8' }}>{invoice.supplierAddress}</p>}
          <p style={{ margin: 0, fontSize: 12, color: '#94a3b8', fontFamily: 'monospace' }}>TIN: {invoice.supplierTin || '\u2014'}</p>
        </div>
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 16 }}>
          <h4 style={{ margin: '0 0 8px 0', fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Details</h4>
          <p style={{ margin: 0, fontSize: 12, color: '#94a3b8' }}>Invoice date: <span style={{ color: '#e2e8f0' }}>{formatDate(invoice.invoiceDate)}</span></p>
          <p style={{ margin: '2px 0', fontSize: 12, color: '#94a3b8' }}>Due date: <span style={{ color: '#e2e8f0' }}>{formatDate(invoice.dueDate)}</span></p>
          <p style={{ margin: '2px 0', fontSize: 12, color: '#94a3b8' }}>Version: {invoice.version}</p>
          {invoice.notes && <p style={{ margin: '2px 0', fontSize: 12, color: '#94a3b8' }}>Notes: {invoice.notes}</p>}
        </div>
      </div>

      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 16, marginBottom: 20 }}>
        <h4 style={{ margin: '0 0 12px 0', fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Line Items</h4>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ color: '#64748b', borderBottom: '1px solid #334155' }}>
              <th style={{ textAlign: 'left', padding: '6px 8px' }}>VAT Type</th>
              <th style={{ textAlign: 'left', padding: '6px 8px' }}>Description</th>
              <th style={{ textAlign: 'right', padding: '6px 8px' }}>Qty</th>
              <th style={{ textAlign: 'right', padding: '6px 8px' }}>Price</th>
              <th style={{ textAlign: 'right', padding: '6px 8px' }}>VAT</th>
              <th style={{ textAlign: 'right', padding: '6px 8px' }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {invoice.lineItems.map((li, idx) => (
              <tr key={idx} style={{ borderBottom: '1px solid #1e293b' }}>
                <td style={{ padding: '6px 8px' }}>
                  <span style={{ background: vatTypeBadgeColors[li.vatType], color: '#fff', fontSize: 10, padding: '1px 6px', borderRadius: 3, fontWeight: 600 }}>{vatTypeLabels[li.vatType]}</span>
                </td>
                <td style={{ padding: '6px 8px', color: '#e2e8f0' }}>{li.description}</td>
                <td style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>{li.quantity}</td>
                <td style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>{formatCurrency(li.unitPrice)}</td>
                <td style={{ padding: '6px 8px', textAlign: 'right', color: '#94a3b8' }}>{li.vatAmount > 0 ? formatCurrency(li.vatAmount) : '\u2014'}</td>
                <td style={{ padding: '6px 8px', textAlign: 'right', color: '#e2e8f0' }}>{formatCurrency(li.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 16, marginBottom: 20 }}>
        <h4 style={{ margin: '0 0 12px 0', fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Amounts</h4>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}><span>Subtotal</span><span style={{ color: '#e2e8f0' }}>{formatCurrency(invoice.subtotal)}</span></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}><span>Total VAT</span><span style={{ color: '#e2e8f0' }}>{formatCurrency(invoice.totalVatAmount)}</span></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}>
          <span>Total Withholding (EWT)</span>
          <span style={{ color: (invoice.totalWithholdingTax || 0) > 0 ? '#fbbf24' : '#e2e8f0' }}>{(invoice.totalWithholdingTax || 0) > 0 ? formatCurrency(invoice.totalWithholdingTax) : formatCurrency(0)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700, color: '#38bdf8' }}>
          <span>Amount Due</span>
          <span>{formatCurrency(invoice.totalAmountDue)}</span>
        </div>
      </div>

      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 16, marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h4 style={{ margin: 0, fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>EWT (Withholding Tax)</h4>
          {invoice.status === 'DRAFT' && canComputeEwt && (
            <button
              onClick={handleComputeEwt}
              disabled={computingEwt}
              style={{ background: '#8b5cf6', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 14px', fontSize: 12, fontWeight: 600, cursor: computingEwt ? 'not-allowed' : 'pointer' }}
            >
              {computingEwt ? 'Computing...' : 'Compute EWT'}
            </button>
          )}
        </div>

        {invoice.status === 'DRAFT' && (
          <div style={{ background: '#0f172a', borderRadius: 6, padding: 12, marginBottom: 12, border: '1px solid #334155' }}>
            <label style={labelStyle}>Invoice-level ATC override (optional)</label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                value={atcOverride}
                onChange={(e) => setAtcOverride(e.target.value)}
                style={{ ...inputStyle, textTransform: 'uppercase', maxWidth: 220 }}
                placeholder="e.g. WC160"
              />
              <button
                onClick={handleSaveAtc}
                disabled={savingAtc}
                style={{ background: '#1e293b', border: '1px solid #475569', borderRadius: 4, color: '#94a3b8', padding: '8px 14px', fontSize: 12, cursor: savingAtc ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}
              >
                {savingAtc ? 'Saving...' : 'Save ATC'}
              </button>
            </div>
            <p style={{ fontSize: 11, color: '#64748b', margin: '6px 0 0 0' }}>
              Overrides the supplier&apos;s default ATC for this invoice only. Leave blank to use the supplier&apos;s default.
            </p>
          </div>
        )}

        {ewtComputed ? (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}>
                <span>Status</span>
                <span>
                  {computed ? (
                    <span style={{ background: '#065f46', color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>EWT APPLICABLE</span>
                  ) : (
                    <span style={{ background: '#475569', color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>NOT APPLICABLE</span>
                  )}
                </span>
              </div>
              {computed && invoice.ewtAtcCode && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}>
                    <span>ATC Code</span>
                    <span style={{ color: '#e2e8f0', fontFamily: 'monospace', fontWeight: 600 }}>{invoice.ewtAtcCode}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}>
                    <span>ATC Source</span>
                    <span style={{ color: '#e2e8f0' }}>{invoice.ewtAtcSource ? atcSourceLabels[invoice.ewtAtcSource] : '\u2014'}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}>
                    <span>Rate</span>
                    <span style={{ color: '#e2e8f0' }}>{invoice.ewtRate !== undefined && invoice.ewtRate !== null ? (invoice.ewtRate * 100).toFixed(2) + '%' : '\u2014'}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}>
                    <span>Tax Base</span>
                    <span style={{ color: '#e2e8f0' }}>{invoice.ewtTaxBase !== undefined ? formatCurrency(invoice.ewtTaxBase) : '\u2014'}</span>
                  </div>
                </>
              )}
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', marginBottom: 4 }}>
                <span>Withholding Amount</span>
                <span style={{ color: computed ? '#fbbf24' : '#e2e8f0', fontWeight: computed ? 700 : 400 }}>{formatCurrency(invoice.totalWithholdingTax || 0)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700, color: '#38bdf8' }}>
                <span>Supplier Net Payable</span>
                <span>{invoice.supplierNetPayable !== undefined ? formatCurrency(invoice.supplierNetPayable) : formatCurrency(invoice.totalAmountDue)}</span>
              </div>
              {invoice.ewtComputedAt && (
                <p style={{ fontSize: 11, color: '#64748b', margin: '8px 0 0 0' }}>Computed on {formatDate(invoice.ewtComputedAt)}</p>
              )}
            </div>
          </div>
        ) : (
          <p style={{ color: '#64748b', fontSize: 13, margin: 0 }}>
            EWT has not been computed yet. {invoice.status === 'DRAFT' ? 'Set an ATC override above or use the supplier default, then click Compute EWT.' : ''}
          </p>
        )}
      </div>

      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 16, marginBottom: 20 }}>
        <h4 style={{ margin: '0 0 12px 0', fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Supporting Documents</h4>

        {invoice.status === 'DRAFT' && (
          <div style={{ marginBottom: 16 }}>
            <FileDropzone onUpload={handleUploadAttachment} />
          </div>
        )}

        {attachmentError && (
          <div style={{ background: '#7f1d1d', color: '#fca5a5', padding: '10px 16px', borderRadius: 6, fontSize: 13, marginBottom: 12 }}>{attachmentError}</div>
        )}

        {attachmentsLoading ? (
          <p style={{ color: '#94a3b8', fontSize: 13, margin: 0 }}>Loading supporting documents...</p>
        ) : attachments.length === 0 ? (
          <p style={{ color: '#64748b', fontSize: 13, margin: 0 }}>
            {invoice.status === 'DRAFT'
              ? 'No supporting documents attached yet. Drag files above or click Browse to add scanned receipts, vendor bills, or BIR Form 2307 documents.'
              : 'No supporting documents attached.'}
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {attachments.map((att) => (
              <div key={att.attachmentId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#0f172a', border: '1px solid #334155', borderRadius: 8, padding: '10px 12px', gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 14 }}>{isImageType(att.contentType) ? '🖼' : '📄'}</span>
                    <span style={{ fontSize: 13, color: '#f1f5f9', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {att.fileName}
                    </span>
                  </div>
                  <p style={{ margin: '2px 0 0 0', fontSize: 11, color: '#64748b' }}>
                    {attachTypeLabel(att.contentType)} · {formatAttachBytes(att.fileSizeBytes)} · {formatDate(att.createdAt)} · by {att.uploadedByEmail}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => setPreviewing(att)}
                    style={{ background: '#1e293b', border: '1px solid #475569', borderRadius: 4, color: '#94a3b8', padding: '6px 12px', fontSize: 12, cursor: 'pointer' }}
                  >
                    Preview
                  </button>
                  <a
                    href={att.url}
                    download={att.fileName}
                    style={{ background: '#1e293b', border: '1px solid #475569', borderRadius: 4, color: '#94a3b8', padding: '6px 12px', fontSize: 12, textDecoration: 'none', cursor: 'pointer' }}
                  >
                    Download
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {previewing && (
        <div onClick={() => setPreviewing(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 24 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 10, padding: 16, maxWidth: 900, width: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ fontSize: 13, color: '#f1f5f9', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{previewing.fileName}</span>
              <button onClick={() => setPreviewing(null)} style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: 18, cursor: 'pointer', lineHeight: 1 }}>×</button>
            </div>
            {isImageType(previewing.contentType) ? (
              <img src={previewing.url} alt={previewing.fileName} style={{ maxWidth: '100%', maxHeight: '75vh', objectFit: 'contain', borderRadius: 6 }} />
            ) : (
              <iframe title={previewing.fileName} src={previewing.url} style={{ width: '100%', height: '75vh', border: 'none', borderRadius: 6, background: '#fff' }} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}