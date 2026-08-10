import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';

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
    <div style={{ color: '#f1f5f9' }}>
      {/* Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px 0', color: '#f8fafc' }}>
            BIR Form 2307 Certificates
          </h1>
          <p style={{ color: '#94a3b8', margin: 0, fontSize: 14 }}>
            Certificate of Creditable Tax Withheld at Source (Expanded Withholding Tax)
          </p>
        </div>
        <button
          onClick={() => { setIsModalOpen(true); setGenError(''); }}
          style={{
            background: '#2563eb',
            color: '#fff',
            border: 'none',
            borderRadius: 6,
            padding: '10px 18px',
            fontSize: 14,
            fontWeight: 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          Generate BIR 2307
        </button>
      </div>

      {/* Summary KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginBottom: 24 }}>
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>
            Total Certificates Issued
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc', marginTop: 4 }}>
            {certs.length}
          </div>
        </div>
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>
            Total EWT Withheld
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#4ade80', marginTop: 4 }}>
            ₱{totalTaxWithheld.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>
            Eligible Posted Invoices
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#60a5fa', marginTop: 4 }}>
            {eligibleInvoices.length}
          </div>
        </div>
      </div>

      {/* Filters & Search Bar (WT-02-BE) */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, padding: 16, marginBottom: 24, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, alignItems: 'end' }}>
        <div>
          <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Search Supplier:</label>
          <input
            type="text"
            placeholder="Supplier name or TIN..."
            value={searchSupplier}
            onChange={(e) => setSearchSupplier(e.target.value)}
            style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', fontSize: 13, boxSizing: 'border-box' }}
          />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Certificate / Inv Ref:</label>
          <input
            type="text"
            placeholder="2307 or Inv Number..."
            value={searchCertNum}
            onChange={(e) => setSearchCertNum(e.target.value)}
            style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', fontSize: 13, boxSizing: 'border-box' }}
          />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Quarter:</label>
          <select
            value={selectedQuarter}
            onChange={(e) => setSelectedQuarter(e.target.value)}
            style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', fontSize: 13, boxSizing: 'border-box' }}
          >
            <option value="all">All Quarters</option>
            <option value="1">Q1 (Jan - Mar)</option>
            <option value="2">Q2 (Apr - Jun)</option>
            <option value="3">Q3 (Jul - Sep)</option>
            <option value="4">Q4 (Oct - Dec)</option>
          </select>
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Tax Year:</label>
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', fontSize: 13, boxSizing: 'border-box' }}
          >
            <option value={2026}>2026</option>
            <option value={2025}>2025</option>
          </select>
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Date From:</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', fontSize: 13, boxSizing: 'border-box' }}
          />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Date To:</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 4, padding: '6px 12px', fontSize: 13, boxSizing: 'border-box' }}
          />
        </div>
      </div>

      {error && (
        <div style={{ background: '#451a1a', border: '1px solid #7f1d1d', color: '#fca5a5', padding: 12, borderRadius: 6, marginBottom: 20 }}>
          ⚠️ {error}
        </div>
      )}

      {/* Table Container */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, textAlign: 'left' }}>
          <thead>
            <tr style={{ background: '#0f172a', color: '#94a3b8', borderBottom: '1px solid #334155' }}>
              <th style={{ padding: '12px 16px' }}>Certificate No.</th>
              <th style={{ padding: '12px 16px' }}>Invoice Ref</th>
              <th style={{ padding: '12px 16px' }}>Supplier / Payee</th>
              <th style={{ padding: '12px 16px' }}>Quarter / Period</th>
              <th style={{ padding: '12px 16px', textAlign: 'right' }}>Gross Payment</th>
              <th style={{ padding: '12px 16px', textAlign: 'right' }}>EWT Withheld</th>
              <th style={{ padding: '12px 16px', textAlign: 'center' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>
                  Loading BIR 2307 certificates...
                </td>
              </tr>
            ) : certs.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: 32, textAlign: 'center', color: '#94a3b8' }}>
                  No BIR Form 2307 certificates generated yet.
                </td>
              </tr>
            ) : (
              certs.map((c) => (
                <tr key={c.certificateId} style={{ borderBottom: '1px solid #334155' }}>
                  <td style={{ padding: '12px 16px', fontWeight: 600, color: '#60a5fa' }}>
                    {c.certificateNumber}
                  </td>
                  <td style={{ padding: '12px 16px', color: '#cbd5e1' }}>
                    {c.supplierInvoiceNumber}
                  </td>
                  <td style={{ padding: '12px 16px' }}>
                    <div style={{ fontWeight: 600 }}>{c.payee.name}</div>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>TIN: {c.payee.tin}</div>
                  </td>
                  <td style={{ padding: '12px 16px', color: '#cbd5e1' }}>
                    Q{c.quarter} {c.year} ({c.periodFrom} to {c.periodTo})
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 600 }}>
                    ₱{c.totalGrossPayment?.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 700, color: '#4ade80' }}>
                    ₱{c.totalTaxWithheld?.toLocaleString('en-PH', { minimumFractionDigits: 2 })}
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                    <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
                      <button
                        onClick={() => navigate(`/withholding-tax/2307/${c.certificateId}`)}
                        style={{
                          background: '#3b82f6',
                          color: '#fff',
                          border: 'none',
                          borderRadius: 4,
                          padding: '6px 12px',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        View
                      </button>
                      <button
                        onClick={() => api.downloadBir2307Pdf(c.certificateId, c.certificateNumber)}
                        style={{
                          background: '#16a34a',
                          color: '#fff',
                          border: 'none',
                          borderRadius: 4,
                          padding: '6px 12px',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        PDF
                      </button>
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
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 24, width: '100%', maxWidth: 540 }}>
            <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 16px 0', color: '#f8fafc' }}>
              Generate BIR Form No. 2307
            </h2>

            {genError && (
              <div style={{ background: '#451a1a', border: '1px solid #7f1d1d', color: '#fca5a5', padding: 10, borderRadius: 6, fontSize: 13, marginBottom: 16 }}>
                ⚠️ {genError}
              </div>
            )}

            <form onSubmit={handleGenerateCertificate}>
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6, fontWeight: 600 }}>
                  Select Posted Purchase Invoice *
                </label>
                <select
                  value={selectedInvoiceId}
                  onChange={(e) => setSelectedInvoiceId(e.target.value)}
                  required
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 6, padding: '10px 12px', fontSize: 13 }}
                >
                  <option value="">-- Choose Eligible Invoice --</option>
                  {eligibleInvoices.map((inv) => (
                    <option key={inv.purchaseInvoiceId} value={inv.purchaseInvoiceId}>
                      {inv.supplierInvoiceNumber} — {inv.supplierName} (EWT: ₱{(inv.totalWithholdingTax || 0).toLocaleString('en-PH', { minimumFractionDigits: 2 })})
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6, fontWeight: 600 }}>
                  Authorized Signatory Name (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. JUAN DELA CRUZ"
                  value={signatoryName}
                  onChange={(e) => setSignatoryName(e.target.value)}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 6, padding: '10px 12px', fontSize: 13, boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ marginBottom: 24 }}>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 6, fontWeight: 600 }}>
                  Signatory Title (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. CHIEF FINANCIAL OFFICER"
                  value={signatoryTitle}
                  onChange={(e) => setSignatoryTitle(e.target.value)}
                  style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#fff', borderRadius: 6, padding: '10px 12px', fontSize: 13, boxSizing: 'border-box' }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  style={{ background: '#334155', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 16px', fontSize: 14, cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isGenerating}
                  style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 20px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}
                >
                  {isGenerating ? 'Generating...' : 'Generate 2307'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
