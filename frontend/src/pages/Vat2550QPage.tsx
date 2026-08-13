import { useState, useEffect } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';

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
      const res = await api.get2550QPdfBlobUrl(worksheet.period);
      if (res.success && res.data?.blobUrl) {
        if (pdfBlobUrl) {
          window.URL.revokeObjectURL(pdfBlobUrl);
        }
        setPdfBlobUrl(res.data.blobUrl);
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
    <div className="text-slate-100">
      {/* Header Bar */}
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="m-0 mb-1 text-2xl font-bold text-slate-50">
            BIR Form 2550Q — Quarterly VAT Return
          </h1>
          <p className="m-0 text-sm text-slate-400">
            Quarterly Value-Added Tax Return & Computation Worksheet
          </p>
        </div>
        <div className="flex gap-3">
          {worksheet && (
            <>
              <Button variant="secondary" onClick={handlePreviewPdf} disabled={isLoadingPdf}>
                {isLoadingPdf ? 'Loading PDF...' : 'Preview PDF'}
              </Button>
              <Button variant="success" onClick={handleDownloadPdf}>
                Download BIR 2550Q
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Period Selection & Generation Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-md border border-slate-700 bg-slate-900 p-4">
        <div className="flex items-center gap-4">
          <div>
            <label className="mb-1 block text-xs text-slate-400">Quarter:</label>
            <select
              value={selectedQuarter}
              onChange={(e) => setSelectedQuarter(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-[13px] text-white"
            >
              <option value={1}>Q1 (Jan 1 - Mar 31)</option>
              <option value={2}>Q2 (Apr 1 - Jun 30)</option>
              <option value={3}>Q3 (Jul 1 - Sep 30)</option>
              <option value={4}>Q4 (Oct 1 - Dec 31)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">Tax Year:</label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-[13px] text-white"
            >
              <option value={2026}>2026</option>
              <option value={2025}>2025</option>
            </select>
          </div>
        </div>

        <Button variant="primary" onClick={handleGenerate} disabled={isGenerating}>
          {isGenerating ? 'Computing...' : worksheet ? 'Regenerate Worksheet' : 'Generate 2550Q Worksheet'}
        </Button>
      </div>

      {successMsg && (
        <div className="mb-5 rounded-md border border-emerald-600 bg-[#064e3b] p-3 text-[#6ee7b7]">
          {successMsg}
        </div>
      )}

      {error && (
        <div className="mb-5 rounded-md border border-red-900 bg-[#451a1a] p-3 text-red-300">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="p-10 text-center text-slate-400">
          Loading Quarterly VAT Worksheet...
        </div>
      ) : !worksheet ? (
        <div className="rounded-md border border-slate-700 bg-slate-900 p-10 text-center text-slate-400">
          <p className="m-0 mb-4 text-base">No generated BIR Form 2550Q worksheet for period <strong>{currentPeriod}</strong>.</p>
          <Button variant="primary" onClick={handleGenerate} disabled={isGenerating}>
            Generate Worksheet Now
          </Button>
        </div>
      ) : (
        <>
          {/* Summary KPI Cards */}
          <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
            <div className="rounded-md border border-slate-700 bg-slate-900 p-4">
              <div className="text-xs font-semibold uppercase text-slate-400">Total Output VAT (Sales)</div>
              <div className="mt-1 text-2xl font-bold text-slate-50">
                ₱{formatCurrency(worksheet.salesSummary.outputVat)}
              </div>
            </div>
            <div className="rounded-md border border-slate-700 bg-slate-900 p-4">
              <div className="text-xs font-semibold uppercase text-slate-400">Claimable Input VAT</div>
              <div className="mt-1 text-2xl font-bold text-[#4fb0ac]">
                ₱{formatCurrency(worksheet.purchaseSummary.claimableInputVat)}
              </div>
            </div>
            <div className="rounded-md border border-slate-700 bg-slate-900 p-4">
              <div className="text-xs font-semibold uppercase text-slate-400">Net VAT Payable</div>
              <div className={`mt-1 text-2xl font-bold ${worksheet.netVatPayable > 0 ? 'text-[#f87171]' : 'text-[#4ade80]'}`}>
                ₱{formatCurrency(worksheet.netVatPayable)}
              </div>
            </div>
            <div className="rounded-md border border-slate-700 bg-slate-900 p-4">
              <div className="text-xs font-semibold uppercase text-slate-400">Excess Input VAT</div>
              <div className="mt-1 text-2xl font-bold text-[#a7f3d0]">
                ₱{formatCurrency(worksheet.excessInputVat)}
              </div>
            </div>
          </div>

          {/* Part II Breakdown Tables */}
          <div className="mb-6 grid grid-cols-2 gap-6">
            {/* Sales / Output VAT Breakdown */}
            <div className="rounded-md border border-slate-700 bg-slate-900 p-5">
              <h3 className="m-0 mb-4 border-b border-slate-700 pb-3 text-base text-slate-50">
                Sales & Output VAT Breakdown
              </h3>
              <table className="w-full border-collapse text-[13px]">
                <tbody>
                  <tr className="border-b border-slate-700">
                    <td className="py-2 text-slate-400">Vatable Sales (Base)</td>
                    <td className="py-2 text-right font-semibold">₱{formatCurrency(worksheet.salesSummary.vatableSales)}</td>
                  </tr>
                  <tr className="border-b border-slate-700">
                    <td className="py-2 text-slate-400">Output VAT (12%)</td>
                    <td className="py-2 text-right font-semibold text-slate-50">₱{formatCurrency(worksheet.salesSummary.outputVat)}</td>
                  </tr>
                  <tr className="border-b border-slate-700">
                    <td className="py-2 text-slate-400">Zero-Rated Sales</td>
                    <td className="py-2 text-right">₱{formatCurrency(worksheet.salesSummary.zeroRatedSales)}</td>
                  </tr>
                  <tr className="border-b border-slate-700">
                    <td className="py-2 text-slate-400">VAT Exempt Sales</td>
                    <td className="py-2 text-right">₱{formatCurrency(worksheet.salesSummary.vatExemptSales)}</td>
                  </tr>
                  <tr>
                    <td className="py-3 font-bold text-slate-50">Total Gross Sales</td>
                    <td className="py-3 text-right font-bold text-slate-50">₱{formatCurrency(worksheet.salesSummary.totalSales)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Purchases / Input VAT Breakdown */}
            <div className="rounded-md border border-slate-700 bg-slate-900 p-5">
              <h3 className="m-0 mb-4 border-b border-slate-700 pb-3 text-base text-slate-50">
                Purchases & Input VAT Breakdown
              </h3>
              <table className="w-full border-collapse text-[13px]">
                <tbody>
                  <tr className="border-b border-slate-700">
                    <td className="py-2 text-slate-400">Taxable Purchases (Base)</td>
                    <td className="py-2 text-right font-semibold">₱{formatCurrency(worksheet.purchaseSummary.vatablePurchases)}</td>
                  </tr>
                  <tr className="border-b border-slate-700">
                    <td className="py-2 text-slate-400">Total Input VAT Charged</td>
                    <td className="py-2 text-right font-semibold">₱{formatCurrency(worksheet.purchaseSummary.inputVat)}</td>
                  </tr>
                  <tr className="border-b border-slate-700">
                    <td className="py-2 text-slate-400">Claimable Input VAT</td>
                    <td className="py-2 text-right font-semibold text-[#4fb0ac]">₱{formatCurrency(worksheet.purchaseSummary.claimableInputVat)}</td>
                  </tr>
                  <tr className="border-b border-slate-700">
                    <td className="py-2 text-slate-400">Non-Claimable Input VAT</td>
                    <td className="py-2 text-right text-slate-400">₱{formatCurrency(worksheet.purchaseSummary.nonClaimableInputVat)}</td>
                  </tr>
                  <tr>
                    <td className="py-3 font-bold text-slate-50">Total Gross Purchases</td>
                    <td className="py-3 text-right font-bold text-slate-50">₱{formatCurrency(worksheet.purchaseSummary.totalPurchases)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* PDF Modal */}
      {showPdfModal && pdfBlobUrl && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/80 p-5">
          <div className="flex h-[90vh] w-full max-w-[900px] flex-col overflow-hidden rounded-md bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-700 px-5 py-3">
              <h3 className="m-0 text-base text-slate-50">
                BIR Form 2550Q PDF Preview — {currentPeriod}
              </h3>
              <Button variant="secondary" size="sm" onClick={handleCloseModal}>
                Close
              </Button>
            </div>
            <iframe
              src={pdfBlobUrl}
              className="h-full w-full border-none"
              title="BIR Form 2550Q PDF Preview"
            />
          </div>
        </div>
      )}
    </div>
  );
}