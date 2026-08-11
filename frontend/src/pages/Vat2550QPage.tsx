import { useState, useEffect } from 'react';
import { api } from '../services/api';

export interface Vat2550QWorksheet {
  worksheetId: string;
  period: string;
  year: number;
  quarter: number;
  periodFrom: string;
  periodTo: string;
  salesSummary: {
    vatableSales: number;
    zeroRatedSales: number;
    vatExemptSales: number;
    totalSales: number;
    outputVat: number;
    transactionCount: number;
  };
  purchaseSummary: {
    vatablePurchases: number;
    zeroRatedPurchases: number;
    vatExemptPurchases: number;
    totalPurchases: number;
    inputVat: number;
    claimableInputVat: number;
    nonClaimableInputVat: number;
    transactionCount: number;
  };
  netVatPayable: number;
  excessInputVat: number;
  status: 'DRAFT' | 'GENERATED' | 'FINALIZED';
  notes?: string;
  generatedAt: string;
  generatedBy?: string;
}

export default function Vat2550QPage() {
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [selectedQuarter, setSelectedQuarter] = useState<number>(3);
  const [worksheet, setWorksheet] = useState<Vat2550QWorksheet | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // PDF Preview State
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState<boolean>(false);
  const [showPdfModal, setShowPdfModal] = useState<boolean>(false);

  const currentPeriod = `${selectedYear}-Q${selectedQuarter}`;

  useEffect(() => {
    fetchWorksheet();
  }, [selectedYear, selectedQuarter]);

  async function fetchWorksheet() {
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.get2550QWorksheet(currentPeriod);
      if (res.success && res.data) {
        setWorksheet(res.data);
      } else {
        setWorksheet(null);
      }
    } catch {
      setWorksheet(null);
    } finally {
      setIsLoading(false);
    }
  }

  async function handleGenerate() {
    setIsGenerating(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await api.generate2550QWorksheet({
        year: selectedYear,
        quarter: selectedQuarter,
      });

      if (res.success && res.data) {
        setWorksheet(res.data);
        setSuccessMsg(`BIR Form 2550Q worksheet for ${currentPeriod} generated successfully.`);
      } else {
        setError(res.error || 'Failed to generate 2550Q worksheet.');
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred during generation.');
    } finally {
      setIsGenerating(false);
    }
  }

  async function handlePreviewPdf() {
    if (!worksheet) return;
    setIsLoadingPdf(true);
    setError(null);
    try {
      const res = await api.get2550QPdfBase64(worksheet.period);
      if (res.success && res.data?.pdfBase64) {
        const binaryString = window.atob(res.data.pdfBase64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: 'application/pdf' });
        if (pdfBlobUrl) {
          window.URL.revokeObjectURL(pdfBlobUrl);
        }
        const newUrl = window.URL.createObjectURL(blob);
        setPdfBlobUrl(newUrl);
        setShowPdfModal(true);
      } else {
        setError(res.error || 'Failed to generate PDF preview');
      }
    } catch (err: any) {
      setError(err.message || 'Error fetching PDF preview');
    } finally {
      setIsLoadingPdf(false);
    }
  }

  const handleCloseModal = () => {
    setShowPdfModal(false);
    if (pdfBlobUrl) {
      window.URL.revokeObjectURL(pdfBlobUrl);
      setPdfBlobUrl(null);
    }
  };

  async function handleDownloadPdf() {
    if (!worksheet) return;
    try {
      await api.download2550QPdf(worksheet.period);
    } catch (err: any) {
      setError(err.message || 'Failed to download PDF');
    }
  }

  const formatCurrency = (val?: number) =>
    (val || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div style={{ color: '#f1f5f9' }}>
      {/* Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>
            BIR Form 2550Q — Quarterly VAT Return
          </h1>
          <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>
            Quarterly Value-Added Tax Return & Computation Worksheet
          </p>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          {worksheet && (
            <>
              <button
                onClick={handlePreviewPdf}
                disabled={isLoadingPdf}
                style={{
                  background: '#334155',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 6,
                  padding: '10px 18px',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {isLoadingPdf ? 'Loading PDF...' : 'Preview PDF'}
              </button>
              <button
                onClick={handleDownloadPdf}
                style={{
                  background: '#059669',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 6,
                  padding: '10px 18px',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Download BIR 2550Q
              </button>
            </>
          )}
        </div>
      </div>

      {/* Period Selection & Generation Bar */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16, marginBottom: 24, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Quarter:</label>
            <select
              value={selectedQuarter}
              onChange={(e) => setSelectedQuarter(Number(e.target.value))}
              style={{ background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', fontSize: 13 }}
            >
              <option value={1}>Q1 (Jan 1 - Mar 31)</option>
              <option value={2}>Q2 (Apr 1 - Jun 30)</option>
              <option value={3}>Q3 (Jul 1 - Sep 30)</option>
              <option value={4}>Q4 (Oct 1 - Dec 31)</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Tax Year:</label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              style={{ background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', fontSize: 13 }}
            >
              <option value={2026}>2026</option>
              <option value={2025}>2025</option>
            </select>
          </div>
        </div>

        <button
          onClick={handleGenerate}
          disabled={isGenerating}
          style={{
            background: '#2563eb',
            color: '#fff',
            border: 'none',
            borderRadius: 6,
            padding: '10px 18px',
            fontSize: 14,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {isGenerating ? 'Computing...' : worksheet ? 'Regenerate Worksheet' : 'Generate 2550Q Worksheet'}
        </button>
      </div>

      {successMsg && (
        <div style={{ background: '#064e3b', border: '1px solid #059669', color: '#6ee7b7', padding: 12, borderRadius: 6, marginBottom: 20 }}>
          {successMsg}
        </div>
      )}

      {error && (
        <div style={{ background: '#451a1a', border: '1px solid #7f1d1d', color: '#fca5a5', padding: 12, borderRadius: 6, marginBottom: 20 }}>
          {error}
        </div>
      )}

      {isLoading ? (
        <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8' }}>
          Loading Quarterly VAT Worksheet...
        </div>
      ) : !worksheet ? (
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 40, textAlign: 'center', color: '#94a3b8' }}>
          <p style={{ fontSize: 16, margin: '0 0 16px 0' }}>No generated BIR Form 2550Q worksheet for period <strong>{currentPeriod}</strong>.</p>
          <button
            onClick={handleGenerate}
            disabled={isGenerating}
            style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6, padding: '10px 20px', fontWeight: 600, cursor: 'pointer' }}
          >
            Generate Worksheet Now
          </button>
        </div>
      ) : (
        <>
          {/* Summary KPI Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginBottom: 24 }}>
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>Total Output VAT (Sales)</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc', marginTop: 4 }}>
                ₱{formatCurrency(worksheet.salesSummary.outputVat)}
              </div>
            </div>
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>Claimable Input VAT</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: '#60a5fa', marginTop: 4 }}>
                ₱{formatCurrency(worksheet.purchaseSummary.claimableInputVat)}
              </div>
            </div>
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>Net VAT Payable</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: worksheet.netVatPayable > 0 ? '#f87171' : '#4ade80', marginTop: 4 }}>
                ₱{formatCurrency(worksheet.netVatPayable)}
              </div>
            </div>
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>Excess Input VAT</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: '#a7f3d0', marginTop: 4 }}>
                ₱{formatCurrency(worksheet.excessInputVat)}
              </div>
            </div>
          </div>

          {/* Part II Breakdown Tables */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, marginBottom: 24 }}>
            {/* Sales / Output VAT Breakdown */}
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 20 }}>
              <h3 style={{ margin: '0 0 16px 0', fontSize: 16, borderBottom: '1px solid #334155', paddingBottom: 12, color: '#f8fafc' }}>
                Sales & Output VAT Breakdown
              </h3>
              <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
                <tbody>
                  <tr style={{ borderBottom: '1px solid #334155' }}>
                    <td style={{ padding: '8px 0', color: '#94a3b8' }}>Vatable Sales (Base)</td>
                    <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 600 }}>₱{formatCurrency(worksheet.salesSummary.vatableSales)}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid #334155' }}>
                    <td style={{ padding: '8px 0', color: '#94a3b8' }}>Output VAT (12%)</td>
                    <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 600, color: '#f8fafc' }}>₱{formatCurrency(worksheet.salesSummary.outputVat)}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid #334155' }}>
                    <td style={{ padding: '8px 0', color: '#94a3b8' }}>Zero-Rated Sales</td>
                    <td style={{ padding: '8px 0', textAlign: 'right' }}>₱{formatCurrency(worksheet.salesSummary.zeroRatedSales)}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid #334155' }}>
                    <td style={{ padding: '8px 0', color: '#94a3b8' }}>VAT Exempt Sales</td>
                    <td style={{ padding: '8px 0', textAlign: 'right' }}>₱{formatCurrency(worksheet.salesSummary.vatExemptSales)}</td>
                  </tr>
                  <tr>
                    <td style={{ padding: '12px 0', fontWeight: 700, color: '#f8fafc' }}>Total Gross Sales</td>
                    <td style={{ padding: '12px 0', textAlign: 'right', fontWeight: 700, color: '#f8fafc' }}>₱{formatCurrency(worksheet.salesSummary.totalSales)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Purchases / Input VAT Breakdown */}
            <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 20 }}>
              <h3 style={{ margin: '0 0 16px 0', fontSize: 16, borderBottom: '1px solid #334155', paddingBottom: 12, color: '#f8fafc' }}>
                Purchases & Input VAT Breakdown
              </h3>
              <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
                <tbody>
                  <tr style={{ borderBottom: '1px solid #334155' }}>
                    <td style={{ padding: '8px 0', color: '#94a3b8' }}>Taxable Purchases (Base)</td>
                    <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 600 }}>₱{formatCurrency(worksheet.purchaseSummary.vatablePurchases)}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid #334155' }}>
                    <td style={{ padding: '8px 0', color: '#94a3b8' }}>Total Input VAT Charged</td>
                    <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 600 }}>₱{formatCurrency(worksheet.purchaseSummary.inputVat)}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid #334155' }}>
                    <td style={{ padding: '8px 0', color: '#94a3b8' }}>Claimable Input VAT</td>
                    <td style={{ padding: '8px 0', textAlign: 'right', fontWeight: 600, color: '#60a5fa' }}>₱{formatCurrency(worksheet.purchaseSummary.claimableInputVat)}</td>
                  </tr>
                  <tr style={{ borderBottom: '1px solid #334155' }}>
                    <td style={{ padding: '8px 0', color: '#94a3b8' }}>Non-Claimable Input VAT</td>
                    <td style={{ padding: '8px 0', textAlign: 'right', color: '#94a3b8' }}>₱{formatCurrency(worksheet.purchaseSummary.nonClaimableInputVat)}</td>
                  </tr>
                  <tr>
                    <td style={{ padding: '12px 0', fontWeight: 700, color: '#f8fafc' }}>Total Gross Purchases</td>
                    <td style={{ padding: '12px 0', textAlign: 'right', fontWeight: 700, color: '#f8fafc' }}>₱{formatCurrency(worksheet.purchaseSummary.totalPurchases)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* PDF Modal */}
      {showPdfModal && pdfBlobUrl && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 20 }}>
          <div style={{ background: '#1e293b', borderRadius: 8, width: '100%', maxWidth: 900, height: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '12px 20px', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 16, color: '#f8fafc' }}>
                BIR Form 2550Q PDF Preview — {currentPeriod}
              </h3>
              <button
                onClick={handleCloseModal}
                style={{ background: '#475569', color: '#fff', border: 'none', borderRadius: 4, padding: '6px 12px', cursor: 'pointer' }}
              >
                Close
              </button>
            </div>
            <iframe
              src={pdfBlobUrl}
              style={{ width: '100%', height: '100%', border: 'none' }}
              title="BIR Form 2550Q PDF Preview"
            />
          </div>
        </div>
      )}
    </div>
  );
}
