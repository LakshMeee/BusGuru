import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  PhoneCall,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { SupportTicketRecord } from '../types/transit';

interface SupportTicketCardProps {
  ticket: SupportTicketRecord;
  onDismiss?: () => void;
}

function computeStage(createdAt: number): 1 | 2 | 3 {
  const ageMs = Date.now() - createdAt;
  if (ageMs >= 6000) return 3;
  if (ageMs >= 2000) return 2;
  return 1;
}

export function SupportTicketCard({
  ticket,
  onDismiss,
}: SupportTicketCardProps) {
  const [stage, setStage] = useState<1 | 2 | 3>(() =>
    computeStage(ticket.createdAt)
  );

  useEffect(() => {
    const current = computeStage(ticket.createdAt);
    setStage(current);
    if (current === 3) return;

    const timer = window.setInterval(() => {
      const next = computeStage(ticket.createdAt);
      setStage(next);
      if (next === 3) {
        window.clearInterval(timer);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [ticket.createdAt]);

  const categoryLabel =
    ticket.category === 'emergency_harassment'
      ? 'Emergency & Harassment'
      : ticket.category === 'staff_driving'
        ? 'Staff Behavior & Driving'
        : 'Ticketing & Service';

  const steps = ticket.isEmergency
    ? [
        'Priority alert logged',
        'Dispatched to BMTC Control Room',
        'Active route safety monitoring',
      ]
    : [
        'Complaint registered',
        'Routed to BMTC Grievance Cell',
        'Depot supervisor review queued',
      ];

  return (
    <div
      className={`rounded-3xl bg-[#161B24] border p-4 sm:p-5 space-y-3.5 ${
        ticket.isEmergency ? 'border-rose-400/35' : 'border-amber-300/25'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            <span
              className={`font-semibold inline-flex items-center gap-1.5 ${
                ticket.isEmergency ? 'text-rose-300' : 'text-amber-300'
              }`}
            >
              {ticket.isEmergency ? (
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{categoryLabel}</span>
            </span>
            <span className="text-slate-500" aria-hidden="true">
              ·
            </span>
            <span className="font-mono-tabular font-semibold text-slate-200">
              {ticket.referenceId}
            </span>
          </div>
          <h3 className="font-display font-semibold text-[15px] text-slate-100 mt-1">
            {ticket.issueTitle}
          </h3>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="min-w-[40px] min-h-[40px] -mr-1 -mt-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center shrink-0 transition-colors"
            aria-label={`Dismiss ${ticket.referenceId}`}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {ticket.safetyGuidance && (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-400/25 px-3.5 py-2.5 text-xs text-rose-100 leading-relaxed">
          {ticket.safetyGuidance}
        </div>
      )}

      <p className="text-xs text-slate-300 leading-relaxed">{ticket.summary}</p>

      {(ticket.routeNumber || ticket.busRegNumber || ticket.locationStop) && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400 pt-0.5">
          {ticket.routeNumber && (
            <span className="font-mono-tabular text-sky-200 font-medium">
              Bus {ticket.routeNumber}
            </span>
          )}
          {ticket.busRegNumber && (
            <>
              {ticket.routeNumber && <span aria-hidden="true">·</span>}
              <span className="font-mono-tabular text-slate-200">
                {ticket.busRegNumber}
              </span>
            </>
          )}
          {ticket.locationStop && (
            <>
              {(ticket.routeNumber || ticket.busRegNumber) && (
                <span aria-hidden="true">·</span>
              )}
              <span>Near {ticket.locationStop}</span>
            </>
          )}
        </div>
      )}

      {/* Live Progress Stages */}
      <div className="pt-2.5 border-t border-white/[0.07] space-y-2">
        <p className="text-[11px] font-medium text-slate-400">
          Live ticket progress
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
                        ? ticket.isEmergency
                          ? 'text-rose-300'
                          : 'text-sky-300'
                        : 'text-slate-600'
                  }`}
                />
                <span
                  className={
                    isDone || isActive ? 'text-slate-100' : 'text-slate-500'
                  }
                >
                  {label}
                  {isActive ? ' (In progress)' : ''}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Emergency Helplines + Portal Tracking */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {ticket.isEmergency && (
          <>
            <a
              href="tel:112"
              className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5 shrink-0" />
              Call 112
            </a>
            <a
              href="tel:1091"
              className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#1D2430] hover:bg-[#252E3E] border border-rose-300/30 text-rose-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5 shrink-0" />
              Women 1091
            </a>
          </>
        )}

        <a
          href="tel:08022483777"
          className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#1D2430] hover:bg-[#252E3E] border border-white/[0.08] text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <PhoneCall className="w-3.5 h-3.5 shrink-0 text-sky-300" />
          BMTC Helpline
        </a>

        <a
          href={ticket.portalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#1D2430] hover:bg-[#252E3E] border border-white/[0.08] text-sky-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <span>BMTC Complaint Portal</span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
        </a>
      </div>
    </div>
  );
}
