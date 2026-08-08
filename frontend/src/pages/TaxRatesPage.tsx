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

export default function TaxRatesPage() {
  const { user } = useAuth();
  const [rateType, setRateType] = useState<'VAT' | 'PERCENTAGE_TAX' | 'EWT'>('VAT');
  const [atcCode, setAtcCode] = useState('');
  const [history, setHistory] = useState<TaxRateVersion[]>([]);
  const [activeRate, setActiveRate] = useState<TaxRateVersion | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Form state
  const [form, setForm] = useState({
    effectiveFrom: '',
    effectiveTo: '',
    ratePercentage: '',
    description: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  const canWrite = user?.role === 'Admin' || user?.role === 'Accountant';

  const loadTaxRates = async () => {
    if (rateType === 'EWT' && !atcCode.trim()) {
      setHistory([]);
      setActiveRate(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');

    const params: { rateType: string; atcCode?: string } = { rateType };
    if (rateType === 'EWT') {
      params.atcCode = atcCode.trim();
    }

    try {
      // Fetch active rate and history in parallel
      const [activeRes, historyRes] = await Promise.all([
        api.getTaxRate(params),
        api.getTaxRateHistory(params),
      ]);

      if (activeRes.success) {
        setActiveRate(activeRes.data);
      } else {
        setActiveRate(null);
      }

      if (historyRes.success) {
        setHistory(historyRes.data || []);
      } else {
        setError(historyRes.error || 'Failed to load tax rate history');
        setHistory([]);
      }
    } catch {
      setError('Network error connecting to tax rate service');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTaxRates();
  }, [rateType, atcCode]);

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setModalError('');

    if (!form.effectiveFrom) {
      setModalError('Effective From date is required');
      return;
    }

    const rateValue = parseFloat(form.ratePercentage);
    if (isNaN(rateValue) || rateValue < 0) {
      setModalError('Tax rate must be a valid non-negative number');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        rateType,
        atcCode: rateType === 'EWT' ? atcCode.trim() : undefined,
        effectiveFrom: form.effectiveFrom,
        effectiveTo: form.effectiveTo.trim() ? form.effectiveTo.trim() : null,
        rate: rateValue / 100, // Convert e.g. 12 to 0.12 decimal
        description: form.description.trim() ? form.description.trim() : undefined,
      };

      const res = await api.createTaxRate(payload);
      if (res.success) {
        setShowCreateModal(false);
        setForm({ effectiveFrom: '', effectiveTo: '', ratePercentage: '', description: '' });
        loadTaxRates();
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
            Manage tax rates and view historical effective-dated versions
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
            disabled={rateType === 'EWT' && !atcCode.trim()}
            style={{
              background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6,
              padding: '10px 16px', fontSize: 14, fontWeight: 600, cursor: (rateType === 'EWT' && !atcCode.trim()) ? 'not-allowed' : 'pointer',
              opacity: (rateType === 'EWT' && !atcCode.trim()) ? 0.5 : 1,
            }}
          >
            Create New Version
          </button>
        )}
      </div>

      {error && (
        <div style={{ background: '#451a1a', color: '#fca5a5', padding: '12px 16px', borderRadius: 8, marginBottom: 20, fontSize: 14 }}>
          {error}
        </div>
      )}

      {/* Filter Toolbar */}
      <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 12, padding: 20, marginBottom: 24 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <label style={{ display: 'block', color: '#94a3b8', fontSize: 12, marginBottom: 4, fontWeight: 600 }}>
              Tax Type
            </label>
            <select
              value={rateType}
              onChange={(e) => {
                setRateType(e.target.value as 'VAT' | 'PERCENTAGE_TAX' | 'EWT');
              }}
              style={{
                background: '#0f172a', color: '#fff', border: '1px solid #334155',
                borderRadius: 6, padding: '8px 12px', fontSize: 14, minWidth: 180,
              }}
            >
              <option value="VAT">VAT (Value-Added Tax)</option>
              <option value="PERCENTAGE_TAX">Percentage Tax</option>
              <option value="EWT">EWT (Expanded Withholding Tax)</option>
            </select>
          </div>

          {rateType === 'EWT' && (
            <div>
              <label style={{ display: 'block', color: '#94a3b8', fontSize: 12, marginBottom: 4, fontWeight: 600 }}>
                ATC Code (Required for EWT)
              </label>
              <input
                type="text"
                value={atcCode}
                onChange={(e) => setAtcCode(e.target.value.toUpperCase())}
                placeholder="e.g. WC160, WI100"
                style={{
                  background: '#0f172a', color: '#fff', border: '1px solid #334155',
                  borderRadius: 6, padding: '8px 12px', fontSize: 14, width: 220,
                }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Currently Active Rate Summary */}
      {rateType === 'EWT' && !atcCode.trim() ? (
        <div style={{ background: '#1e293b', border: '1px dashed #334155', borderRadius: 12, padding: 32, textAlign: 'center', color: '#94a3b8', marginBottom: 24 }}>
          Please enter an ATC Code (e.g., WC160) to view and manage EWT tax rates.
        </div>
      ) : (
        <>
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 12, padding: 20, marginBottom: 24 }}>
            <h2 style={{ color: '#94a3b8', fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.05em', margin: '0 0 8px 0' }}>
              Currently Active Tax Rate
            </h2>
            {activeRate ? (
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
                <span style={{ fontSize: 32, fontWeight: 700, color: '#4ade80' }}>
                  {(activeRate.rate * 100).toFixed(2)}%
                </span>
                <span style={{ color: '#cbd5e1', fontSize: 14 }}>
                  Effective since <strong>{activeRate.effectiveFrom}</strong>
                  {activeRate.effectiveTo ? ` until ${activeRate.effectiveTo}` : ' (Open-ended)'}
                </span>
              </div>
            ) : (
              <span style={{ color: '#ef4444', fontSize: 14, fontWeight: 600 }}>
                No active tax rate configured as of today
              </span>
            )}
          </div>

          {/* Rate History Table */}
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 12, overflow: 'hidden' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #334155' }}>
              <h2 style={{ color: '#fff', fontSize: 16, margin: 0, fontWeight: 600 }}>
                Version History for {rateType === 'EWT' ? `EWT (${atcCode})` : rateType}
              </h2>
            </div>

            {loading ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8' }}>Loading tax rate history...</div>
            ) : history.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8' }}>No tax rate versions found</div>
            ) : (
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
                    {history.map((v) => (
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
            )}
          </div>
        </>
      )}

      {/* Create Version Modal */}
      {showCreateModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16,
        }}>
          <div style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 12, width: '100%', maxWidth: 480, padding: 24 }}>
            <h2 style={{ color: '#fff', fontSize: 18, margin: '0 0 16px 0' }}>
              Create New Tax Rate Version ({rateType === 'EWT' ? `EWT#${atcCode}` : rateType})
            </h2>

            {modalError && (
              <div style={{ background: '#451a1a', color: '#fca5a5', padding: '10px 14px', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
                {modalError}
              </div>
            )}

            <form onSubmit={handleCreateSubmit}>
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
                  placeholder="e.g. BIR Revenue Regulation 2-2024 tax adjustment"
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
