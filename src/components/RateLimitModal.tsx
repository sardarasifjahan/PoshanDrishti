import { AlertTriangle, Cpu, Layers, X } from 'lucide-react';
import type { DetectionEngine } from '../types/poshan';

interface RateLimitModalProps {
  open: boolean;
  message: string;
  currentEngine: DetectionEngine;
  onSwitchEngine: (engine: DetectionEngine) => void;
  onOpenTraining: () => void;
  onClose: () => void;
}

export function RateLimitModal({
  open,
  message,
  currentEngine,
  onSwitchEngine,
  onOpenTraining,
  onClose,
}: RateLimitModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rate-limit-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-md bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-amber-700" />
            </div>
            <div>
              <h2 id="rate-limit-title" className="text-sm font-semibold text-slate-900">
                Cloud API Rate Limit Reached
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Current mode: {currentEngine === 'parallel' ? 'Parallel (Both)' : 'Gemini Cloud'}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close popup"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-700 leading-relaxed">{message}</p>

          <div className="p-3 rounded-md bg-teal-50/70 border border-teal-200 text-xs text-teal-950 space-y-1">
            <div className="font-semibold">Keep running free with zero API limit</div>
            <p className="text-[11px] text-teal-900/80 leading-snug">
              Switch to the Local Free Engine to run student face recognition and custom meal plate classification directly in your browser — unlimited scans, even offline.
            </p>
          </div>

          <p className="text-[11px] text-slate-500 leading-snug">
            To increase cloud quota instead, select a billing-enabled API key in{' '}
            <strong className="font-medium text-slate-700">Settings &gt; Secrets</strong>.
          </p>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenTraining();
            }}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            Open Training
          </button>
          {currentEngine !== 'parallel' && (
            <button
              type="button"
              onClick={() => {
                onSwitchEngine('parallel');
                onClose();
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              Use Parallel
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onSwitchEngine('local');
              onClose();
            }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer whitespace-nowrap"
          >
            <Cpu className="w-3.5 h-3.5" />
            Switch to Local Free
          </button>
        </div>
      </div>
    </div>
  );
}
