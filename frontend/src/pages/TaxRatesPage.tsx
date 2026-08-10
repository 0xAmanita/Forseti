import { useState, useEffect, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthHook';
import { api } from '../services/api';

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
  const { user } = useAuth();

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

  const canWrite = user?.role === 'Admin' || user?.role === 'Accountant';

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
        <span style={{ background: '#3b82f6', color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>
          FUTURE
        </span>
      );
    }

    if (version.effectiveTo && version.effectiveTo <= today) {
      return (
        <span style={{ background: '#475569', color: '#cbd5e1', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>
          HISTORICAL
        </span>
      );
    }

    return (
      <span style={{ background: '#16a34a', color: '#fff', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>
        ACTIVE
      </span>
    );
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: '#fff', margin: 0 }}>Tax Rates Management</h1>
          <p style={{ color: '#94a3b8', fontSize: 14, marginTop: 4, margin: 0 }}>
            Overview of all active tax rates and historical effective-dated versions
          </p>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => {
              setForm({ effectiveFrom: '', effectiveTo: '', ratePercentage: '', description: '' });
              setModalError('');
              setShowCreateModal(true);
            }}
            style={{
              background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6,
              padding: '10px 16px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
            }}
          >
            Create New Tax Rate Version
          </button>
        )}
      </div>

      {error && (
        <div style={{ background: '#451a1a', color: '#fca5a5', padding: '12px 16px', borderRadius: 8, marginBottom: 20, fontSize: 14 }}>
          {error}
        </div>
      )}

      {/* Overview Cards Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, marginBottom: 32 }}>
        {/* VAT Active Card */}
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 12, padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ color: '#94a3b8', fontSize: 12, fontWeight: 700, textTransform: 'uppercase' }}>VAT (Value-Added Tax)</span>
            <span style={{ background: '#1e3a8a', color: '#93c5fd', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>Standard</span>
          </div>
          <div style={{ fontSize: 32, fontWeight: 700, color: vatActive ? '#4ade80' : '#ef4444' }}>
            {vatActive ? `${(vatActive.rate * 100).toFixed(2)}%` : 'No Rate'}
          </div>
          <p style={{ color: '#94a3b8', fontSize: 12, margin: '6px 0 0 0' }}>
            {vatActive ? `Effective since ${vatActive.effectiveFrom}` : 'Configure VAT rate'}
          </p>
        </div>

        {/* Percentage Tax Active Card */}
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 12, padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ color: '#94a3b8', fontSize: 12, fontWeight: 700, textTransform: 'uppercase' }}>Percentage Tax</span>
            <span style={{ background: '#1e3a8a', color: '#93c5fd', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>Non-VAT</span>
          </div>
          <div style={{ fontSize: 32, fontWeight: 700, color: percentageTaxActive ? '#4ade80' : '#ef4444' }}>
            {percentageTaxActive ? `${(percentageTaxActive.rate * 100).toFixed(2)}%` : 'No Rate'}
          </div>
          <p style={{ color: '#94a3b8', fontSize: 12, margin: '6px 0 0 0' }}>
            {percentageTaxActive ? `Effective since ${percentageTaxActive.effectiveFrom}` : 'Configure Percentage tax rate'}
          </p>
        </div>

        {/* EWT Overview Card */}
        <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 12, padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ color: '#94a3b8', fontSize: 12, fontWeight: 700, textTransform: 'uppercase' }}>EWT (Withholding Tax)</span>
            <span style={{ background: '#1e3a8a', color: '#93c5fd', fontSize: 11, padding: '2px 8px', borderRadius: 4, fontWeight: 600 }}>{atcList.length} ATC Codes</span>
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#38bdf8' }}>
            Tracked ATCs
          </div>
          <p style={{ color: '#94a3b8', fontSize: 12, margin: '6px 0 0 0' }}>
            {atcList.join(', ')}
          </p>
        </div>
      </div>

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center', color: '#94a3b8', background: '#1e293b', borderRadius: 12 }}>
          Loading all tax rates and historical versions...
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
          {/* 1. Value-Added Tax (VAT) Section */}
          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, color: '#fff', margin: 0 }}>Value-Added Tax (VAT) Rate History</h2>
            </div>
            <RateTable versions={vatHistory} getStatusBadge={getStatusBadge} />
          </section>

          {/* 2. Percentage Tax Section */}
          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, color: '#fff', margin: 0 }}>Percentage Tax Rate History</h2>
            </div>
            <RateTable versions={percentageTaxHistory} getStatusBadge={getStatusBadge} />
          </section>

          {/* 3. Expanded Withholding Tax (EWT) Section */}
          <section>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, color: '#fff', margin: 0 }}>Expanded Withholding Tax (EWT) Rate History</h2>
              
              <form onSubmit={handleAddCustomAtc} style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  value={customAtc}
                  onChange={(e) => setCustomAtc(e.target.value.toUpperCase())}
                  placeholder="Add ATC Code (e.g. WI160)"
                  style={{
                    background: '#0f172a', color: '#fff', border: '1px solid #334155',
                    borderRadius: 6, padding: '6px 12px', fontSize: 13, width: 200,
                  }}
                />
                <button
                  type="submit"
                  style={{ background: '#334155', color: '#fff', border: 'none', borderRadius: 6, padding: '6px 12px', fontSize: 13, cursor: 'pointer' }}
                >
                  Track ATC
                </button>
              </form>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              {atcList.map((atc) => {
                const versions = ewtHistories[atc] || [];
                const active = ewtActives[atc];

                return (
                  <div key={atc} style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 12, overflow: 'hidden' }}>
                    <div style={{ padding: '14px 20px', background: '#0f172a', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        <span style={{ color: '#fbbf24', fontWeight: 700, fontSize: 15 }}>ATC: {atc}</span>
                        <span style={{ color: '#94a3b8', fontSize: 13 }}>
                          Active Rate: <strong style={{ color: active ? '#4ade80' : '#ef4444' }}>{active ? `${(active.rate * 100).toFixed(2)}%` : 'None'}</strong>
                        </span>
                      </div>
                      <span style={{ color: '#64748b', fontSize: 12 }}>RateKey: EWT#{atc}</span>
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
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16,
        }}>
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 12, width: '100%', maxWidth: 480, padding: 24 }}>
            <h2 style={{ color: '#fff', fontSize: 18, margin: '0 0 16px 0' }}>
              Create New Tax Rate Version
            </h2>

            {modalError && (
              <div style={{ background: '#451a1a', color: '#fca5a5', padding: '10px 14px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
                {modalError}
              </div>
            )}

            <form onSubmit={handleCreateSubmit}>
              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle}>Tax Type *</label>
                <select
                  value={createType}
                  onChange={(e) => setCreateType(e.target.value as 'VAT' | 'PERCENTAGE_TAX' | 'EWT')}
                  style={inputStyle}
                >
                  <option value="VAT">VAT (Value-Added Tax)</option>
                  <option value="PERCENTAGE_TAX">Percentage Tax</option>
                  <option value="EWT">EWT (Expanded Withholding Tax)</option>
                </select>
              </div>

              {createType === 'EWT' && (
                <div style={{ marginBottom: 16 }}>
                  <label style={labelStyle}>ATC Code (Required for EWT) *</label>
                  <input
                    type="text"
                    required
                    value={createAtcCode}
                    onChange={(e) => setCreateAtcCode(e.target.value.toUpperCase())}
                    placeholder="e.g. WC160, WI100"
                    style={inputStyle}
                  />
                </div>
              )}

              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle}>Tax Rate (%) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.ratePercentage}
                  onChange={(e) => setForm({ ...form, ratePercentage: e.target.value })}
                  placeholder="e.g. 12 for 12%"
                  style={inputStyle}
                />
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle}>Effective From (YYYY-MM-DD) *</label>
                <input
                  type="date"
                  required
                  value={form.effectiveFrom}
                  onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })}
                  style={inputStyle}
                />
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle}>Effective To (Optional - leave blank for open-ended)</label>
                <input
                  type="date"
                  value={form.effectiveTo}
                  onChange={(e) => setForm({ ...form, effectiveTo: e.target.value })}
                  style={inputStyle}
                />
              </div>

              <div style={{ marginBottom: 20 }}>
                <label style={labelStyle}>Description (Optional)</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="e.g. BIR Revenue Regulation tax adjustment"
                  style={inputStyle}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  style={{ background: '#334155', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 16px', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 16px', fontWeight: 600, cursor: submitting ? 'not-allowed' : 'pointer' }}
                >
                  {submitting ? 'Creating...' : 'Save Rate Version'}
                </button>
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
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, padding: 24, textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>
        No rate versions configured yet
      </div>
    );
  }

  return (
    <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, overflow: 'hidden' }}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#0f172a', borderBottom: '1px solid #334155' }}>
              <th style={thStyle}>Status</th>
              <th style={thStyle}>Rate Key</th>
              <th style={thStyle}>Tax Rate</th>
              <th style={thStyle}>Effective From</th>
              <th style={thStyle}>Effective To</th>
              <th style={thStyle}>Description</th>
              <th style={thStyle}>Created At</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={`${v.rateKey}-${v.effectiveFrom}`} style={{ borderBottom: '1px solid #334155' }}>
                <td style={tdStyle}>{getStatusBadge(v)}</td>
                <td style={{ ...tdStyle, color: '#e2e8f0', fontWeight: 600 }}>{v.rateKey}</td>
                <td style={{ ...tdStyle, color: '#4ade80', fontWeight: 700, fontSize: 14 }}>
                  {(v.rate * 100).toFixed(2)}%
                </td>
                <td style={{ ...tdStyle, color: '#e2e8f0' }}>{v.effectiveFrom}</td>
                <td style={{ ...tdStyle, color: '#94a3b8' }}>{v.effectiveTo || 'Present (Open-ended)'}</td>
                <td style={{ ...tdStyle, color: '#cbd5e1' }}>{v.description || 'None'}</td>
                <td style={{ ...tdStyle, color: '#94a3b8' }}>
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

const thStyle: React.CSSProperties = {
  textAlign: 'left', padding: '12px 16px', fontWeight: 600, fontSize: 11,
  textTransform: 'uppercase', letterSpacing: '0.05em', color: '#94a3b8',
};

const tdStyle: React.CSSProperties = {
  padding: '12px 16px', fontSize: 13,
};

const labelStyle: React.CSSProperties = {
  display: 'block', color: '#94a3b8', fontSize: 12, marginBottom: 6, fontWeight: 600,
};

const inputStyle: React.CSSProperties = {
  width: '100%', background: '#0f172a', color: '#fff', border: '1px solid #334155',
  borderRadius: 6, padding: '8px 12px', fontSize: 14, boxSizing: 'border-box',
};
