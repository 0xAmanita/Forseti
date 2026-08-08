import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import type { Bir2307Cert } from './Bir2307CertificatesPage';

export default function Bir2307DetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [cert, setCert] = useState<Bir2307Cert | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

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
      alert(err.message || 'Failed to download official PDF');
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
    return <div style={{ color: '#fff', padding: 40, textAlign: 'center' }}>Loading BIR Form 2307 Official Certificate...</div>;
  }

  if (error || !cert) {
    return (
      <div style={{ color: '#fff', padding: 24 }}>
        <button
          onClick={() => navigate('/withholding-tax/2307')}
          style={{ background: '#334155', color: '#fff', border: 'none', padding: '8px 16px', borderRadius: 4, cursor: 'pointer', marginBottom: 16 }}
        >
          Back to Certificates
        </button>
        <div style={{ background: '#451a1a', border: '1px solid #7f1d1d', color: '#fca5a5', padding: 16, borderRadius: 6 }}>
          {error || 'Certificate not found'}
        </div>
      </div>
    );
  }

  return (
    <div style={{ color: '#f1f5f9' }}>
      {/* Action Bar */}
      <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <button
          onClick={() => navigate('/withholding-tax/2307')}
          style={{ background: '#334155', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 16px', fontSize: 14, cursor: 'pointer' }}
        >
          Back to Certificates
        </button>

        <div style={{ display: 'flex', gap: 12 }}>
          <button
            onClick={handleDownloadPdf}
            disabled={downloading}
            style={{
              background: '#16a34a',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              padding: '10px 20px',
              fontSize: 13,
              fontWeight: 700,
              cursor: downloading ? 'not-allowed' : 'pointer',
            }}
          >
            {downloading ? 'Downloading...' : 'Download'}
          </button>

          <button
            onClick={handlePrint}
            style={{
              background: '#2563eb',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              padding: '10px 20px',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Print View
          </button>
        </div>
      </div>

      {/* Official Filled BIR Form No. 2307 Preview */}
      <div style={{ background: '#0f172a', padding: 16, borderRadius: 12, border: '1px solid #334155', maxWidth: 960, margin: '0 auto' }}>
        {pdfBlobUrl ? (
          <object
            data={pdfBlobUrl}
            type="application/pdf"
            style={{
              width: '100%',
              height: '980px',
              border: 'none',
              borderRadius: 8,
              background: '#525659',
            }}
          >
            <embed
              src={pdfBlobUrl}
              type="application/pdf"
              style={{
                width: '100%',
                height: '980px',
                border: 'none',
                borderRadius: 8,
              }}
            />
          </object>
        ) : (
          <div style={{ color: '#94a3b8', padding: 60, textAlign: 'center', fontSize: 14 }}>
            Loading filled official BIR 2307 PDF preview...
          </div>
        )}
      </div>
    </div>
  );
}
