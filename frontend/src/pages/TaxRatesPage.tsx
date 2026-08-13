import { useState, useEffect, type FormEvent } from 'react';
import { useRBAC } from '../hooks/useRBAC';
import { api } from '../services/api';
import Button from '../components/Button';

export interface TaxRateVersion {
  rateKey: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  rate: number;
  description?: string;
  createdBy: string;
  createdAt: string;
}

const COMMON_ATC_CODES = ['WC160', 'WI100', 'WC100', 'WI160', 'WC158', 'WI158'];

export default function TaxRatesPage() {
  const { canManageTaxRates } = useRBAC();
  const canWrite = canManageTaxRates;

  // All rate versions state
  const [vatHistory, setVatHistory] = useState<TaxRateVersion[]>([]);
  const [vatActive, setVatActive] = useState<TaxRateVersion | null>(null);

  const [percentageTaxHistory, setPercentageTaxHistory] = useState<TaxRateVersion[]>([]);
  const [percentageTaxActive, setPercentageTaxActive] = useState<TaxRateVersion | null>(null);

  const [ewtHistories, setEwtHistories] = useState<Record<string, TaxRateVersion[]>>({});
  const [ewtActives, setEwtActives] = useState<Record<string, TaxRateVersion | null>>({});

  const [customAtc, setCustomAtc] = useState('');
  const [atcList, setAtcList] = useState<string[]>(COMMON_ATC_CODES);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Form state
  const [createType, setCreateType] = useState<'VAT' | 'PERCENTAGE_TAX' | 'EWT'>('VAT');
  const [createAtcCode, setCreateAtcCode] = useState('');
  const [form, setForm] = useState({
    effectiveFrom: '',
    effectiveTo: '',
    ratePercentage: '',
    description: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  const loadAllTaxRates = async () => {
    setLoading(true);
    setError('');

    try {
      // 1. Fetch VAT
      const [vatActiveRes, vatHistRes] = await Promise.all([
        api.getTaxRate({ rateType: 'VAT' }),
        api.getTaxRateHistory({ rateType: 'VAT' }),
      ]);
      setVatActive(vatActiveRes.success ? vatActiveRes.data : null);
      setVatHistory(vatHistRes.success ? vatHistRes.data || [] : []);

      // 2. Fetch Percentage Tax
      const [ptActiveRes, ptHistRes] = await Promise.all([
        api.getTaxRate({ rateType: 'PERCENTAGE_TAX' }),
        api.getTaxRateHistory({ rateType: 'PERCENTAGE_TAX' }),
      ]);
      setPercentageTaxActive(ptActiveRes.success ? ptActiveRes.data : null);
      setPercentageTaxHistory(ptHistRes.success ? ptHistRes.data || [] : []);

      // 3. Fetch EWT rates for all tracked ATC codes
      const ewtH: Record<string, TaxRateVersion[]> = {};
      const ewtA: Record<string, TaxRateVersion | null> = {};

      await Promise.all(
        atcList.map(async (atc) => {
          const [actRes, histRes] = await Promise.all([
            api.getTaxRate({ rateType: 'EWT', atcCode: atc }),
            api.getTaxRateHistory({ rateType: 'EWT', atcCode: atc }),
          ]);
          ewtA[atc] = actRes.success ? actRes.data : null;
          ewtH[atc] = histRes.success ? histRes.data || [] : [];
        })
      );

      setEwtActives(ewtA);
      setEwtHistories(ewtH);
    } catch {
      setError('Network error connecting to tax rate service');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllTaxRates();
  }, [atcList]);

  const handleAddCustomAtc = (e: FormEvent) => {
    e.preventDefault();
    const clean = customAtc.trim().toUpperCase();
    if (clean && !atcList.includes(clean)) {
      setAtcList([...atcList, clean]);
      setCustomAtc('');
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setModalError('');

    if (!form.effectiveFrom) {
      setModalError('Effective From date is required');
      return;
    }

    if (createType === 'EWT' && !createAtcCode.trim()) {
      setModalError('ATC Code is required for EWT rate versions');
      return;
    }

    const rateValue = parseFloat(form.ratePercentage);
    if (isNaN(rateValue) || rateValue < 0) {
      setModalError('Tax rate must be a valid non-negative number');
      return;
    }

    setSubmitting(true);
    try {
      const cleanAtc = createAtcCode.trim().toUpperCase();
      const payload = {
        rateType: createType,
        atcCode: createType === 'EWT' ? cleanAtc : undefined,
        effectiveFrom: form.effectiveFrom,
        effectiveTo: form.effectiveTo.trim() ? form.effectiveTo.trim() : null,
        rate: rateValue / 100, // Convert percentage to decimal
        description: form.description.trim() ? form.description.trim() : undefined,
      };

      const res = await api.createTaxRate(payload);
      if (res.success) {
        if (createType === 'EWT' && cleanAtc && !atcList.includes(cleanAtc)) {
          setAtcList([...atcList, cleanAtc]);
        }
        setShowCreateModal(false);
        setForm({ effectiveFrom: '', effectiveTo: '', ratePercentage: '', description: '' });
        loadAllTaxRates();
      } else {
        setModalError(res.error || 'Failed to create new rate version');
      }
    } catch {
      setModalError('Network error while creating rate version');
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusBadge = (version: TaxRateVersion) => {
    const today = new Date().toISOString().split('T')[0];

    if (version.effectiveFrom > today) {
      return (
        <span className="bg-blue-500 text-white text-[11px] px-2 py-0.5 rounded font-semibold">
          FUTURE
        </span>
      );
    }

    if (version.effectiveTo && version.effectiveTo <= today) {
      return (
        <span className="bg-slate-600 text-slate-300 text-[11px] px-2 py-0.5 rounded font-semibold">
          HISTORICAL
        </span>
      );
    }

    return (
      <span className="bg-green-600 text-white text-[11px] px-2 py-0.5 rounded font-semibold">
        ACTIVE
      </span>
    );
  };

  return (
    <div>
      <div className="flex justify-between items-center mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white m-0">Tax Rates Management</h1>
          <p className="text-slate-400 text-sm m-0">
            Overview of all active tax rates and historical effective-dated versions
          </p>
        </div>

        {canWrite && (
            <Button
              variant="primary"
              type="button"
              onClick={() => {
                setForm({ effectiveFrom: '', effectiveTo: '', ratePercentage: '', description: '' });
                setModalError('');
                setShowCreateModal(true);
              }}
            >
              Create New Tax Rate Version
            </Button>
        )}
      </div>

      {error && (
        <div className="bg-[#451a1a] text-red-300 px-4 py-3 rounded-lg mb-5 text-sm">
          {error}
        </div>
      )}

      {/* Overview Cards Grid */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-4 mb-8">
        {/* VAT Active Card */}
        <div className="bg-slate-900 border border-slate-700 rounded-xl p-5">
          <div className="flex justify-between items-center mb-2">
            <span className="text-slate-400 text-xs font-bold uppercase">VAT (Value-Added Tax)</span>
            <span className="bg-blue-900 text-blue-300 text-[11px] px-2 py-0.5 rounded font-semibold">Standard</span>
          </div>
          <div className={`text-[32px] font-bold ${vatActive ? 'text-green-400' : 'text-red-500'}`}>
            {vatActive ? `${(vatActive.rate * 100).toFixed(2)}%` : 'No Rate'}
          </div>
          <p className="text-slate-400 text-xs mt-1.5">
            {vatActive ? `Effective since ${vatActive.effectiveFrom}` : 'Configure VAT rate'}
          </p>
        </div>

        {/* Percentage Tax Active Card */}
        <div className="bg-slate-900 border border-slate-700 rounded-xl p-5">
          <div className="flex justify-between items-center mb-2">
            <span className="text-slate-400 text-xs font-bold uppercase">Percentage Tax</span>
            <span className="bg-blue-900 text-blue-300 text-[11px] px-2 py-0.5 rounded font-semibold">Non-VAT</span>
          </div>
          <div className={`text-[32px] font-bold ${percentageTaxActive ? 'text-green-400' : 'text-red-500'}`}>
            {percentageTaxActive ? `${(percentageTaxActive.rate * 100).toFixed(2)}%` : 'No Rate'}
          </div>
          <p className="text-slate-400 text-xs mt-1.5">
            {percentageTaxActive ? `Effective since ${percentageTaxActive.effectiveFrom}` : 'Configure Percentage tax rate'}
          </p>
        </div>

        {/* EWT Overview Card */}
        <div className="bg-slate-900 border border-slate-700 rounded-xl p-5">
          <div className="flex justify-between items-center mb-2">
            <span className="text-slate-400 text-xs font-bold uppercase">EWT (Withholding Tax)</span>
            <span className="bg-blue-900 text-blue-300 text-[11px] px-2 py-0.5 rounded font-semibold">{atcList.length} ATC Codes</span>
          </div>
          <div className="text-2xl font-bold text-sky-400">
            Tracked ATCs
          </div>
          <p className="text-slate-400 text-xs mt-1.5">
            {atcList.join(', ')}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="p-12 text-center text-slate-400 bg-slate-900 rounded-xl">
          Loading all tax rates and historical versions...
        </div>
      ) : (
        <div className="flex flex-col gap-8">
          {/* 1. Value-Added Tax (VAT) Section */}
          <section>
            <div className="flex justify-between items-center mb-3">
              <h2 className="text-lg font-bold text-white m-0">Value-Added Tax (VAT) Rate History</h2>
            </div>
            <RateTable versions={vatHistory} getStatusBadge={getStatusBadge} />
          </section>

          {/* 2. Percentage Tax Section */}
          <section>
            <div className="flex justify-between items-center mb-3">
              <h2 className="text-lg font-bold text-white m-0">Percentage Tax Rate History</h2>
            </div>
            <RateTable versions={percentageTaxHistory} getStatusBadge={getStatusBadge} />
          </section>

          {/* 3. Expanded Withholding Tax (EWT) Section */}
          <section>
            <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
              <h2 className="text-lg font-bold text-white m-0">Expanded Withholding Tax (EWT) Rate History</h2>
              
              <form onSubmit={handleAddCustomAtc} className="flex gap-2">
                <input
                  type="text"
                  value={customAtc}
                  onChange={(e) => setCustomAtc(e.target.value.toUpperCase())}
                  placeholder="Add ATC Code (e.g. WI160)"
                  className="bg-slate-950 text-white border border-slate-700 rounded-md px-3 py-1.5 text-[13px] w-[200px]"
                />
                <Button
                  variant="secondary"
                  type="submit"
                >
                  Track ATC
                </Button>
              </form>
            </div>

            <div className="flex flex-col gap-5">
              {atcList.map((atc) => {
                const versions = ewtHistories[atc] || [];
                const active = ewtActives[atc];

                return (
                  <div key={atc} className="bg-slate-900 border border-slate-700 rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 bg-slate-950 border-b border-slate-700 flex justify-between items-center">
                      <div className="flex items-center gap-3">
                        <span className="text-amber-400 font-bold text-[15px]">ATC: {atc}</span>
                        <span className="text-slate-400 text-[13px]">
                          Active Rate: <strong className={active ? 'text-green-400' : 'text-red-500'}>{active ? `${(active.rate * 100).toFixed(2)}%` : 'None'}</strong>
                        </span>
                      </div>
                      <span className="text-slate-500 text-xs">RateKey: EWT#{atc}</span>
                    </div>

                    <RateTable versions={versions} getStatusBadge={getStatusBadge} />
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Create Version Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100] p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-[480px] p-6">
            <h2 className="text-white text-lg mb-4">
              Create New Tax Rate Version
            </h2>

            {modalError && (
              <div className="bg-[#451a1a] text-red-300 px-3.5 py-2.5 rounded-md mb-4 text-[13px]">
                {modalError}
              </div>
            )}

            <form onSubmit={handleCreateSubmit}>
              <div className="mb-4">
                <label className={labelStyle}>Tax Type *</label>
                <select
                  value={createType}
                  onChange={(e) => setCreateType(e.target.value as 'VAT' | 'PERCENTAGE_TAX' | 'EWT')}
                  className={inputStyle}
                >
                  <option value="VAT">VAT (Value-Added Tax)</option>
                  <option value="PERCENTAGE_TAX">Percentage Tax</option>
                  <option value="EWT">EWT (Expanded Withholding Tax)</option>
                </select>
              </div>

              {createType === 'EWT' && (
                <div className="mb-4">
                  <label className={labelStyle}>ATC Code (Required for EWT) *</label>
                  <input
                    type="text"
                    required
                    value={createAtcCode}
                    onChange={(e) => setCreateAtcCode(e.target.value.toUpperCase())}
                    placeholder="e.g. WC160, WI100"
                    className={inputStyle}
                  />
                </div>
              )}

              <div className="mb-4">
                <label className={labelStyle}>Tax Rate (%) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.ratePercentage}
                  onChange={(e) => setForm({ ...form, ratePercentage: e.target.value })}
                  placeholder="e.g. 12 for 12%"
                  className={inputStyle}
                />
              </div>

              <div className="mb-4">
                <label className={labelStyle}>Effective From (YYYY-MM-DD) *</label>
                <input
                  type="date"
                  required
                  value={form.effectiveFrom}
                  onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })}
                  className={inputStyle}
                />
              </div>

              <div className="mb-4">
                <label className={labelStyle}>Effective To (Optional - leave blank for open-ended)</label>
                <input
                  type="date"
                  value={form.effectiveTo}
                  onChange={(e) => setForm({ ...form, effectiveTo: e.target.value })}
                  className={inputStyle}
                />
              </div>

              <div className="mb-5">
                <label className={labelStyle}>Description (Optional)</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="e.g. BIR Revenue Regulation tax adjustment"
                  className={inputStyle}
                />
              </div>

              <div className="flex justify-end gap-3">
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? 'Creating...' : 'Save Rate Version'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function RateTable({
  versions,
  getStatusBadge,
}: {
  versions: TaxRateVersion[];
  getStatusBadge: (v: TaxRateVersion) => React.ReactNode;
}) {
  if (versions.length === 0) {
    return (
      <div className="bg-slate-900 border border-slate-700 rounded-[10px] p-6 text-center text-slate-400 text-[13px]">
        No rate versions configured yet
      </div>
    );
  }

  return (
    <div className="bg-slate-900 border border-slate-700 rounded-[10px] overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="bg-slate-950 border-b border-slate-700">
              <th className={thStyle}>Status</th>
              <th className={thStyle}>Rate Key</th>
              <th className={thStyle}>Tax Rate</th>
              <th className={thStyle}>Effective From</th>
              <th className={thStyle}>Effective To</th>
              <th className={thStyle}>Description</th>
              <th className={thStyle}>Created At</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={`${v.rateKey}-${v.effectiveFrom}`} className="border-b border-slate-700">
                <td className={tdStyle}>{getStatusBadge(v)}</td>
                <td className={`${tdStyle} text-slate-200 font-semibold`}>{v.rateKey}</td>
                <td className={`${tdStyle} text-green-400 font-bold text-sm`}>
                  {(v.rate * 100).toFixed(2)}%
                </td>
                <td className={`${tdStyle} text-slate-200`}>{v.effectiveFrom}</td>
                <td className={`${tdStyle} text-slate-400`}>{v.effectiveTo || 'Present (Open-ended)'}</td>
                <td className={`${tdStyle} text-slate-300`}>{v.description || 'None'}</td>
                <td className={`${tdStyle} text-slate-400`}>
                  {new Date(v.createdAt).toLocaleDateString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const thStyle = 'text-left px-4 py-3 font-semibold text-[11px] uppercase tracking-wider text-slate-400';

const tdStyle = 'px-4 py-3 text-[13px]';

const labelStyle = 'block text-slate-400 text-xs mb-1.5 font-semibold';

const inputStyle = 'w-full bg-slate-950 text-white border border-slate-700 rounded-md px-3 py-2 text-sm box-border';
