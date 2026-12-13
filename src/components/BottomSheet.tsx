import { useEffect } from 'react';
import { X } from 'lucide-react';

export interface BusSheetPill {
  key: string;
  routeNumber: string;
  etaText?: string;
}

export interface BusSheetPayload {
  title: string;
  subtitle?: string;
  pills: BusSheetPill[];
}

interface BottomSheetProps {
  sheet: BusSheetPayload | null;
  onClose: () => void;
}

export function BottomSheet({ sheet, onClose }: BottomSheetProps) {
  useEffect(() => {
    if (!sheet) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sheet, onClose]);

  if (!sheet) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={sheet.title}
    >
      <button
        type="button"
        onClick={onClose}
        className="fixed inset-0 bg-black/65 backdrop-blur-sm transition-opacity"
        aria-label="Close bus list"
      />

      <div className="relative z-10 w-full max-w-md bg-[#161C26] border-t sm:border border-white/10 rounded-t-3xl sm:rounded-3xl p-5 pb-7 sm:p-6 max-h-[78dvh] flex flex-col shadow-2xl">
        <div
          className="w-10 h-1 rounded-full bg-white/15 mx-auto mb-4 sm:hidden shrink-0"
          aria-hidden="true"
        />

        <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-white/[0.08] shrink-0">
          <div className="min-w-0">
            <h3 className="font-display font-semibold text-base text-slate-100 truncate">
              {sheet.title}
            </h3>
            {sheet.subtitle && (
              <p className="text-xs text-slate-400 mt-0.5 truncate">
                {sheet.subtitle}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center transition-colors shrink-0"
            aria-label="Close bus list"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto call-scroll divide-y divide-white/[0.07] min-h-0">
          {sheet.pills.map((pill, idx) => (
            <div
              key={pill.key}
              className="py-3.5 px-1 flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`font-display font-semibold text-[15px] whitespace-nowrap ${
                    idx === 0 ? 'text-sky-200' : 'text-slate-100'
                  }`}
                >
                  {pill.routeNumber}
                </span>
                {idx === 0 && (
                  <>
                    <span className="text-slate-500" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs font-medium text-teal-300 whitespace-nowrap">
                      Recommended
                    </span>
                  </>
                )}
              </div>

              <span
                className={`font-mono-tabular text-xs font-medium whitespace-nowrap shrink-0 ${
                  idx === 0 ? 'text-teal-300' : 'text-slate-300'
                }`}
              >
                {pill.etaText || 'Scheduled'}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
