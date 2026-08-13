import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import SparkMD5 from 'spark-md5';
import { api } from '../services/api';
import Button from '../components/Button';
import FileDropzone from '../components/FileDropzone';
import { useRBAC } from '../hooks/useRBAC';
import ConfirmDialog from '../components/ConfirmDialog';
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
  VATABLE: '#35aeae',
  ZERO_RATED: '#16a34a',
  EXEMPT: '#8b5cf6',
};

const atcSourceLabels: Record<EwtAtcSource, string> = {
  INVOICE_OVERRIDE: 'Invoice override',
  SUPPLIER_DEFAULT: 'Supplier default',
  NONE: 'None',
};

const inputStyle =
  'bg-slate-950 border border-slate-700 rounded px-3 py-2 text-slate-100 text-[13px] w-full box-border';

const labelStyle =
  'block text-[11px] text-slate-400 mb-1 font-medium';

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
  const [showPostConfirm, setShowPostConfirm] = useState(false);

  const handlePostInvoice = async () => {
    if (!invoice || invoice.status !== 'DRAFT') return;
    setShowPostConfirm(true);
  };

  const confirmPostInvoice = async () => {
    if (!invoice) return;
    setShowPostConfirm(false);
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
    return <p className="text-slate-400">Loading purchase invoice...</p>;
  }

  if (error || !invoice) {
    return (
      <div>
        <Button variant="secondary" onClick={() => navigate('/purchase-invoices')} className="mb-4">&larr; Back to Purchase Invoices</Button>
        <div className="bg-red-900 text-red-300 px-4 py-2.5 rounded-md text-[13px] mb-4">{error || 'Purchase invoice not found'}</div>
      </div>
    );
  }

  const computed = invoice.ewtApplicable === true && invoice.ewtAtcCode;
  const ewtComputed = invoice.ewtAtcSource !== undefined;

  return (
    <div className="text-slate-100 max-w-[860px] mx-auto">
      <div className="flex justify-between items-center mb-4">
        <Button variant="secondary" onClick={() => navigate('/purchase-invoices')}>&larr; Back to Purchase Invoices</Button>
        
        {invoice.status === 'DRAFT' && canPostPurchaseInvoice && (
          <Button
            variant="success"
            onClick={handlePostInvoice}
            disabled={posting}
          >
            {posting ? 'Posting Invoice...' : 'Post Purchase Invoice'}
          </Button>
        )}
      </div>

      <div className="flex justify-between items-start mb-5">
        <div>
          <h1 className="text-2xl font-bold m-0 mb-1 text-slate-50">{invoice.supplierInvoiceNumber}</h1>
          <p className="text-slate-400 m-0 text-sm">{invoice.supplierName} · TIN: {invoice.supplierTin || '\u2014'}</p>
        </div>
        <span className="text-white text-xs px-2.5 py-[3px] rounded font-semibold" style={{ background: statusColors[invoice.status] }}>{invoice.status}</span>
      </div>

      {actionSuccess && (
        <div className="bg-green-900 text-green-300 px-4 py-2.5 rounded-md text-[13px] mb-4">{actionSuccess}</div>
      )}
      {actionError && (
        <div className="bg-red-900 text-red-300 px-4 py-2.5 rounded-md text-[13px] mb-4">{actionError}</div>
      )}

      <div className="grid grid-cols-2 gap-3 mb-5">
        <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-4">
          <h4 className="m-0 mb-2 text-[11px] text-slate-500 uppercase tracking-[0.5px]">Supplier</h4>
          <p className="m-0 text-[13px] text-slate-200">{invoice.supplierName}</p>
          {invoice.supplierAddress && <p className="my-0.5 text-xs text-slate-400">{invoice.supplierAddress}</p>}
          <p className="m-0 text-xs text-slate-400 font-mono">TIN: {invoice.supplierTin || '\u2014'}</p>
        </div>
        <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-4">
          <h4 className="m-0 mb-2 text-[11px] text-slate-500 uppercase tracking-[0.5px]">Details</h4>
          <p className="m-0 text-xs text-slate-400">Invoice date: <span className="text-slate-200">{formatDate(invoice.invoiceDate)}</span></p>
          <p className="my-0.5 text-xs text-slate-400">Due date: <span className="text-slate-200">{formatDate(invoice.dueDate)}</span></p>
          <p className="my-0.5 text-xs text-slate-400">Version: {invoice.version}</p>
          {invoice.notes && <p className="my-0.5 text-xs text-slate-400">Notes: {invoice.notes}</p>}
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-4 mb-5">
        <h4 className="m-0 mb-3 text-[11px] text-slate-500 uppercase tracking-[0.5px]">Line Items</h4>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="text-slate-500 border-b border-slate-700">
              <th className="text-left px-2 py-1.5">VAT Type</th>
              <th className="text-left px-2 py-1.5">Description</th>
              <th className="text-right px-2 py-1.5">Qty</th>
              <th className="text-right px-2 py-1.5">Price</th>
              <th className="text-right px-2 py-1.5">VAT</th>
              <th className="text-right px-2 py-1.5">Amount</th>
            </tr>
          </thead>
          <tbody>
            {invoice.lineItems.map((li, idx) => (
              <tr key={idx} className="border-b border-slate-900">
                <td className="px-2 py-1.5">
                  <span className="text-white text-[10px] px-1.5 py-px rounded-[3px] font-semibold" style={{ background: vatTypeBadgeColors[li.vatType] }}>{vatTypeLabels[li.vatType]}</span>
                </td>
                <td className="px-2 py-1.5 text-slate-200">{li.description}</td>
                <td className="px-2 py-1.5 text-right text-slate-400">{li.quantity}</td>
                <td className="px-2 py-1.5 text-right text-slate-400">{formatCurrency(li.unitPrice)}</td>
                <td className="px-2 py-1.5 text-right text-slate-400">{li.vatAmount > 0 ? formatCurrency(li.vatAmount) : '\u2014'}</td>
                <td className="px-2 py-1.5 text-right text-slate-200">{formatCurrency(li.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-4 mb-5">
        <h4 className="m-0 mb-3 text-[11px] text-slate-500 uppercase tracking-[0.5px]">Amounts</h4>
        <div className="flex justify-between text-[13px] text-slate-400 mb-1"><span>Subtotal</span><span className="text-slate-200">{formatCurrency(invoice.subtotal)}</span></div>
        <div className="flex justify-between text-[13px] text-slate-400 mb-1"><span>Total VAT</span><span className="text-slate-200">{formatCurrency(invoice.totalVatAmount)}</span></div>
        <div className="flex justify-between text-[13px] text-slate-400 mb-1">
          <span>Total Withholding (EWT)</span>
          <span className={(invoice.totalWithholdingTax || 0) > 0 ? 'text-amber-400' : 'text-slate-200'}>{(invoice.totalWithholdingTax || 0) > 0 ? formatCurrency(invoice.totalWithholdingTax) : formatCurrency(0)}</span>
        </div>
        <div className="flex justify-between text-[15px] font-bold text-sky-400">
          <span>Amount Due</span>
          <span>{formatCurrency(invoice.totalAmountDue)}</span>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-4 mb-5">
        <div className="flex justify-between items-center mb-3">
          <h4 className="m-0 text-[11px] text-slate-500 uppercase tracking-[0.5px]">EWT (Withholding Tax)</h4>
          {invoice.status === 'DRAFT' && canComputeEwt && (
            <Button
              variant="success"
              size="sm"
              onClick={handleComputeEwt}
              disabled={computingEwt}
            >
              {computingEwt ? 'Computing...' : 'Compute EWT'}
            </Button>
          )}
        </div>

        {invoice.status === 'DRAFT' && (
          <div className="bg-slate-950 rounded-md p-3 mb-3 border border-slate-700">
            <label className={labelStyle}>Invoice-level ATC override (optional)</label>
            <div className="flex gap-2 items-center">
              <input
                value={atcOverride}
                onChange={(e) => setAtcOverride(e.target.value)}
                className={`${inputStyle} uppercase max-w-[220px]`}
                placeholder="e.g. WC160"
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={handleSaveAtc}
                disabled={savingAtc}
              >
                {savingAtc ? 'Saving...' : 'Save ATC'}
              </Button>
            </div>
            <p className="text-[11px] text-slate-500 m-0 mt-1.5">
              Overrides the supplier&apos;s default ATC for this invoice only. Leave blank to use the supplier&apos;s default.
            </p>
          </div>
        )}

        {ewtComputed ? (
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="flex justify-between text-[13px] text-slate-400 mb-1">
                <span>Status</span>
                <span>
                  {computed ? (
                    <span className="bg-emerald-900 text-white text-[11px] px-2 py-0.5 rounded font-semibold">EWT APPLICABLE</span>
                  ) : (
                    <span className="bg-slate-600 text-white text-[11px] px-2 py-0.5 rounded font-semibold">NOT APPLICABLE</span>
                  )}
                </span>
              </div>
              {computed && invoice.ewtAtcCode && (
                <>
                  <div className="flex justify-between text-[13px] text-slate-400 mb-1">
                    <span>ATC Code</span>
                    <span className="text-slate-200 font-mono font-semibold">{invoice.ewtAtcCode}</span>
                  </div>
                  <div className="flex justify-between text-[13px] text-slate-400 mb-1">
                    <span>ATC Source</span>
                    <span className="text-slate-200">{invoice.ewtAtcSource ? atcSourceLabels[invoice.ewtAtcSource] : '\u2014'}</span>
                  </div>
                  <div className="flex justify-between text-[13px] text-slate-400 mb-1">
                    <span>Rate</span>
                    <span className="text-slate-200">{invoice.ewtRate !== undefined && invoice.ewtRate !== null ? (invoice.ewtRate * 100).toFixed(2) + '%' : '\u2014'}</span>
                  </div>
                  <div className="flex justify-between text-[13px] text-slate-400 mb-1">
                    <span>Tax Base</span>
                    <span className="text-slate-200">{invoice.ewtTaxBase !== undefined ? formatCurrency(invoice.ewtTaxBase) : '\u2014'}</span>
                  </div>
                </>
              )}
            </div>
            <div>
              <div className="flex justify-between text-[13px] text-slate-400 mb-1">
                <span>Withholding Amount</span>
                <span className={computed ? 'text-amber-400 font-bold' : 'text-slate-200 font-normal'}>{formatCurrency(invoice.totalWithholdingTax || 0)}</span>
              </div>
              <div className="flex justify-between text-[15px] font-bold text-sky-400">
                <span>Supplier Net Payable</span>
                <span>{invoice.supplierNetPayable !== undefined ? formatCurrency(invoice.supplierNetPayable) : formatCurrency(invoice.totalAmountDue)}</span>
              </div>
              {invoice.ewtComputedAt && (
                <p className="text-[11px] text-slate-500 m-0 mt-2">Computed on {formatDate(invoice.ewtComputedAt)}</p>
              )}
            </div>
          </div>
        ) : (
          <p className="text-slate-500 text-[13px] m-0">
            EWT has not been computed yet. {invoice.status === 'DRAFT' ? 'Set an ATC override above or use the supplier default, then click Compute EWT.' : ''}
          </p>
        )}
      </div>

      <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-4 mb-5">
        <h4 className="m-0 mb-3 text-[11px] text-slate-500 uppercase tracking-[0.5px]">Supporting Documents</h4>

        {invoice.status === 'DRAFT' && (
          <div className="mb-4">
            <FileDropzone onUpload={handleUploadAttachment} />
          </div>
        )}

        {attachmentError && (
          <div className="bg-red-900 text-red-300 px-4 py-2.5 rounded-md text-[13px] mb-3">{attachmentError}</div>
        )}

        {attachmentsLoading ? (
          <p className="text-slate-400 text-[13px] m-0">Loading supporting documents...</p>
        ) : attachments.length === 0 ? (
          <p className="text-slate-500 text-[13px] m-0">
            {invoice.status === 'DRAFT'
              ? 'No supporting documents attached yet. Drag files above or click Browse to add scanned receipts, vendor bills, or BIR Form 2307 documents.'
              : 'No supporting documents attached.'}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {attachments.map((att) => (
              <div key={att.attachmentId} className="flex items-center justify-between bg-slate-950 border border-slate-700 rounded-lg px-3 py-2.5 gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm">{isImageType(att.contentType) ? '🖼' : '📄'}</span>
                    <span className="text-[13px] text-slate-100 overflow-hidden text-ellipsis whitespace-nowrap">
                      {att.fileName}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 m-0 mt-0.5">
                    {attachTypeLabel(att.contentType)} · {formatAttachBytes(att.fileSizeBytes)} · {formatDate(att.createdAt)} · by {att.uploadedByEmail}
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    type="button"
                    onClick={() => setPreviewing(att)}
                  >
                    Preview
                  </Button>
                  <a
                    href={att.url}
                    download={att.fileName}
                    className="bg-slate-900 border border-slate-600 rounded text-slate-400 px-3 py-1.5 text-xs no-underline cursor-pointer"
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
        <div onClick={() => setPreviewing(null)} className="fixed inset-0 bg-slate-950/85 flex items-center justify-center z-[1000] p-6">
          <div onClick={(e) => e.stopPropagation()} className="bg-slate-950 border border-slate-700 rounded-[10px] p-4 max-w-[900px] w-full max-h-[90vh] flex flex-col">
            <div className="flex justify-between items-center mb-3">
              <span className="text-[13px] text-slate-100 overflow-hidden text-ellipsis whitespace-nowrap">{previewing.fileName}</span>
              <button onClick={() => setPreviewing(null)} className="bg-transparent border-none text-slate-400 text-lg cursor-pointer leading-none">×</button>
            </div>
            {isImageType(previewing.contentType) ? (
              <img src={previewing.url} alt={previewing.fileName} className="max-w-full max-h-[75vh] object-contain rounded-md" />
            ) : (
              <iframe title={previewing.fileName} src={previewing.url} className="w-full h-[75vh] border-none rounded-md bg-white" />
            )}
          </div>
        </div>
      )}

      {showPostConfirm && invoice && (
        <ConfirmDialog
          open
          title="Post Purchase Invoice"
          message={`Are you sure you want to post purchase invoice ${invoice.supplierInvoiceNumber}? Posted invoices are finalized and eligible for BIR Form 2307 generation.`}
          confirmLabel="Post Invoice"
          busy={posting}
          onConfirm={() => confirmPostInvoice()}
          onClose={() => {
            if (!posting) setShowPostConfirm(false);
          }}
        />
      )}
    </div>
  );
}