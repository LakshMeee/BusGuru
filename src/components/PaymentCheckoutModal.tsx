import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  FileCheck2,
  ImagePlus,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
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
      kycSource?: 'digilocker' | 'gallery';
      kycDocType?: string;
      kycDocIdMasked?: string;
      fareInr: number;
      paymentMethod: 'UPI' | 'Card';
    }
  ) => void;
}

function inferNameFromFilename(filename: string): string {
  const stem = filename
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b(aadhaar|aadhar|pan|id|card|front|back|scan|img|photo|doc|pass)\b/gi, '')
    .replace(/[^a-zA-Z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (stem.length >= 3) {
    return stem
      .split(' ')
      .slice(0, 3)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }
  return 'Lakshmi T V';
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
  const [kycSource, setKycSource] = useState<'digilocker' | 'gallery' | undefined>(
    undefined
  );
  const [kycDocType, setKycDocType] = useState<string | undefined>(undefined);
  const [kycDocIdMasked, setKycDocIdMasked] = useState<string | undefined>(
    undefined
  );
  const [kycPreviewUrl, setKycPreviewUrl] = useState<string | null>(null);
  const [kycFetching, setKycFetching] = useState<'digilocker' | 'gallery' | null>(
    null
  );
  const [isPaying, setIsPaying] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!booking) return;
    setPassengerCount(booking.passengerCount);
    setPassengerName(booking.passengerName || '');
    setPassengerPhone(booking.passengerPhone || '');
    setPaymentMethod('UPI');
    setKycSource(booking.kycSource);
    setKycDocType(booking.kycDocType);
    setKycDocIdMasked(booking.kycDocIdMasked);
    setKycPreviewUrl(null);
    setKycFetching(null);
    setIsPaying(false);
  }, [booking]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!booking) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [booking, onClose]);

  if (!booking) return null;

  const isPass = booking.bookingKind !== 'ticket';
  const baseUnitFare = Math.max(
    1,
    Math.round(booking.fareInr / Math.max(1, booking.passengerCount))
  );
  const displayTitle = booking.title.replace(/\bSingle Ticket\b/gi, 'Ticket');
  const totalFare =
    booking.bookingKind === 'ticket'
      ? baseUnitFare * passengerCount
      : booking.fareInr;

  const handleFetchDigiLocker = () => {
    if (kycFetching) return;
    setKycFetching('digilocker');
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setPassengerName((prev) => prev.trim() || 'Lakshmi T V');
      setPassengerPhone((prev) => prev.trim() || '98450 24710');
      setKycSource('digilocker');
      setKycDocType('Aadhaar Card · DigiLocker');
      setKycDocIdMasked('XXXX-XXXX-4821');
      setKycPreviewUrl(null);
      setKycFetching(null);
    }, 450);
  };

  const applyGallerySimulation = (fileName: string, previewDataUrl: string | null) => {
    setKycFetching('gallery');
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setPassengerName((prev) => prev.trim() || inferNameFromFilename(fileName));
      setPassengerPhone((prev) => prev.trim() || '98450 24710');
      setKycSource('gallery');
      setKycDocType('Uploaded Photo ID (OCR Demo)');
      setKycDocIdMasked(
        fileName.length > 26 ? `${fileName.slice(0, 23)}...` : fileName
      );
      setKycPreviewUrl(previewDataUrl);
      setKycFetching(null);
    }, 450);
  };

  const handleGalleryFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : null;
        applyGallerySimulation(file.name, result);
      };
      reader.onerror = () => {
        applyGallerySimulation(file.name, null);
      };
      reader.readAsDataURL(file);
    } else {
      applyGallerySimulation(file.name, null);
    }
  };

  const handleClearKyc = () => {
    setKycSource(undefined);
    setKycDocType(undefined);
    setKycDocIdMasked(undefined);
    setKycPreviewUrl(null);
  };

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
        kycSource,
        kycDocType,
        kycDocIdMasked,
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
              {displayTitle}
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
          {booking.bookingKind === 'ticket' ? (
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
          ) : (
            <div className="rounded-2xl bg-[#11161F] border border-sky-300/20 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100">
                  Pass ID Auto-Fill (Demo)
                </span>
                {kycSource && (
                  <button
                    type="button"
                    onClick={handleClearKyc}
                    className="text-[11px] font-medium text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    Clear ID
                  </button>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf"
                onChange={handleGalleryFileChange}
                className="hidden"
              />

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={Boolean(kycFetching)}
                  onClick={handleFetchDigiLocker}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                    kycSource === 'digilocker'
                      ? 'bg-sky-400/15 border-sky-300/45 text-sky-100'
                      : 'bg-[#1D2430] hover:bg-[#252E3E] border-white/[0.08] text-slate-200'
                  }`}
                >
                  {kycFetching === 'digilocker' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>Fetching...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4 text-sky-300 shrink-0" />
                      <span>DigiLocker</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={Boolean(kycFetching)}
                  onClick={() => fileInputRef.current?.click()}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                    kycSource === 'gallery'
                      ? 'bg-teal-400/15 border-teal-300/45 text-teal-100'
                      : 'bg-[#1D2430] hover:bg-[#252E3E] border-white/[0.08] text-slate-200'
                  }`}
                >
                  {kycFetching === 'gallery' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>Reading ID...</span>
                    </>
                  ) : (
                    <>
                      <ImagePlus className="w-4 h-4 text-teal-300 shrink-0" />
                      <span>Gallery Upload</span>
                    </>
                  )}
                </button>
              </div>

              {kycSource ? (
                <div className="rounded-xl bg-[#18202C] border border-teal-300/25 px-3 py-2.5 flex items-center gap-3">
                  {kycPreviewUrl ? (
                    <img
                      src={kycPreviewUrl}
                      alt="Uploaded ID preview"
                      className="w-10 h-10 rounded-lg object-cover border border-white/10 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-sky-400/15 border border-sky-300/30 flex items-center justify-center text-sky-300 shrink-0">
                      <FileCheck2 className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-teal-200 truncate">
                      {kycDocType}
                    </p>
                    <p className="text-[11px] text-slate-400 font-mono-tabular truncate">
                      {kycDocIdMasked} · Name & phone auto-filled
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span>Prefill rider details from ID</span>
                  <button
                    type="button"
                    onClick={() =>
                      applyGallerySimulation('aadhaar_gallery_demo.jpg', null)
                    }
                    className="text-sky-300 hover:text-sky-200 font-medium underline underline-offset-2"
                  >
                    Try sample ID
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-400">
                {isPass ? 'Pass Holder Name' : 'Rider Name (optional)'}
              </span>
              <input
                type="text"
                value={passengerName}
                onChange={(e) => setPassengerName(e.target.value)}
                placeholder="e.g. Lakshmi T V"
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
