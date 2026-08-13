import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../services/api';
import Button from '../components/Button';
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
    <div className="max-w-[1200px] mx-auto px-4 py-6">
      {/* Header Controls */}
      <div className="flex justify-between items-center mb-6 flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-50 m-0">
            Accounting Period Locking Management
          </h1>
          <p className="text-[13px] text-slate-400 mt-1">
            EOPT Act anti-backdating period lock controls &amp; statutory compliance audit trail
          </p>
        </div>

        {/* Year Selector Bar */}
        <div className="flex gap-3 items-center">
          <div className="flex items-center gap-2 bg-slate-900 px-3 py-1.5 rounded-md border border-slate-700">
            <span className="text-xs text-slate-400 font-semibold">Calendar Year:</span>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className={selectStyle}
            >
              {[currentYear - 2, currentYear - 1, currentYear, currentYear + 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <Button variant="secondary" onClick={fetchPeriods} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </Button>
        </div>
      </div>

      {/* Action Notification Banner */}
      {actionSuccess && (
        <div className="bg-emerald-900 border border-emerald-600 rounded-lg px-4 py-3 mb-5 text-emerald-300 flex justify-between items-center">
          <span>{actionSuccess}</span>
          <button onClick={() => setActionSuccess(null)} className="bg-transparent border-none text-emerald-300 cursor-pointer font-bold">
            ✕
          </button>
        </div>
      )}

      {/* Error Alert Banner */}
      {!loading && error && !modalType && (
        <div className="bg-[#451a1a] border border-red-500 rounded-lg px-[18px] py-3.5 mb-5 text-red-300">
          <div className="font-bold text-sm">Error Fetching Accounting Periods</div>
          <div className="text-[13px] mt-0.5">{error}</div>
        </div>
      )}

      {/* Loading Skeleton Grid */}
      {loading && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => (
            <div key={i} className="bg-slate-900 border border-slate-700 rounded-[10px] h-[130px] p-4 animate-pulse" />
          ))}
        </div>
      )}

      {/* Period Cards Grid */}
      {!loading && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
          {periods.map((p) => {
            const monthName = MONTH_NAMES[p.month - 1] || p.period;
            const isLocked = p.status === 'LOCKED';

            return (
              <div
                key={p.period}
                className={`rounded-[10px] p-[18px] flex flex-col justify-between ${isLocked ? 'bg-[#1a1f2c] border border-red-600 shadow-[0_4px_12px_rgba(220,38,38,0.08)]' : 'bg-slate-900 border border-slate-700'}`}
              >
                <div>
                  <div className="flex justify-between items-center mb-2.5">
                    <div>
                      <div className="text-base font-bold text-slate-50">
                        {monthName} {p.year}
                      </div>
                      <div className="text-[11px] text-slate-500">Period Code: {p.period}</div>
                    </div>

                    <span
                      className={`rounded-xl px-2.5 py-[3px] text-[11px] font-bold tracking-[0.5px] ${isLocked ? 'bg-[#451a1a] text-red-300 border border-red-500' : 'bg-emerald-900 text-emerald-300 border border-emerald-600'}`}
                    >
                      {p.status}
                    </span>
                  </div>

                  {/* Lock Details / Audit Info */}
                  {isLocked ? (
                    <div className="bg-slate-950 rounded-md px-3 py-2.5 text-[11px] text-slate-400 mb-3.5">
                      <div><strong className="text-slate-300">Locked At:</strong> {p.lockedAt ? formatDate(p.lockedAt) : '-'}</div>
                      <div><strong className="text-slate-300">Locked By:</strong> {p.lockedByEmail || p.lockedBy || 'Admin'}</div>
                      {p.lockReason && (
                        <div className="mt-1 italic text-red-300">
                          "{p.lockReason}"
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="bg-slate-950 rounded-md px-3 py-2.5 text-[11px] text-slate-500 mb-3.5">
                      Open for transaction entry &amp; status modifications.
                      {p.unlockedAt && (
                        <div className="mt-1 text-slate-400">
                          Last unlocked on {formatDate(p.unlockedAt)} by {p.unlockedByEmail || 'Admin'}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
                <div>
                  {!isLocked && isRoleAuthorizedToLock && (
                    <Button
                      variant="danger"
                      onClick={() => openLockModal(p)}
                      className="w-full"
                    >
                      Lock Period
                    </Button>
                  )}

                  {isLocked && isRoleAuthorizedToUnlock && (
                    <Button
                      variant="secondary"
                      onClick={() => openUnlockModal(p)}
                      className="w-full"
                    >
                      Unlock Period
                    </Button>
                  )}

                  {isLocked && !isRoleAuthorizedToUnlock && (
                    <div className="text-[11px] text-slate-400 text-center italic p-1.5">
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
        <div className={modalOverlayStyle}>
          <div className={modalContentStyle}>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold text-slate-50 m-0">
                {modalType === 'LOCK' ? `Lock Accounting Period (${targetPeriod.period})` : `Unlock Accounting Period (${targetPeriod.period})`}
              </h2>
              <button onClick={closeModal} className="bg-transparent border-none text-slate-400 cursor-pointer text-lg">
                ✕
              </button>
            </div>

            {error && (
              <div className="bg-[#451a1a] border border-red-500 rounded-md px-3 py-2.5 mb-3.5 text-red-300 text-xs">
                {error}
              </div>
            )}

            <form onSubmit={modalType === 'LOCK' ? handleLockSubmit : handleUnlockSubmit}>
              {modalType === 'LOCK' ? (
                <div className="text-[13px] text-slate-300 mb-4">
                  Locking accounting period <strong className="text-red-500">{targetPeriod.period}</strong> will prevent any further backdating, invoice edits, posting, or payment entries for this period.
                </div>
              ) : (
                <div className="text-[13px] text-slate-300 mb-4">
                  Unlocking accounting period <strong className="text-sky-400">{targetPeriod.period}</strong> requires an explicit audit reason. All unlock events are permanently recorded in the audit log.
                </div>
              )}

              <div className="mb-5">
                <label className="block text-xs text-slate-400 font-semibold mb-1.5">
                  {modalType === 'UNLOCK' ? 'Audit Reason for Unlocking *' : 'Locking Notes / Reason (Optional)'}
                </label>
                <textarea
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={modalType === 'UNLOCK' ? 'Explain why this closed period requires reopening...' : 'e.g. Month-end tax closing complete'}
                  className={textareaStyle}
                  required={modalType === 'UNLOCK'}
                />
              </div>

              <div className="flex justify-end gap-3">
                <Button variant="secondary" type="button" onClick={closeModal} disabled={submitting}>
                  Cancel
                </Button>
                <Button
                  variant={modalType === 'LOCK' ? 'danger' : 'primary'}
                  type="submit"
                  disabled={submitting}
                >
                  {submitting ? 'Processing...' : modalType === 'LOCK' ? 'Confirm Lock' : 'Confirm Unlock'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

const selectStyle = 'bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-100 text-xs';

const textareaStyle = 'w-full bg-slate-950 border border-slate-700 rounded-md px-3 py-2.5 text-slate-50 text-[13px] box-border';

const modalOverlayStyle = 'fixed inset-0 bg-slate-950/75 flex items-center justify-center z-[1000] p-4';

const modalContentStyle = 'bg-slate-900 border border-slate-700 rounded-xl p-6 w-full max-w-[480px] shadow-[0_20px_25px_-5px_rgba(0,0,0,0.5)]';
