import { X } from 'lucide-react';
import type { FareComparison } from '../types/transit';

interface PassComparisonCardProps {
  routeNumber: string;
  fare: FareComparison;
  onDismiss: () => void;
}

export function PassComparisonCard({
  routeNumber,
  fare,
  onDismiss,
}: PassComparisonCardProps) {
  return (
    <div className="rounded-3xl bg-[#161B24] border border-sky-300/20 p-4 sm:p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-display text-sm font-semibold text-sky-200 truncate">
            Pass vs Ticket · {routeNumber}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {fare.tierLabel} · {fare.fareSource}
          </p>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="min-w-[40px] min-h-[40px] -mr-1 -mt-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center shrink-0 transition-colors"
          aria-label="Close pass comparison"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-2xl bg-[#1D2430] border border-white/[0.06] px-3 py-2.5">
          <span className="block text-[11px] text-slate-400">Single / 2x</span>
          <span className="font-mono-tabular font-semibold text-slate-100 mt-0.5 block">
            ₹{fare.singleTicketInr} / ₹{fare.roundTripInr}
          </span>
        </div>

        <div className="rounded-2xl bg-[#1D2430] border border-white/[0.06] px-3 py-2.5">
          <span className="block text-[11px] text-slate-400 truncate">
            {fare.dailyPassLabel || 'Daily Pass'}
          </span>
          <span className="font-mono-tabular font-semibold text-slate-100 mt-0.5 block">
            {fare.dailyPassInr !== null ? `₹${fare.dailyPassInr}` : 'N/A'}
          </span>
        </div>

        <div className="rounded-2xl bg-[#1D2430] border border-white/[0.06] px-3 py-2.5">
          <span className="block text-[11px] text-slate-400 truncate">
            {fare.monthlyPassLabel}
          </span>
          <span className="font-mono-tabular font-semibold text-slate-100 mt-0.5 block">
            ₹{fare.monthlyPassInr.toLocaleString('en-IN')}
          </span>
        </div>
      </div>

      <p className="text-xs text-teal-300/90 leading-relaxed">
        {fare.recommendation}
      </p>
    </div>
  );
}
