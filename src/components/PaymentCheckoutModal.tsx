import { useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, Loader2, ShieldCheck, X } from 'lucide-react';
import type { BookingDraftPayload } from '../types/transit';

interface PaymentCheckoutModalProps {
  booking: BookingDraftPayload | null;
  onClose: () => void;
  onConfirmPayment: (
    bookingId: string,
    updates: {
      passengerCount: number;
      passengerName?: string;
      passengerPhone?: string;
      fareInr: number;
      paymentMethod: 'UPI' | 'Card';
    }
  ) => void;
}

export function PaymentCheckoutModal({
  booking,
  onClose,
  onConfirmPayment,
}: PaymentCheckoutModalProps) {
  const [passengerCount, setPassengerCount] = useState(1);
  const [passengerName, setPassengerName] = useState('');
  const [passengerPhone, setPassengerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'Card'>('UPI');
  const [isPaying, setIsPaying] = useState(false);

  useEffect(() => {
    if (!booking) return;
    setPassengerCount(booking.passengerCount);
    setPassengerName(booking.passengerName || '');
    setPassengerPhone(booking.passengerPhone || '');
    setPaymentMethod('UPI');
    setIsPaying(false);
  }, [booking]);

  useEffect(() => {
    if (!booking) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [booking, onClose]);

  if (!booking) return null;

  const baseUnitFare = Math.max(
    1,
    Math.round(booking.fareInr / Math.max(1, booking.passengerCount))
  );
  const totalFare =
    booking.bookingKind === 'ticket'
      ? baseUnitFare * passengerCount
      : booking.fareInr;

  const handlePaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPaying) return;
    setIsPaying(true);
    window.setTimeout(() => {
      onConfirmPayment(booking.id, {
        passengerCount:
          booking.bookingKind === 'ticket' ? passengerCount : 1,
        passengerName: passengerName.trim() || undefined,
        passengerPhone: passengerPhone.trim() || undefined,
        fareInr: totalFare,
        paymentMethod,
      });
      setIsPaying(false);
    }, 550);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="Pre-filled BMTC online payment"
    >
      <button
        type="button"
        onClick={onClose}
        className="fixed inset-0 bg-black/70 backdrop-blur-sm transition-opacity"
        aria-label="Close payment checkout"
      />

      <div className="relative z-10 w-full max-w-md bg-[#161C26] border-t sm:border border-white/10 rounded-t-3xl sm:rounded-3xl p-5 pb-7 sm:p-6 max-h-[88dvh] overflow-y-auto call-scroll shadow-2xl space-y-4">
        <div
          className="w-10 h-1 rounded-full bg-white/15 mx-auto sm:hidden"
          aria-hidden="true"
        />

        <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/[0.08]">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-teal-300 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>BMTC Quick Pay · Hackathon Demo</span>
            </p>
            <h3 className="font-display font-semibold text-base text-slate-50 mt-0.5 truncate">
              {booking.title}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white flex items-center justify-center shrink-0 transition-colors"
            aria-label="Close payment checkout"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pre-filled Trip / Pass Summary */}
        <div className="rounded-2xl bg-[#1D2430] border border-white/[0.07] p-3.5 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Summary</span>
            <span className="font-mono-tabular font-semibold text-teal-300 text-sm">
              ₹{totalFare.toLocaleString('en-IN')}
            </span>
          </div>
          {booking.routeNumber && (
            <p className="text-slate-200 font-medium">
              Bus {booking.routeNumber}
            </p>
          )}
          {booking.originStop && booking.destinationStop && (
            <p className="text-slate-300">
              {booking.originStop} → {booking.destinationStop}
            </p>
          )}
          <p className="text-[11px] text-slate-400">
            Pre-filled automatically from your voice call. No real charge is made.
          </p>
        </div>

        <form onSubmit={handlePaySubmit} className="space-y-3.5">
          {booking.bookingKind === 'ticket' && (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#11161F] border border-white/[0.07] px-3.5 py-2.5">
              <span className="text-xs font-medium text-slate-200">
                Passengers
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPassengerCount((c) => Math.max(1, c - 1))}
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[#1D2430] hover:bg-[#252E3E] text-slate-100 font-semibold text-sm flex items-center justify-center transition-colors"
                  aria-label="Decrease passengers"
                >
                  -
                </button>
                <span className="font-mono-tabular text-sm font-semibold text-slate-100 w-6 text-center">
                  {passengerCount}
                </span>
                <button
                  type="button"
                  onClick={() => setPassengerCount((c) => Math.min(8, c + 1))}
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[#1D2430] hover:bg-[#252E3E] text-slate-100 font-semibold text-sm flex items-center justify-center transition-colors"
                  aria-label="Increase passengers"
                >
                  +
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">
                Rider Name (optional)
              </span>
              <input
                type="text"
                value={passengerName}
                onChange={(e) => setPassengerName(e.target.value)}
                placeholder="e.g. Ananya"
                className="w-full min-h-[44px] rounded-xl bg-[#11161F] border border-white/10 px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">
                Mobile (optional)
              </span>
              <input
                type="tel"
                value={passengerPhone}
                onChange={(e) => setPassengerPhone(e.target.value)}
                placeholder="98XXXXXXXX"
                className="w-full min-h-[44px] rounded-xl bg-[#11161F] border border-white/10 px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-slate-400 block">
              Payment Method (Demo)
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(['UPI', 'Card'] as const).map((method) => {
                const active = paymentMethod === method;
                return (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-sky-400/15 border-sky-300/40 text-sky-100'
                        : 'bg-[#11161F] border-white/[0.08] text-slate-300 hover:bg-[#1D2430]'
                    }`}
                  >
                    {active && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                    )}
                    <span>
                      {method === 'UPI' ? 'UPI / QR App' : 'Debit / Credit Card'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={isPaying}
            className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-teal-400 hover:bg-teal-300 disabled:opacity-70 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            {isPaying ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Confirming Demo Payment...</span>
              </>
            ) : (
              <>
                <CreditCard className="w-4 h-4 shrink-0" />
                <span>Pay ₹{totalFare.toLocaleString('en-IN')} (Demo)</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
