import { useEffect, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  ExternalLink,
  PhoneCall,
  X,
} from 'lucide-react';
import type { LostFoundRecord } from '../types/transit';

interface LostFoundCardProps {
  report: LostFoundRecord;
  onDismiss?: () => void;
}

function computeDepotStage(createdAt: number): 1 | 2 | 3 {
  const ageMs = Date.now() - createdAt;
  if (ageMs >= 6000) return 3;
  if (ageMs >= 2000) return 2;
  return 1;
}

export function LostFoundCard({ report, onDismiss }: LostFoundCardProps) {
  const [stage, setStage] = useState<1 | 2 | 3>(() =>
    computeDepotStage(report.createdAt)
  );

  useEffect(() => {
    const current = computeDepotStage(report.createdAt);
    setStage(current);
    if (current === 3) return;

    const timer = window.setInterval(() => {
      const next = computeDepotStage(report.createdAt);
      setStage(next);
      if (next === 3) {
        window.clearInterval(timer);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [report.createdAt]);

  const steps = [
    'Lost item logged',
    `Alerted ${report.depotName}`,
    'Conductor unclaimed-item check queued',
  ];

  return (
    <div className="rounded-3xl bg-[#161B24] border border-sky-300/20 p-4 sm:p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            <span className="font-semibold text-sky-300 inline-flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5 shrink-0" />
              <span>Lost & Found</span>
            </span>
            <span className="text-slate-500" aria-hidden="true">
              ·
            </span>
            <span className="font-mono-tabular font-semibold text-slate-200">
              {report.referenceId}
            </span>
          </div>
          <h3 className="font-display font-semibold text-[15px] text-slate-100 mt-1">
            {report.itemDescription}
          </h3>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="min-w-[40px] min-h-[40px] -mr-1 -mt-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center shrink-0 transition-colors"
            aria-label={`Dismiss ${report.referenceId}`}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
        {report.routeNumber && (
          <span className="font-mono-tabular text-sky-200 font-medium">
            Bus {report.routeNumber}
          </span>
        )}
        {report.busRegNumber && (
          <>
            {report.routeNumber && <span aria-hidden="true">·</span>}
            <span className="font-mono-tabular text-slate-200">
              {report.busRegNumber}
            </span>
          </>
        )}
        {(report.boardingStop || report.alightingStop) && (
          <>
            {(report.routeNumber || report.busRegNumber) && (
              <span aria-hidden="true">·</span>
            )}
            <span>
              {report.boardingStop || 'Boarding stop'}
              {report.alightingStop ? ` → ${report.alightingStop}` : ''}
            </span>
          </>
        )}
      </div>

      {/* Live Depot Coordination Progress */}
      <div className="pt-2.5 border-t border-white/[0.07] space-y-2">
        <p className="text-[11px] font-medium text-slate-400">
          Depot coordination
        </p>
        <div className="space-y-1.5">
          {steps.map((label, idx) => {
            const stepNum = (idx + 1) as 1 | 2 | 3;
            const isDone = stage > stepNum || (stage === 3 && stepNum === 3);
            const isActive = stage === stepNum && stepNum < 3;
            return (
              <div
                key={label}
                className="flex items-center gap-2 text-xs leading-snug"
              >
                <CheckCircle2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isDone
                      ? 'text-teal-300'
                      : isActive
                        ? 'text-sky-300'
                        : 'text-slate-600'
                  }`}
                />
                <span
                  className={
                    isDone || isActive ? 'text-slate-100' : 'text-slate-500'
                  }
                >
                  {label}
                  {isActive ? ' (Checking)' : ''}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <a
          href="tel:08022483777"
          className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#1D2430] hover:bg-[#252E3E] border border-white/[0.08] text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <PhoneCall className="w-3.5 h-3.5 shrink-0 text-sky-300" />
          BMTC Helpline
        </a>

        <a
          href={report.portalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#1D2430] hover:bg-[#252E3E] border border-white/[0.08] text-sky-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <span>BMTC Lost & Found Portal</span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
        </a>
      </div>
    </div>
  );
}
