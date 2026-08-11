import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthHook';
import type { AccountingPeriodView } from '../types';
import { formatDate } from '../utils/reportExport';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export default function AccountingPeriodsPage() {
  const { user } = useAuth();
  const currentYear = new Date().getFullYear();

  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [periods, setPeriods] = useState<AccountingPeriodView[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Modal State
  const [modalType, setModalType] = useState<'LOCK' | 'UNLOCK' | null>(null);
  const [targetPeriod, setTargetPeriod] = useState<AccountingPeriodView | null>(null);
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  const isRoleAuthorizedToLock = user?.role === 'Admin' || user?.role === 'Accountant';
  const isRoleAuthorizedToUnlock = user?.role === 'Admin';

  const fetchPeriods = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listPeriods({ year: selectedYear });
      if (res.success && res.data) {
        const periodList = Array.isArray(res.data.periods) ? res.data.periods : Array.isArray(res.data) ? res.data : [];
        setPeriods(periodList);
      } else {
        setError(res.error || 'Failed to fetch accounting period lock status');
      }
    } catch (err: any) {
      setError(err?.message || 'Network error retrieving accounting periods');
    } finally {
      setLoading(false);
    }
  }, [selectedYear]);

  useEffect(() => {
    fetchPeriods();
  }, [fetchPeriods]);

  const openLockModal = (p: AccountingPeriodView) => {
    setTargetPeriod(p);
    setReason('');
    setError(null);
    setModalType('LOCK');
  };

  const openUnlockModal = (p: AccountingPeriodView) => {
    setTargetPeriod(p);
    setReason('');
    setError(null);
    setModalType('UNLOCK');
  };

  const closeModal = () => {
    setModalType(null);
    setTargetPeriod(null);
    setReason('');
    setSubmitting(false);
  };

  const handleLockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetPeriod) return;

    setSubmitting(true);
    setError(null);
    try {
      const res = await api.lockPeriod(targetPeriod.period, reason.trim() || undefined);
      if (res.success) {
        setActionSuccess(`Period ${targetPeriod.period} successfully locked.`);
        closeModal();
        fetchPeriods();
      } else {
        setError(res.error || 'Failed to lock period');
      }
    } catch (err: any) {
      setError(err?.message || 'Error occurred locking period');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetPeriod) return;

    if (!reason.trim() || reason.trim().length < 3) {
      setError('A valid unlock reason (at least 3 characters) is required for audit trail.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await api.unlockPeriod(targetPeriod.period, reason.trim());
      if (res.success) {
        setActionSuccess(`Period ${targetPeriod.period} successfully unlocked.`);
        closeModal();
        fetchPeriods();
      } else {
        setError(res.error || 'Failed to unlock period');
      }
    } catch (err: any) {
      setError(err?.message || 'Error occurred unlocking period');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: '24px 16px' }}>
      {/* Header Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, flexWrap: 'wrap', gap: 16 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: '#f8fafc', margin: 0 }}>
            Accounting Period Locking Management
          </h1>
          <p style={{ fontSize: 13, color: '#94a3b8', margin: '4px 0 0 0' }}>
            EOPT Act anti-backdating period lock controls &amp; statutory compliance audit trail
          </p>
        </div>

        {/* Year Selector Bar */}
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#1e293b', padding: '6px 12px', borderRadius: 6, border: '1px solid #334155' }}>
            <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600 }}>Calendar Year:</span>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              style={selectStyle}
            >
              {[currentYear - 2, currentYear - 1, currentYear, currentYear + 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <button onClick={fetchPeriods} disabled={loading} style={btnSecondaryStyle}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Action Notification Banner */}
      {actionSuccess && (
        <div style={{ background: '#064e3b', border: '1px solid #059669', borderRadius: 8, padding: '12px 16px', marginBottom: 20, color: '#6ee7b7', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{actionSuccess}</span>
          <button onClick={() => setActionSuccess(null)} style={{ background: 'transparent', border: 'none', color: '#6ee7b7', cursor: 'pointer', fontWeight: 700 }}>
            ✕
          </button>
        </div>
      )}

      {/* Error Alert Banner */}
      {!loading && error && !modalType && (
        <div style={{ background: '#451a1a', border: '1px solid #ef4444', borderRadius: 8, padding: '14px 18px', marginBottom: 20, color: '#fca5a5' }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>Error Fetching Accounting Periods</div>
          <div style={{ fontSize: 13, marginTop: 2 }}>{error}</div>
        </div>
      )}

      {/* Loading Skeleton Grid */}
      {loading && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => (
            <div key={i} style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 10, height: 130, padding: 16, animation: 'pulse 1.5s infinite' }} />
          ))}
        </div>
      )}

      {/* Period Cards Grid */}
      {!loading && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
          {periods.map((p) => {
            const monthName = MONTH_NAMES[p.month - 1] || p.period;
            const isLocked = p.status === 'LOCKED';

            return (
              <div
                key={p.period}
                style={{
                  background: isLocked ? '#1a1f2c' : '#1e293b',
                  border: `1px solid ${isLocked ? '#dc2626' : '#334155'}`,
                  borderRadius: 10,
                  padding: 18,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  boxShadow: isLocked ? '0 4px 12px rgba(220, 38, 38, 0.08)' : 'none',
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                    <div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: '#f8fafc' }}>
                        {monthName} {p.year}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>Period Code: {p.period}</div>
                    </div>

                    <span
                      style={{
                        background: isLocked ? '#451a1a' : '#064e3b',
                        color: isLocked ? '#fca5a5' : '#6ee7b7',
                        border: `1px solid ${isLocked ? '#ef4444' : '#059669'}`,
                        borderRadius: 12,
                        padding: '3px 10px',
                        fontSize: 11,
                        fontWeight: 700,
                        letterSpacing: '0.5px',
                      }}
                    >
                      {p.status}
                    </span>
                  </div>

                  {/* Lock Details / Audit Info */}
                  {isLocked ? (
                    <div style={{ background: '#0f172a', borderRadius: 6, padding: '10px 12px', fontSize: 11, color: '#94a3b8', marginBottom: 14 }}>
                      <div><strong style={{ color: '#cbd5e1' }}>Locked At:</strong> {p.lockedAt ? formatDate(p.lockedAt) : '-'}</div>
                      <div><strong style={{ color: '#cbd5e1' }}>Locked By:</strong> {p.lockedByEmail || p.lockedBy || 'Admin'}</div>
                      {p.lockReason && (
                        <div style={{ marginTop: 4, fontStyle: 'italic', color: '#fca5a5' }}>
                          "{p.lockReason}"
                        </div>
                      )}
                    </div>
                  ) : (
                    <div style={{ background: '#0f172a', borderRadius: 6, padding: '10px 12px', fontSize: 11, color: '#64748b', marginBottom: 14 }}>
                      Open for transaction entry &amp; status modifications.
                      {p.unlockedAt && (
                        <div style={{ marginTop: 4, color: '#94a3b8' }}>
                          Last unlocked on {formatDate(p.unlockedAt)} by {p.unlockedByEmail || 'Admin'}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
                <div>
                  {!isLocked && isRoleAuthorizedToLock && (
                    <button
                      onClick={() => openLockModal(p)}
                      style={btnLockStyle}
                    >
                      Lock Period
                    </button>
                  )}

                  {isLocked && isRoleAuthorizedToUnlock && (
                    <button
                      onClick={() => openUnlockModal(p)}
                      style={btnUnlockStyle}
                    >
                      Unlock Period
                    </button>
                  )}

                  {isLocked && !isRoleAuthorizedToUnlock && (
                    <div style={{ fontSize: 11, color: '#94a3b8', textAlign: 'center', fontStyle: 'italic', padding: 6 }}>
                      Only Admins can unlock period
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lock / Unlock Modal */}
      {modalType && targetPeriod && (
        <div style={modalOverlayStyle}>
          <div style={modalContentStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, color: '#f8fafc', margin: 0 }}>
                {modalType === 'LOCK' ? `Lock Accounting Period (${targetPeriod.period})` : `Unlock Accounting Period (${targetPeriod.period})`}
              </h2>
              <button onClick={closeModal} style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 18 }}>
                ✕
              </button>
            </div>

            {error && (
              <div style={{ background: '#451a1a', border: '1px solid #ef4444', borderRadius: 6, padding: '10px 12px', marginBottom: 14, color: '#fca5a5', fontSize: 12 }}>
                {error}
              </div>
            )}

            <form onSubmit={modalType === 'LOCK' ? handleLockSubmit : handleUnlockSubmit}>
              {modalType === 'LOCK' ? (
                <div style={{ fontSize: 13, color: '#cbd5e1', marginBottom: 16 }}>
                  Locking accounting period <strong style={{ color: '#ef4444' }}>{targetPeriod.period}</strong> will prevent any further backdating, invoice edits, posting, or payment entries for this period.
                </div>
              ) : (
                <div style={{ fontSize: 13, color: '#cbd5e1', marginBottom: 16 }}>
                  Unlocking accounting period <strong style={{ color: '#38bdf8' }}>{targetPeriod.period}</strong> requires an explicit audit reason. All unlock events are permanently recorded in the audit log.
                </div>
              )}

              <div style={{ marginBottom: 20 }}>
                <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', fontWeight: 600, marginBottom: 6 }}>
                  {modalType === 'UNLOCK' ? 'Audit Reason for Unlocking *' : 'Locking Notes / Reason (Optional)'}
                </label>
                <textarea
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={modalType === 'UNLOCK' ? 'Explain why this closed period requires reopening...' : 'e.g. Month-end tax closing complete'}
                  style={textareaStyle}
                  required={modalType === 'UNLOCK'}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                <button type="button" onClick={closeModal} disabled={submitting} style={btnSecondaryStyle}>
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  style={modalType === 'LOCK' ? btnLockSubmitStyle : btnUnlockSubmitStyle}
                >
                  {submitting ? 'Processing...' : modalType === 'LOCK' ? 'Confirm Lock' : 'Confirm Unlock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

const selectStyle: React.CSSProperties = {
  background: '#0f172a',
  border: '1px solid #334155',
  borderRadius: 4,
  padding: '6px 10px',
  color: '#f1f5f9',
  fontSize: 12,
};

const textareaStyle: React.CSSProperties = {
  width: '100%',
  background: '#0f172a',
  border: '1px solid #334155',
  borderRadius: 6,
  padding: '10px 12px',
  color: '#f8fafc',
  fontSize: 13,
  boxSizing: 'border-box',
};

const btnSecondaryStyle: React.CSSProperties = {
  background: '#334155',
  color: '#f8fafc',
  border: 'none',
  borderRadius: 6,
  padding: '8px 14px',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const btnLockStyle: React.CSSProperties = {
  width: '100%',
  background: '#7f1d1d',
  color: '#fca5a5',
  border: '1px solid #dc2626',
  borderRadius: 6,
  padding: '8px 12px',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const btnUnlockStyle: React.CSSProperties = {
  width: '100%',
  background: '#0369a1',
  color: '#7dd3fc',
  border: '1px solid #0284c7',
  borderRadius: 6,
  padding: '8px 12px',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};

const btnLockSubmitStyle: React.CSSProperties = {
  background: '#dc2626',
  color: '#ffffff',
  border: 'none',
  borderRadius: 6,
  padding: '8px 16px',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

const btnUnlockSubmitStyle: React.CSSProperties = {
  background: '#0284c7',
  color: '#ffffff',
  border: 'none',
  borderRadius: 6,
  padding: '8px 16px',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

const modalOverlayStyle: React.CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: 'rgba(15, 23, 42, 0.75)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
  padding: 16,
};

const modalContentStyle: React.CSSProperties = {
  background: '#1e293b',
  border: '1px solid #334155',
  borderRadius: 12,
  padding: 24,
  width: '100%',
  maxWidth: 480,
  boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)',
};
