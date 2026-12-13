import { CheckCircle2, CreditCard, Ticket, X } from 'lucide-react';
import type { BookingDraftPayload } from '../types/transit';

interface BookingCardProps {
  booking: BookingDraftPayload;
  onOpenPayment: (booking: BookingDraftPayload) => void;
  onDismiss?: () => void;
}

function QrPreviewMatrix({ seed }: { seed: string }) {
  const size = 7;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const cells: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const isCorner =
        (x < 2 && y < 2) ||
        (x >= size - 2 && y < 2) ||
        (x < 2 && y >= size - 2);
      const bit = ((hash >> ((x + y * size) % 24)) & 1) === 1;
      if (isCorner || bit) {
        cells.push({ x, y });
      }
    }
  }

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="w-14 h-14 rounded-xl bg-white p-1.5 shrink-0"
      role="img"
      aria-label={`Ticket pass code ${seed}`}
    >
      {cells.map((c) => (
        <rect
          key={`${c.x}-${c.y}`}
          x={c.x}
          y={c.y}
          width={0.9}
          height={0.9}
          rx={0.12}
          fill="#0F172A"
        />
      ))}
    </svg>
  );
}

export function BookingCard({
  booking,
  onOpenPayment,
  onDismiss,
}: BookingCardProps) {
  const isPaid = booking.status === 'paid';
  const displayTitle = booking.title.replace(/\bSingle Ticket\b/gi, 'Ticket');
  const validityText =
    booking.bookingKind === 'monthly_pass'
      ? 'Valid 30 days (Demo)'
      : booking.bookingKind === 'daily_pass'
        ? 'Valid today till midnight (Demo)'
        : `Valid today · ${booking.passengerCount} ${
            booking.passengerCount === 1 ? 'passenger' : 'passengers'
          } (Demo)`;

  return (
    <div
      className={`rounded-3xl bg-[#161B24] border p-4 sm:p-5 space-y-3.5 ${
        isPaid ? 'border-teal-300/30' : 'border-sky-300/25'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
            <span
              className={`font-semibold inline-flex items-center gap-1.5 ${
                isPaid ? 'text-teal-300' : 'text-sky-300'
              }`}
            >
              {isPaid ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Ticket className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isPaid ? 'Issued Ticket / Pass' : 'Pre-Filled Booking'}</span>
            </span>
            {booking.ticketCode && (
              <>
                <span className="text-slate-500" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono-tabular font-semibold text-slate-200">
                  {booking.ticketCode}
                </span>
              </>
            )}
          </div>
          <h3 className="font-display font-semibold text-[15px] text-slate-100 mt-1">
            {displayTitle}
          </h3>
        </div>

        <div className="flex items-start gap-2 shrink-0">
          <span className="font-mono-tabular text-base font-bold text-teal-300">
            ₹{booking.fareInr.toLocaleString('en-IN')}
          </span>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="min-w-[36px] min-h-[36px] -mr-1 -mt-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center shrink-0 transition-colors"
              aria-label={`Dismiss ${displayTitle}`}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
        {booking.routeNumber && (
          <span className="font-mono-tabular text-sky-200 font-medium">
            Bus {booking.routeNumber}
          </span>
        )}
        {booking.originStop && booking.destinationStop && (
          <>
            {booking.routeNumber && <span aria-hidden="true">·</span>}
            <span className="text-slate-200">
              {booking.originStop} → {booking.destinationStop}
            </span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span className="font-mono-tabular">
          {booking.passengerCount}{' '}
          {booking.passengerCount === 1 ? 'passenger' : 'passengers'}
        </span>
        {booking.passengerName && (
          <>
            <span aria-hidden="true">·</span>
            <span>{booking.passengerName}</span>
          </>
        )}
      </div>

      {isPaid ? (
        <div className="pt-2.5 border-t border-white/[0.07] flex items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-medium text-teal-200">
              Paid via {booking.paymentMethod || 'UPI'} · Demo
            </p>
            <p className="text-[11px] text-slate-400">{validityText}</p>
            {booking.kycSource && (
              <p className="text-[11px] text-sky-300 truncate">
                {booking.kycSource === 'digilocker'
                  ? 'DigiLocker Verified'
                  : 'Gallery ID Uploaded'}
                {booking.kycDocIdMasked ? ` · ${booking.kycDocIdMasked}` : ''}
              </p>
            )}
          </div>
          <QrPreviewMatrix seed={booking.ticketCode || booking.id} />
        </div>
      ) : (
        <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-slate-400">
            {booking.bookingKind === 'ticket'
              ? 'Details pre-filled from call (Hackathon Demo)'
              : 'Auto-fill ID via DigiLocker or Gallery on Pay'}
          </span>
          <button
            type="button"
            onClick={() => onOpenPayment(booking)}
            className="min-h-[44px] px-4 py-2 rounded-2xl bg-teal-400 hover:bg-teal-300 text-slate-950 font-semibold text-xs inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <CreditCard className="w-4 h-4 shrink-0" />
            <span>Proceed to Pay ₹{booking.fareInr.toLocaleString('en-IN')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
