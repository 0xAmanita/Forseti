import { useEffect, useRef, useState } from 'react';
import Button from './Button';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  hideCancel?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  busy?: boolean;
  onConfirm: (reason?: string) => void;
  onClose: () => void;
}

const overlayStyle =
  'fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-[100] p-4';
const panelStyle =
  'bg-slate-900 border border-slate-700 rounded-lg w-full max-w-md shadow-2xl';

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger = false,
  hideCancel = false,
  requireReason = false,
  reasonLabel = 'Reason',
  reasonPlaceholder = '',
  busy = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const reasonRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setReason('');
      return;
    }
    if (requireReason) {
      const t = setTimeout(() => reasonRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
  }, [open, requireReason]);

  useEffect(() => {
    if (!open || busy) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    onConfirm(requireReason ? reason.trim() : undefined);
  };

  return (
    <div className={overlayStyle} onClick={() => !busy && onClose()}>
      <div className={panelStyle} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <form onSubmit={handleSubmit}>
          <div className="px-6 pt-5 pb-4">
            <h3 className={`m-0 mb-2 text-base font-semibold ${danger ? 'text-red-400' : 'text-white'}`}>
              {title}
            </h3>
            <div className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">{message}</div>
          </div>

          {requireReason && (
            <div className="px-6 pb-4">
              <label className="block mb-1.5 text-xs text-slate-400" htmlFor="confirm-reason">
                {reasonLabel}
              </label>
              <input
                id="confirm-reason"
                ref={reasonRef}
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={reasonPlaceholder}
                disabled={busy}
                maxLength={500}
                className="w-full px-3 py-2 text-sm rounded-md bg-slate-950 border border-slate-700 text-white placeholder-slate-500 outline-none focus:border-blue-500 disabled:opacity-60"
              />
              <p className="mt-1 text-[11px] text-slate-500">{reason.length}/500</p>
            </div>
          )}

          <div className="flex justify-end gap-2 px-6 pb-5">
            {!hideCancel && (
              <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>
                {cancelLabel}
              </Button>
            )}
            <Button variant={danger ? 'danger' : 'success'} size="sm" type="submit" disabled={busy || (requireReason && !reason.trim())}>
              {busy ? 'Please wait...' : confirmLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}