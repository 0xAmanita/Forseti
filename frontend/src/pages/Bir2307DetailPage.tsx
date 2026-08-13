import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import Button from '../components/Button';
import ConfirmDialog from '../components/ConfirmDialog';
import type { Bir2307Cert } from './Bir2307CertificatesPage';

export default function Bir2307DetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [cert, setCert] = useState<Bir2307Cert | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  useEffect(() => {
    if (id) {
      fetchCertificate(id);
      loadPdfDocument(id);
    }
  }, [id]);

  async function loadPdfDocument(certId: string) {
    try {
      const res = await api.getBir2307PdfBase64(certId);
      if (res.success && res.data?.pdfBase64) {
        const binaryString = window.atob(res.data.pdfBase64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        setPdfBlobUrl(url);
      } else {
        setError(res.error || 'Failed to load PDF preview');
      }
    } catch (err: any) {
      console.error('Failed to load PDF preview', err);
      setError(err.message || 'Failed to load PDF preview');
    }
  }

  async function fetchCertificate(certId: string) {
    setIsLoading(true);
    try {
      const res = await api.getBir2307Certificate(certId);
      if (res.success) {
        setCert(res.data);
      } else {
        setError(res.error || 'Failed to load certificate');
      }
    } catch (err: any) {
      setError(err.message || 'Error loading certificate');
    } finally {
      setIsLoading(false);
    }
  }

  async function handleDownloadPdf() {
    if (!cert) return;
    setDownloading(true);
    try {
      await api.downloadBir2307Pdf(cert.certificateId, cert.certificateNumber);
    } catch (err: any) {
      setDownloadError(err.message || 'Failed to download official PDF');
    } finally {
      setDownloading(false);
    }
  }

  function handlePrint() {
    if (pdfBlobUrl) {
      const printWindow = window.open(pdfBlobUrl, '_blank');
      if (printWindow) {
        printWindow.focus();
        printWindow.print();
        return;
      }
    }
    window.print();
  }

  if (isLoading) {
    return <div className="p-10 text-center text-white">Loading BIR Form 2307 Official Certificate...</div>;
  }

  if (error || !cert) {
    return (
      <div className="p-6 text-white">
        <Button variant="secondary" onClick={() => navigate('/withholding-tax/2307')} className="mb-4">
          Back to Certificates
        </Button>
        <div className="rounded-md border border-red-900 bg-[#451a1a] p-4 text-red-300">
          {error || 'Certificate not found'}
        </div>
      </div>
    );
  }

  return (
    <div className="text-slate-100">
      {/* Action Bar */}
      <div className="no-print mb-5 flex items-center justify-between">
        <Button variant="secondary" onClick={() => navigate('/withholding-tax/2307')}>
          Back to Certificates
        </Button>

        <div className="flex gap-3">
          <Button variant="success" onClick={handleDownloadPdf} disabled={downloading}>
            {downloading ? 'Downloading...' : 'Download'}
          </Button>

          <Button variant="secondary" onClick={handlePrint}>
            Print View
          </Button>
        </div>
      </div>

      {/* Official Filled BIR Form No. 2307 Preview */}
      <div className="mx-auto max-w-[960px] rounded-xl border border-slate-700 bg-slate-950 p-4">
        {pdfBlobUrl ? (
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
        ) : (
          <div className="p-15 text-center text-sm text-slate-400">
            Loading filled official BIR 2307 PDF preview...
          </div>
        )}
      </div>

      {downloadError && (
        <ConfirmDialog
          open
          title="Download Failed"
          message={downloadError}
          confirmLabel="OK"
          hideCancel
          onConfirm={() => setDownloadError('')}
          onClose={() => setDownloadError('')}
        />
      )}
    </div>
  );
}