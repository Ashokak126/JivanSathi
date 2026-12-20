import React, { useState } from 'react';
import { Flag, Loader2, X } from 'lucide-react';
import { submitReport } from '../services/socialService';
import { LIMITS } from '../types/models';

interface ReportModalProps {
  reporterId: string;
  targetType: 'user' | 'post' | 'comment' | 'message';
  targetId: string;
  targetOwnerId: string;
  targetLabel: string;
  onClose: () => void;
}

const PRESET_REASONS = [
  'Spam or misleading content',
  'Harassment or hate speech',
  'Impersonation or fake account',
  'Inappropriate or unsafe media',
];

export const ReportModal: React.FC<ReportModalProps> = ({
  reporterId,
  targetType,
  targetId,
  targetOwnerId,
  targetLabel,
  onClose,
}) => {
  const [reason, setReason] = useState(PRESET_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalReason = customReason.trim() || reason;
    if (finalReason.length < 3) {
      setError('Please describe why you are reporting this.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await submitReport({
        reporterId,
        targetType,
        targetId,
        targetOwnerId,
        reason: finalReason,
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Flag className="h-4 w-4 text-rose-500" />
            <h3 className="font-display text-base font-bold">Report {targetLabel}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
            aria-label="Close report modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {done ? (
          <div className="py-4 text-center space-y-3">
            <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              Report submitted
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Thank you for helping keep JivanSathi safe. You can also block this user from their profile.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-xl brand-gradient text-sm font-semibold text-white"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <p className="text-xs text-rose-500">{error}</p>}
            <div className="space-y-2">
              {PRESET_REASONS.map((preset) => (
                <label
                  key={preset}
                  className={`flex items-center gap-3 rounded-xl border p-3 text-xs font-medium cursor-pointer transition-colors ${
                    reason === preset && !customReason
                      ? 'border-violet-500 bg-violet-500/10'
                      : 'border-slate-200 dark:border-white/10'
                  }`}
                >
                  <input
                    type="radio"
                    name="reportReason"
                    checked={reason === preset}
                    onChange={() => setReason(preset)}
                    className="accent-violet-600"
                  />
                  <span>{preset}</span>
                </label>
              ))}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Additional details (optional)
              </label>
              <textarea
                rows={2}
                maxLength={LIMITS.REPORT_MAX}
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Provide more context..."
                className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 p-3 text-xs outline-none focus:border-violet-500 resize-none"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-sm font-semibold text-white inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Submit Report</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
