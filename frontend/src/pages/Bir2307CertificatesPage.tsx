import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import Button from '../components/Button';

export interface Bir2307Cert {
  certificateId: string;
  certificateNumber: string;
  purchaseInvoiceId: string;
  supplierInvoiceNumber: string;
  quarter: number;
  year: number;
  periodFrom: string;
  periodTo: string;
  payee: {
    tin: string;
    name: string;
    address?: string;
    zipCode?: string;
  };
  payor: {
    tin: string;
    name: string;
    address?: string;
    zipCode?: string;
  };
  lineItems: Array<{
    atcCode: string;
    natureOfPayment: string;
    firstMonthAmount?: number;
    secondMonthAmount?: number;
    thirdMonthAmount?: number;
    grossPaymentAmount: number;
    taxRate: number;
    taxWithheldAmount: number;
  }>;
  totalGrossPayment: number;
  totalTaxWithheld: number;
  signatoryName?: string;
  signatoryTitle?: string;
  notes?: string;
  createdAt: string;
  createdBy?: string;
}

export default function Bir2307CertificatesPage() {
  const navigate = useNavigate();
  const [certs, setCerts] = useState<Bir2307Cert[]>([]);
  const [eligibleInvoices, setEligibleInvoices] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  // Search & Filter state
  const [selectedQuarter, setSelectedQuarter] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [searchSupplier, setSearchSupplier] = useState('');
  const [searchCertNum, setSearchCertNum] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Generate Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [signatoryName, setSignatoryName] = useState('');
  const [signatoryTitle, setSignatoryTitle] = useState('CHIEF FINANCIAL OFFICER');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState('');

  useEffect(() => {
    fetchCertificates();
    fetchEligibleInvoices();
  }, [selectedQuarter, selectedYear, searchSupplier, searchCertNum, dateFrom, dateTo]);

  async function fetchCertificates() {
    setIsLoading(true);
    setError('');
    try {
      const params: any = { year: selectedYear };
      if (selectedQuarter !== 'all') {
        params.quarter = Number(selectedQuarter);
      }
      if (searchSupplier.trim()) {
        params.supplier = searchSupplier.trim();
      }
      if (searchCertNum.trim()) {
        params.certificateNumber = searchCertNum.trim();
      }
      if (dateFrom) {
        params.dateFrom = dateFrom;
      }
      if (dateTo) {
        params.dateTo = dateTo;
      }
      const res = await api.listBir2307Certificates(params);
      if (res.success) {
        setCerts(Array.isArray(res.data) ? res.data : []);
      } else {
        setError(res.error || 'Failed to list BIR 2307 certificates');
      }
    } catch (err: any) {
      setError(err.message || 'Error fetching certificates');
    } finally {
      setIsLoading(false);
    }
  }

  async function fetchEligibleInvoices() {
    try {
      const res = await api.listEligiblePurchaseInvoicesFor2307();
      if (res.success) {
        const rawList = Array.isArray(res.data) ? res.data : (res.data?.items || []);
        setEligibleInvoices(rawList);
      }
    } catch {
      setEligibleInvoices([]);
    }
  }

  async function handleGenerateCertificate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedInvoiceId) {
      setGenError('Please select an eligible purchase invoice');
      return;
    }
    setIsGenerating(true);
    setGenError('');

    try {
      const res = await api.generateBir2307Certificate({
        purchaseInvoiceId: selectedInvoiceId,
        year: selectedYear,
        quarter: selectedQuarter !== 'all' ? Number(selectedQuarter) : undefined,
        signatoryName: signatoryName.trim() || undefined,
        signatoryTitle: signatoryTitle.trim() || undefined,
      });

      if (res.success && res.data) {
        setIsModalOpen(false);
        setSelectedInvoiceId('');
        fetchCertificates();
        fetchEligibleInvoices();
        navigate(`/withholding-tax/2307/${res.data.certificateId}`);
      } else {
        setGenError(res.error || 'Failed to generate certificate');
      }
    } catch (err: any) {
      setGenError(err.message || 'Error generating certificate');
    } finally {
      setIsGenerating(false);
    }
  }

  const totalTaxWithheld = certs.reduce((sum, c) => sum + (c.totalTaxWithheld || 0), 0);

  return (
    <div className="text-slate-100">
      {/* Header Bar */}
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="m-0 mb-1 text-2xl font-bold text-slate-50">
            BIR Form 2307 Certificates
          </h1>
          <p className="m-0 text-sm text-slate-400">
            Certificate of Creditable Tax Withheld at Source (Expanded Withholding Tax)
          </p>
        </div>
        <Button variant="primary" onClick={() => { setIsModalOpen(true); setGenError(''); }}>
          Generate BIR 2307
        </Button>
      </div>

      {/* Summary KPI Cards */}
      <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
        <div className="rounded-md border border-slate-700 bg-slate-900 p-4">
          <div className="text-xs font-semibold uppercase text-slate-400">
            Total Certificates Issued
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-50">
            {certs.length}
          </div>
        </div>
        <div className="rounded-md border border-slate-700 bg-slate-900 p-4">
          <div className="text-xs font-semibold uppercase text-slate-400">
            Total EWT Withheld
          </div>
          <div className="mt-1 text-2xl font-bold text-[#4ade80]">
            ₱{totalTaxWithheld.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="rounded-md border border-slate-700 bg-slate-900 p-4">
          <div className="text-xs font-semibold uppercase text-slate-400">
            Eligible Posted Invoices
          </div>
          <div className="mt-1 text-2xl font-bold text-[#4fb0ac]">
            {eligibleInvoices.length}
          </div>
        </div>
      </div>

      {/* Filters & Search Bar (WT-02-BE) */}
      <div className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] items-end gap-4 rounded-md border border-slate-700 bg-slate-900 p-4">
        <div>
          <label className="mb-1 block text-xs text-slate-400">Search Supplier:</label>
          <input
            type="text"
            placeholder="Supplier name or TIN..."
            value={searchSupplier}
            onChange={(e) => setSearchSupplier(e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-[13px] box-border text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">Certificate / Inv Ref:</label>
          <input
            type="text"
            placeholder="2307 or Inv Number..."
            value={searchCertNum}
            onChange={(e) => setSearchCertNum(e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-[13px] box-border text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">Quarter:</label>
          <select
            value={selectedQuarter}
            onChange={(e) => setSelectedQuarter(e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-[13px] box-border text-white"
          >
            <option value="all">All Quarters</option>
            <option value="1">Q1 (Jan - Mar)</option>
            <option value="2">Q2 (Apr - Jun)</option>
            <option value="3">Q3 (Jul - Sep)</option>
            <option value="4">Q4 (Oct - Dec)</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">Tax Year:</label>
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-[13px] box-border text-white"
          >
            <option value={2026}>2026</option>
            <option value={2025}>2025</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">Date From:</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-[13px] box-border text-white"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">Date To:</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-[13px] box-border text-white"
          />
        </div>
      </div>

      {error && (
        <div className="mb-5 rounded-md border border-red-900 bg-[#451a1a] p-3 text-red-300">
          ⚠️ {error}
        </div>
      )}

      {/* Table Container */}
      <div className="overflow-hidden rounded-md border border-slate-700 bg-slate-900">
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-slate-700 bg-slate-950 text-slate-400">
              <th className="px-4 py-3">Certificate No.</th>
              <th className="px-4 py-3">Invoice Ref</th>
              <th className="px-4 py-3">Supplier / Payee</th>
              <th className="px-4 py-3">Quarter / Period</th>
              <th className="px-4 py-3 text-right">Gross Payment</th>
              <th className="px-4 py-3 text-right">EWT Withheld</th>
              <th className="px-4 py-3 text-center">Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-slate-400">
                  Loading BIR 2307 certificates...
                </td>
              </tr>
            ) : certs.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-400">
                  No BIR Form 2307 certificates generated yet.
                </td>
              </tr>
            ) : (
              certs.map((c) => (
                <tr key={c.certificateId} className="border-b border-slate-700">
                  <td className="px-4 py-3 font-semibold text-[#4fb0ac]">
                    {c.certificateNumber}
                  </td>
                  <td className="px-4 py-3 text-slate-300">
                    {c.supplierInvoiceNumber}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{c.payee.name}</div>
                    <div className="text-[11px] text-slate-400">TIN: {c.payee.tin}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-300">
                    Q{c.quarter} {c.year} ({c.periodFrom} to {c.periodTo})
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">
                    ₱{c.totalGrossPayment?.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-[#4ade80]">
                    ₱{c.totalTaxWithheld?.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <div className="flex justify-center gap-1.5">
                      <Button variant="secondary" size="sm" onClick={() => navigate(`/withholding-tax/2307/${c.certificateId}`)}>
                        View
                      </Button>
                      <Button variant="success" size="sm" onClick={() => api.downloadBir2307Pdf(c.certificateId, c.certificateNumber)}>
                        PDF
                      </Button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal: Generate Certificate */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/70">
          <div className="w-full max-w-[540px] rounded-[10px] border border-slate-700 bg-slate-900 p-6">
            <h2 className="m-0 mb-4 text-lg font-bold text-slate-50">
              Generate BIR Form No. 2307
            </h2>

            {genError && (
              <div className="mb-4 rounded-md border border-red-900 bg-[#451a1a] p-2.5 text-[13px] text-red-300">
                ⚠️ {genError}
              </div>
            )}

            <form onSubmit={handleGenerateCertificate}>
              <div className="mb-4">
                <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                  Select Posted Purchase Invoice *
                </label>
                <select
                  value={selectedInvoiceId}
                  onChange={(e) => setSelectedInvoiceId(e.target.value)}
                  required
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2.5 text-[13px] text-white"
                >
                  <option value="">-- Choose Eligible Invoice --</option>
                  {eligibleInvoices.map((inv) => (
                    <option key={inv.purchaseInvoiceId} value={inv.purchaseInvoiceId}>
                      {inv.supplierInvoiceNumber} — {inv.supplierName} (EWT: ₱{(inv.totalWithholdingTax || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })})
                    </option>
                  ))}
                </select>
              </div>

              <div className="mb-4">
                <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                  Authorized Signatory Name (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. JUAN DELA CRUZ"
                  value={signatoryName}
                  onChange={(e) => setSignatoryName(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2.5 text-[13px] box-border text-white"
                />
              </div>

              <div className="mb-6">
                <label className="mb-1.5 block text-xs font-semibold text-slate-400">
                  Signatory Title (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. CHIEF FINANCIAL OFFICER"
                  value={signatoryTitle}
                  onChange={(e) => setSignatoryTitle(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2.5 text-[13px] box-border text-white"
                />
              </div>

              <div className="flex justify-end gap-3">
                <Button variant="secondary" type="button" onClick={() => setIsModalOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" type="submit" disabled={isGenerating}>
                  {isGenerating ? 'Generating...' : 'Generate 2307'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}