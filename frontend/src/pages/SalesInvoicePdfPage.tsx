import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import Button from '../components/Button';
import type { ApiResponse, InvoicePdfResponse } from '../types';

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

export default function SalesInvoicePdfPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (id) loadPdfDocument(id);
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [id]);

  async function loadPdfDocument(invoiceId: string) {
    setIsLoading(true);
    setError('');
    try {
      const res = await api.getInvoicePdf(invoiceId);
      const pdfData = res.data;
      if (!(res.success && pdfData?.downloadUrl)) {
        setError(pdfErrorMessage(res));
        return;
      }
      const response = await fetch(pdfData.downloadUrl);
      if (!response.ok) throw new Error('PDF download failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = url;
      setFileName(pdfData.fileName || '');
      setPdfBlobUrl(url);
    } catch (err: any) {
      setError(
        err?.message === 'PDF download failed'
          ? 'Unable to open the invoice PDF. Please try again.'
          : 'Unable to generate the invoice PDF. Please try again.'
      );
    } finally {
      setIsLoading(false);
    }
  }

  function handleDownload() {
    if (!pdfBlobUrl) return;
    setDownloading(true);
    try {
      const a = document.createElement('a');
      a.href = pdfBlobUrl;
      a.download = fileName || `Sales_Invoice_${id || 'invoice'}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setDownloading(false);
    }
  }

  function handlePrint() {
    if (pdfBlobUrl) {
      const printWindow = window.open(pdfBlobUrl, '_blank');
      if (printWindow) {
        printWindow.focus();
        window.setTimeout(() => printWindow.print(), 500);
        return;
      }
    }
    window.print();
  }

  if (isLoading) {
    return (
      <div className="p-10 text-center text-white">
        Generating invoice PDF...
      </div>
    );
  }

  if (error || !pdfBlobUrl) {
    return (
      <div className="mx-auto max-w-[960px] p-6 text-white">
        <Button variant="secondary" onClick={() => navigate('/invoices')} className="mb-4">
          Back to Sales Invoices
        </Button>
        <div className="rounded-md border border-[#991b1b] bg-[#450a0a] p-4 text-red-300">
          {error || 'Invoice PDF is not available'}
        </div>
      </div>
    );
  }

  return (
    <div className="text-slate-100">
      {/* Action Bar */}
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <Button variant="secondary" onClick={() => navigate('/invoices')}>
          Back to Sales Invoices
        </Button>

        <div className="flex gap-3">
          <Button variant="success" onClick={handleDownload} disabled={downloading}>
            {downloading ? 'Downloading...' : 'Download'}
          </Button>

          <Button variant="secondary" onClick={handlePrint}>
            Print View
          </Button>
        </div>
      </div>

      {/* Official Sales Invoice PDF Preview */}
      <div className="mx-auto max-w-[960px] rounded-xl border border-slate-700 bg-slate-950 p-4">
        <object
          data={pdfBlobUrl}
          type="application/pdf"
          className="h-[980px] w-full rounded-lg border-none bg-[#525659]"
        >
          <embed
            src={pdfBlobUrl}
            type="application/pdf"
            className="h-[980px] w-full rounded-lg border-none"
          />
        </object>
      </div>
    </div>
  );
}