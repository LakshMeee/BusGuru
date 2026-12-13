import { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Home,
  Keyboard,
  Loader2,
  LocateFixed,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  ShieldAlert,
  Star,
  Ticket,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BookingCard } from './components/BookingCard';
import { BottomSheet, type BusSheetPayload } from './components/BottomSheet';
import { BrandMark } from './components/BrandMark';
import { BusCard } from './components/BusCard';
import { LostFoundCard } from './components/LostFoundCard';
import { PassComparisonCard } from './components/PassComparisonCard';
import { PaymentCheckoutModal } from './components/PaymentCheckoutModal';
import { SupportTicketCard } from './components/SupportTicketCard';
import { useLiveCall } from './hooks/useLiveCall';
import type {
  BmtcBusOption,
  BookingDraftPayload,
  CallFeedItem,
  FrequentDestination,
  NearbyBusStop,
  RecentCallRecord,
  UserLocation,
} from './types/transit';
import { buildResumeSummary, formatRelativeTime } from './utils/storage';

type BottomTab = 'home' | 'recent' | 'frequents' | 'tickets';

const DEFAULT_LOCATION: UserLocation = {
  lat: 12.9756,
  lng: 77.6066,
  label: 'MG Road, Bengaluru',
  source: 'manual',
  isInBengaluru: true,
};

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function formatDistance(meters?: number): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return '';
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function normalizeStopNameKey(name: string): string {
  return name
    .toLowerCase()
    .split('/')[0]
    .replace(/\bjayanagara\b/g, 'jayanagar')
    .replace(/\bbus\s*(stop|stand|station)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function mergeFromStopOptions(
  gpsStops: NearbyBusStop[],
  cardBoardingStops?: NearbyBusStop[]
): NearbyBusStop[] {
  const merged: NearbyBusStop[] = [];
  const seen = new Set<string>();

  for (const stop of [...(cardBoardingStops ?? []), ...gpsStops]) {
    const key = normalizeStopNameKey(stop.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(stop);
  }

  return merged
    .sort((a, b) => (a.distanceMeters ?? 99999) - (b.distanceMeters ?? 99999))
    .slice(0, 6);
}

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [activeTab, setActiveTab] = useState<BottomTab>('home');
  const [location, setLocation] = useState<UserLocation>(DEFAULT_LOCATION);
  const [gpsLocation, setGpsLocation] = useState<UserLocation | null>(null);
  const [locStatus, setLocStatus] = useState<'detecting' | 'ready' | 'fallback'>(
    'detecting'
  );
  const [nearbyBusStops, setNearbyBusStops] = useState<NearbyBusStop[]>([]);
  const [selectedStopId, setSelectedStopId] = useState<string>('current-gps');
  const [openFromCardId, setOpenFromCardId] = useState<string | null>(null);
  const [showTextDrawer, setShowTextDrawer] = useState(false);
  const [typedQuery, setTypedQuery] = useState('');
  const [activeBusSheet, setActiveBusSheet] = useState<BusSheetPayload | null>(
    null
  );

  const [activeBookingForPayment, setActiveBookingForPayment] =
    useState<BookingDraftPayload | null>(null);

  // Recents & Frequents UI states
  const [expandedRecentId, setExpandedRecentId] = useState<string | null>(null);
  const [quickFreqRoutes, setQuickFreqRoutes] = useState<
    Record<string, { loading: boolean; routes: BmtcBusOption[]; originLabel: string }>
  >({});

  const feedEndRef = useRef<HTMLDivElement | null>(null);

  const {
    callState,
    durationSeconds,
    isMuted,
    setIsMuted,
    isSpeakerOn,
    setIsSpeakerOn,
    isSearchingRoutes,
    searchingQuery,
    refreshingCardId,
    errorMessage,
    endReason,
    feedItems,
    liveCallerText,
    resolvedOrigin,
    isAssistantSpeaking,
    micLevel,
    recentCalls,
    frequents,
    supportTickets,
    lostFoundReports,
    bookedTickets,
    startCall,
    endCall,
    resetToDialer,
    dismissPassCard,
    confirmBookingPayment,
    sendTextQuery,
    notifyUserActivity,
    setInactivityPaused,
    refreshRoutesForNewOrigin,
    deleteRecent,
    deleteFrequent,
    deleteSupport,
    deleteLostFound,
    deleteBooking,
    recordFrequent,
  } = useLiveCall();

  useEffect(() => {
    setInactivityPaused(Boolean(activeBookingForPayment));
  }, [activeBookingForPayment, setInactivityPaused]);

  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  const fetchStopsForCoords = async (lat: number, lng: number) => {
    try {
      const res = await fetch(
        `/api/stops/nearby?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
      );
      if (res.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      const data = (await res.json()) as { stops?: NearbyBusStop[] };
      setNearbyBusStops(Array.isArray(data.stops) ? data.stops : []);
    } catch {
      setNearbyBusStops([]);
    }
  };

  useEffect(() => {
    if (!('geolocation' in navigator)) {
      setLocStatus('fallback');
      fetchStopsForCoords(DEFAULT_LOCATION.lat, DEFAULT_LOCATION.lng);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        fetchStopsForCoords(lat, lng);
        try {
          const res = await fetch(
            `/api/location/reverse?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
          );
          if (res.status === 429) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          }
          const data = (await res.json()) as {
            label?: string;
            isInBengaluru?: boolean;
          };
          const detected: UserLocation = {
            lat,
            lng,
            label: data.label || 'Current GPS',
            source: 'gps',
            isInBengaluru: Boolean(data.isInBengaluru),
          };
          setGpsLocation(detected);
          setLocation(detected);
          setLocStatus('ready');
        } catch {
          const detected: UserLocation = {
            lat,
            lng,
            label: 'Current GPS',
            source: 'gps',
            isInBengaluru:
              lat >= 12.7 && lat <= 13.25 && lng >= 77.3 && lng <= 77.9,
          };
          setGpsLocation(detected);
          setLocation(detected);
          setLocStatus('ready');
        }
      },
      () => {
        setLocStatus('fallback');
        fetchStopsForCoords(DEFAULT_LOCATION.lat, DEFAULT_LOCATION.lng);
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  }, []);

  useEffect(() => {
    if (!resolvedOrigin) return;
    setLocation(resolvedOrigin);
    setSelectedStopId('voice-origin');
    fetchStopsForCoords(resolvedOrigin.lat, resolvedOrigin.lng);
  }, [resolvedOrigin]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [feedItems.length, liveCallerText]);

  const handleSelectCurrentLocationForCard = (cardId: string) => {
    const next = gpsLocation ?? DEFAULT_LOCATION;
    setSelectedStopId('current-gps');
    setLocation(next);
    setOpenFromCardId(null);
    refreshRoutesForNewOrigin(next, cardId);
  };

  const handleSelectNearbyStopForCard = (stop: NearbyBusStop, cardId: string) => {
    const next: UserLocation = {
      lat: stop.lat,
      lng: stop.lng,
      label: stop.name,
      source: 'manual',
      isInBengaluru: true,
    };
    setSelectedStopId(stop.id);
    setLocation(next);
    setOpenFromCardId(null);
    refreshRoutesForNewOrigin(next, cardId);
  };

  const handleQuickCheckFrequent = async (freq: FrequentDestination) => {
    const existing = quickFreqRoutes[freq.id];
    if (existing && !existing.loading && existing.routes.length > 0) {
      setQuickFreqRoutes((prev) => {
        const copy = { ...prev };
        delete copy[freq.id];
        return copy;
      });
      return;
    }

    setQuickFreqRoutes((prev) => ({
      ...prev,
      [freq.id]: { loading: true, routes: [], originLabel: location.label },
    }));

    try {
      const res = await fetch('/api/routes/bmtc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: location,
          destination: freq.destination,
        }),
      });
      if (res.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      const data = (await res.json()) as { routes?: BmtcBusOption[] };
      const routes = Array.isArray(data.routes) ? data.routes : [];
      setQuickFreqRoutes((prev) => ({
        ...prev,
        [freq.id]: { loading: false, routes, originLabel: location.label },
      }));
      if (routes.length > 0) {
        recordFrequent(
          freq.destination,
          location,
          routes[0].routeNumber,
          routes[0].fareComparison?.singleTicketInr ?? null
        );
      }
    } catch {
      setQuickFreqRoutes((prev) => {
        const copy = { ...prev };
        delete copy[freq.id];
        return copy;
      });
    }
  };

  const handleSendTyped = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedQuery.trim()) return;
    sendTextQuery(typedQuery);
    setTypedQuery('');
  };

  const isCallActive = callState === 'ringing' || callState === 'connected';
  const showPostCall = callState === 'ended' || callState === 'error';

  const statusLine =
    callState === 'ringing'
      ? 'Calling...'
      : callState === 'connected'
        ? `Ongoing call · ${formatTimer(durationSeconds)}`
        : callState === 'ended'
          ? `Call ended · ${formatTimer(durationSeconds)}`
          : 'Call disconnected';

  const ringScale =
    callState === 'connected' && !isAssistantSpeaking && !isMuted
      ? 1 + micLevel * 0.14
      : isAssistantSpeaking
        ? 1.05
        : 1;

  const renderFromNearRoutes = (
    cardId: string,
    cardOrigin: UserLocation,
    cardBoardingStops?: NearbyBusStop[]
  ) => {
    const isOpen = openFromCardId === cardId;
    const isRefreshing = refreshingCardId === cardId;
    const stopOptions = mergeFromStopOptions(nearbyBusStops, cardBoardingStops);
    const gpsLabelText =
      gpsLocation?.label && !/current gps/i.test(gpsLocation.label)
        ? `Current GPS (${gpsLocation.label})`
        : 'Current GPS';
    const isGpsSelected = cardOrigin.source === 'gps';

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
            <span className="truncate">
              From:{' '}
              <span className="text-slate-200 font-medium">
                {locStatus === 'detecting' ? 'Detecting GPS...' : cardOrigin.label}
              </span>
            </span>
            {isRefreshing && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300 shrink-0" />
            )}
          </div>

          <button
            type="button"
            onClick={() => setOpenFromCardId(isOpen ? null : cardId)}
            className="text-xs font-medium text-sky-300 hover:text-sky-200 inline-flex items-center gap-1 shrink-0 min-h-[36px] px-2 rounded-xl hover:bg-white/[0.04] transition-colors"
            aria-expanded={isOpen}
          >
            <span>Change</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                isOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        {isOpen && (
          <div className="rounded-2xl bg-[#1D2430] border border-white/[0.08] p-2.5 space-y-1.5">
            <button
              type="button"
              onClick={() => handleSelectCurrentLocationForCard(cardId)}
              className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                isGpsSelected
                  ? 'bg-sky-400/12 border-sky-300/35 text-slate-100'
                  : 'bg-white/[0.03] border-white/[0.06] text-slate-300 hover:bg-white/[0.07]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <LocateFixed className="w-4 h-4 text-teal-300 shrink-0" />
                <span className="text-xs font-medium truncate">
                  {gpsLabelText}
                </span>
              </div>
              {isGpsSelected && (
                <Check className="w-4 h-4 text-sky-300 shrink-0" />
              )}
            </button>

            {stopOptions.map((stop) => {
              const isSelected =
                !isGpsSelected &&
                (selectedStopId === stop.id ||
                  normalizeStopNameKey(cardOrigin.label) ===
                    normalizeStopNameKey(stop.name));
              const dist = formatDistance(stop.distanceMeters);
              return (
                <button
                  key={stop.id}
                  type="button"
                  onClick={() => handleSelectNearbyStopForCard(stop, cardId)}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                    isSelected
                      ? 'bg-sky-400/12 border-sky-300/35 text-sky-100'
                      : 'bg-white/[0.03] border-white/[0.06] text-slate-200 hover:bg-white/[0.07]'
                  }`}
                >
                  <span className="text-xs font-medium truncate">{stop.name}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {dist && (
                      <span className="font-mono-tabular text-[11px] text-slate-400">
                        {dist}
                      </span>
                    )}
                    {isSelected && <Check className="w-4 h-4 text-sky-300" />}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderSequentialFeed = () => {
    if (feedItems.length === 0) {
      return (
        <div className="rounded-2xl bg-[#161B24] border border-white/[0.07] px-4 py-3.5 text-xs text-slate-400 leading-relaxed">
          {isCallActive
            ? 'Speak naturally in Kannada, Hindi, English, Kanglish, or Hinglish.'
            : 'Tap Call and ask for any Bengaluru stop or route.'}
        </div>
      );
    }

    return (
      <div className="space-y-3.5">
        {feedItems.map((item: CallFeedItem) => {
          if (item.kind === 'caller') {
            return (
              <div key={item.id} className="flex justify-end">
                <div className="max-w-[88%] rounded-2xl bg-[#1D2430] border border-white/[0.07] px-3.5 py-2.5 text-sm text-slate-100">
                  <span className="block text-[11px] text-slate-400 mb-0.5">
                    You{!item.isFinal ? ' · Speaking' : ''}
                  </span>
                  <p className="leading-snug">{item.text}</p>
                </div>
              </div>
            );
          }

          if (item.kind === 'routes') {
            return (
              <div key={item.id} className="space-y-2">
                {renderFromNearRoutes(item.id, item.origin, item.boardingStops)}
                <BusCard
                  routes={item.routes}
                  destination={item.destination}
                  onShowMoreBuses={setActiveBusSheet}
                />
              </div>
            );
          }

          if (item.kind === 'pass') {
            return (
              <PassComparisonCard
                key={item.id}
                routeNumber={item.routeNumber}
                fare={item.fare}
                onDismiss={() => dismissPassCard(item.id)}
              />
            );
          }

          if (item.kind === 'supportTicket') {
            return (
              <SupportTicketCard
                key={item.id}
                ticket={item.ticket}
                onDismiss={() => dismissPassCard(item.id)}
              />
            );
          }

          if (item.kind === 'lostFound') {
            return (
              <LostFoundCard
                key={item.id}
                report={item.report}
                onDismiss={() => dismissPassCard(item.id)}
              />
            );
          }

          return (
            <BookingCard
              key={item.id}
              booking={item.booking}
              onOpenPayment={(b) => setActiveBookingForPayment(b)}
              onDismiss={() => dismissPassCard(item.id)}
            />
          );
        })}
      </div>
    );
  };

  const renderRecentCallCard = (rec: RecentCallRecord) => {
    const isExpanded = expandedRecentId === rec.id;
    const routeCards = rec.feedItems.filter(
      (i): i is Extract<CallFeedItem, { kind: 'routes' }> =>
        i.kind === 'routes' && i.routes.length > 0
    );
    const latestCard = routeCards[routeCards.length - 1];
    const topRoute = latestCard?.routes[0];

    return (
      <div
        key={rec.id}
        className="rounded-3xl bg-[#161B24] border border-white/[0.08] p-4 space-y-3"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display font-semibold text-sm text-slate-100 truncate">
              {rec.lastDestination || 'BMTC Route Enquiry'}
            </h3>
            <p className="text-xs text-slate-400 mt-1 truncate">
              From {rec.origin.label} · {formatRelativeTime(rec.endedAt)} ·{' '}
              <span className="font-mono-tabular">
                {formatTimer(rec.durationSeconds)}
              </span>
            </p>
            {topRoute && (
              <p className="text-xs text-sky-300 mt-1 font-medium truncate">
                {topRoute.routeNumber}
                {topRoute.fareComparison?.singleTicketInr
                  ? ` · ₹${topRoute.fareComparison.singleTicketInr}`
                  : ''}
                {routeCards.length > 1
                  ? ` · ${routeCards.length} lookups saved`
                  : ''}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => deleteRecent(rec.id)}
            className="min-w-[40px] min-h-[40px] -mr-1 -mt-1 rounded-full text-slate-400 hover:text-rose-300 hover:bg-white/[0.06] flex items-center justify-center shrink-0 transition-colors"
            aria-label={`Delete recent call to ${rec.lastDestination}`}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => setExpandedRecentId(isExpanded ? null : rec.id)}
            className="flex-1 min-h-[42px] px-3 py-2 rounded-2xl bg-[#1D2430] hover:bg-[#232B39] border border-white/[0.07] text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 transition-colors"
            aria-expanded={isExpanded}
          >
            <span>{isExpanded ? 'Hide cards' : 'View saved cards'}</span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              startCall(
                rec.origin,
                undefined,
                buildResumeSummary(rec),
                rec.feedItems
              )
            }
            className="flex-1 min-h-[42px] px-3 py-2 rounded-2xl bg-teal-400/15 hover:bg-teal-400/25 border border-teal-300/30 text-xs font-semibold text-teal-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Phone className="w-3.5 h-3.5 shrink-0" />
            Continue call
          </button>
        </div>

        {isExpanded && (
          <div className="space-y-3 pt-2 border-t border-white/[0.07]">
            {routeCards.map((rc) => (
              <div key={rc.id} className="space-y-1.5">
                <p className="text-[11px] text-slate-400 px-1">
                  From {rc.origin.label} to {rc.destination}
                </p>
                <BusCard
                  routes={rc.routes}
                  destination={rc.destination}
                  onShowMoreBuses={setActiveBusSheet}
                />
              </div>
            ))}

            {rec.feedItems
              .filter(
                (i) =>
                  i.kind === 'supportTicket' ||
                  i.kind === 'lostFound' ||
                  i.kind === 'booking'
              )
              .map((card) => {
                if (card.kind === 'supportTicket') {
                  return (
                    <SupportTicketCard key={card.id} ticket={card.ticket} />
                  );
                }
                if (card.kind === 'lostFound') {
                  return <LostFoundCard key={card.id} report={card.report} />;
                }
                const liveBooking =
                  bookedTickets.find((b) => b.id === card.booking.id) ||
                  card.booking;
                return (
                  <BookingCard
                    key={card.id}
                    booking={liveBooking}
                    onOpenPayment={(b) => setActiveBookingForPayment(b)}
                  />
                );
              })}
          </div>
        )}
      </div>
    );
  };

  const renderFrequentCard = (freq: FrequentDestination) => {
    const quickState = quickFreqRoutes[freq.id];

    return (
      <div
        key={freq.id}
        className="rounded-3xl bg-[#161B24] border border-white/[0.08] p-4 space-y-3"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display font-semibold text-sm text-slate-100 truncate">
              {freq.destination}
            </h3>
            <p className="text-xs text-slate-400 mt-1 truncate">
              {freq.count}x asked · From {freq.lastOrigin.label}
            </p>
            {(freq.lastRouteSummary || freq.lastTicketInr !== null) && (
              <p className="text-xs text-sky-300 mt-1 font-medium truncate">
                {freq.lastRouteSummary}
                {freq.lastTicketInr !== null ? ` · ₹${freq.lastTicketInr}` : ''}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => deleteFrequent(freq.id)}
            className="min-w-[40px] min-h-[40px] -mr-1 -mt-1 rounded-full text-slate-400 hover:text-rose-300 hover:bg-white/[0.06] flex items-center justify-center shrink-0 transition-colors"
            aria-label={`Remove ${freq.destination} from frequents`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleQuickCheckFrequent(freq)}
            disabled={quickState?.loading}
            className="flex-1 min-h-[42px] px-3 py-2 rounded-2xl bg-[#1D2430] hover:bg-[#232B39] border border-white/[0.07] text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {quickState?.loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-300" />
                <span>Checking...</span>
              </>
            ) : quickState && quickState.routes.length > 0 ? (
              <span>Hide buses</span>
            ) : (
              <span>Check buses</span>
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              startCall(
                location,
                `Which BMTC bus goes to ${freq.destination}?`
              )
            }
            className="flex-1 min-h-[42px] px-3 py-2 rounded-2xl bg-teal-400/15 hover:bg-teal-400/25 border border-teal-300/30 text-xs font-semibold text-teal-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Phone className="w-3.5 h-3.5 shrink-0" />
            Ask on call
          </button>
        </div>

        {quickState && !quickState.loading && quickState.routes.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-white/[0.07]">
            <p className="text-[11px] text-slate-400 px-1">
              From {quickState.originLabel}
            </p>
            <BusCard
              routes={quickState.routes}
              destination={freq.destination}
              onShowMoreBuses={setActiveBusSheet}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[#0B0F17] text-slate-100">
      {quotaExceeded && (
        <div className="bg-sky-950/95 border-b border-sky-400/25 text-sky-100 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 backdrop-blur-md">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-sky-200 hover:text-white"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <main className="flex-1 w-full max-w-4xl mx-auto flex flex-col lg:p-6">
        {/* UNIFIED SINGLE BROAD WORKSPACE */}
        <section className="flex-1 flex flex-col justify-between min-h-dvh lg:min-h-[680px] lg:max-h-[calc(100dvh-3rem)] lg:rounded-3xl lg:border lg:border-white/[0.08] lg:bg-[#101520] overflow-hidden">
          {callState === 'idle' ? (
            <>
              <div className="flex-1 overflow-y-auto call-scroll px-5 sm:px-8 py-6 flex flex-col">
                {activeTab === 'home' && (
                  <div className="flex-1 flex flex-col items-center justify-center text-center gap-8 py-4">
                    <div className="flex flex-col items-center gap-4">
                      <BrandMark size="lg" />
                      <div className="space-y-1.5">
                        <h1 className="font-display text-2xl font-bold text-slate-50 tracking-tight">
                          BusGuru
                        </h1>
                        <p className="text-sm text-slate-400">
                          Routes, Tickets, Safety & Lost Items in Kannada, Hindi, or English
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-center gap-3">
                      <button
                        type="button"
                        onClick={() => startCall(location)}
                        className="w-24 h-24 rounded-full bg-teal-400 hover:bg-teal-300 active:scale-95 transition-all flex items-center justify-center text-slate-950 shadow-lg shadow-teal-400/20"
                        aria-label="Tap to call BusGuru"
                      >
                        <Phone className="w-9 h-9" />
                      </button>
                      <span className="text-sm font-semibold text-slate-100">
                        Tap to call
                      </span>
                    </div>

                    {/* Quick Voice Shortcuts */}
                    <div className="w-full max-w-2xl grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-left pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          startCall(
                            location,
                            'I want to book a BMTC bus ticket or pass'
                          )
                        }
                        className="min-h-[56px] rounded-2xl bg-[#161B24] hover:bg-[#1C2330] border border-white/[0.08] px-3.5 py-3 flex items-center gap-3 transition-colors"
                      >
                        <Ticket className="w-5 h-5 text-teal-300 shrink-0" />
                        <div className="min-w-0">
                          <span className="block text-xs font-semibold text-slate-100 truncate">
                            Book Ticket / Pass
                          </span>
                          <span className="block text-[11px] text-slate-400 truncate">
                            Pre-fill via voice call
                          </span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          startCall(
                            location,
                            'I want to report a complaint or safety issue'
                          )
                        }
                        className="min-h-[56px] rounded-2xl bg-[#161B24] hover:bg-[#1C2330] border border-rose-400/20 px-3.5 py-3 flex items-center gap-3 transition-colors"
                      >
                        <ShieldAlert className="w-5 h-5 text-rose-300 shrink-0" />
                        <div className="min-w-0">
                          <span className="block text-xs font-semibold text-slate-100 truncate">
                            Complaints & Safety
                          </span>
                          <span className="block text-[11px] text-slate-400 truncate">
                            Staff, UPI or emergency
                          </span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          startCall(
                            location,
                            'I lost an item on a BMTC bus'
                          )
                        }
                        className="min-h-[56px] rounded-2xl bg-[#161B24] hover:bg-[#1C2330] border border-white/[0.08] px-3.5 py-3 flex items-center gap-3 transition-colors"
                      >
                        <Briefcase className="w-5 h-5 text-sky-300 shrink-0" />
                        <div className="min-w-0">
                          <span className="block text-xs font-semibold text-slate-100 truncate">
                            Lost & Found
                          </span>
                          <span className="block text-[11px] text-slate-400 truncate">
                            Trace item with depot
                          </span>
                        </div>
                      </button>
                    </div>
                  </div>
                )}

                {activeTab === 'recent' && (
                  <div className="space-y-6">
                    {(supportTickets.length > 0 ||
                      lostFoundReports.length > 0) && (
                      <div className="space-y-3">
                        <div className="flex items-baseline justify-between gap-2">
                          <h2 className="font-display text-lg font-semibold text-slate-50">
                            Reports & Lost Items
                          </h2>
                          <span className="text-xs text-slate-400 font-mono-tabular">
                            {supportTickets.length + lostFoundReports.length} saved
                          </span>
                        </div>

                        <div className="space-y-3">
                          {supportTickets.map((t) => (
                            <SupportTicketCard
                              key={t.id}
                              ticket={t}
                              onDismiss={() => deleteSupport(t.id)}
                            />
                          ))}
                          {lostFoundReports.map((r) => (
                            <LostFoundCard
                              key={r.id}
                              report={r}
                              onDismiss={() => deleteLostFound(r.id)}
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-4">
                      <div className="flex items-baseline justify-between gap-2">
                        <h2 className="font-display text-lg font-semibold text-slate-50">
                          Recent calls
                        </h2>
                        {recentCalls.length > 0 && (
                          <span className="text-xs text-slate-400 font-mono-tabular">
                            {recentCalls.length} saved
                          </span>
                        )}
                      </div>

                      {recentCalls.length === 0 &&
                      supportTickets.length === 0 &&
                      lostFoundReports.length === 0 ? (
                        <div className="rounded-3xl bg-[#161B24] border border-white/[0.08] p-6 text-center space-y-2.5 mt-4">
                          <div className="w-11 h-11 rounded-2xl bg-[#1D2430] border border-white/[0.07] flex items-center justify-center text-sky-300 mx-auto">
                            <History className="w-5 h-5" />
                          </div>
                          <p className="text-sm font-medium text-slate-200">
                            No recent calls or reports yet
                          </p>
                          <p className="text-xs text-slate-400 leading-relaxed">
                            Bus route lookups, complaints, and lost-item reports stay saved here automatically.
                          </p>
                        </div>
                      ) : recentCalls.length > 0 ? (
                        <div className="space-y-3">
                          {recentCalls.map(renderRecentCallCard)}
                        </div>
                      ) : null}
                    </div>
                  </div>
                )}

                {activeTab === 'frequents' && (
                  <div className="space-y-4">
                    <div className="space-y-0.5">
                      <h2 className="font-display text-lg font-semibold text-slate-50">
                        Frequent places
                      </h2>
                      <p className="text-xs text-slate-400">
                        One tap to check live buses or call without repeating
                      </p>
                    </div>

                    {frequents.length === 0 ? (
                      <div className="rounded-3xl bg-[#161B24] border border-white/[0.08] p-6 text-center space-y-2.5 mt-4">
                        <div className="w-11 h-11 rounded-2xl bg-[#1D2430] border border-white/[0.07] flex items-center justify-center text-sky-300 mx-auto">
                          <Star className="w-5 h-5" />
                        </div>
                        <p className="text-sm font-medium text-slate-200">
                          No frequent stops yet
                        </p>
                        <p className="text-xs text-slate-400 leading-relaxed">
                          Destinations you ask about are saved here automatically for quick reuse.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {frequents.map(renderFrequentCard)}
                      </div>
                    )}
                  </div>
                )}
                {activeTab === 'tickets' && (
                  <div className="space-y-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="space-y-0.5">
                        <h2 className="font-display text-lg font-semibold text-slate-50">
                          My Tickets
                        </h2>
                        <p className="text-xs text-slate-400">
                          Booked BMTC tickets, passes, and pending checkouts
                        </p>
                      </div>
                      {bookedTickets.length > 0 && (
                        <span className="text-xs text-slate-400 font-mono-tabular shrink-0">
                          {bookedTickets.length} saved
                        </span>
                      )}
                    </div>

                    {bookedTickets.length === 0 ? (
                      <div className="rounded-3xl bg-[#161B24] border border-white/[0.08] p-6 text-center space-y-3.5 mt-4">
                        <div className="w-11 h-11 rounded-2xl bg-[#1D2430] border border-white/[0.07] flex items-center justify-center text-teal-300 mx-auto">
                          <Ticket className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-sm font-medium text-slate-200">
                            No tickets or passes yet
                          </p>
                          <p className="text-xs text-slate-400 leading-relaxed">
                            Ask BusGuru to book an Ordinary ticket, Vajra AC ride, or Daily/Monthly pass to view it here.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            startCall(
                              location,
                              'I want to book a BMTC bus ticket or pass'
                            )
                          }
                          className="min-h-[44px] px-4 py-2.5 rounded-2xl bg-teal-400 hover:bg-teal-300 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors"
                        >
                          <Ticket className="w-4 h-4 shrink-0" />
                          <span>Book Ticket / Pass</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {bookedTickets.map((b) => (
                          <BookingCard
                            key={b.id}
                            booking={b}
                            onOpenPayment={(item) =>
                              setActiveBookingForPayment(item)
                            }
                            onDismiss={() => deleteBooking(b.id)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bottom 4-Tab Navigation Bar */}
              <nav
                aria-label="Primary navigation"
                className="border-t border-white/[0.08] bg-[#0D121B]/95 backdrop-blur-md px-1.5 py-1.5 shrink-0"
              >
                <div className="max-w-lg mx-auto grid grid-cols-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('home')}
                  className={`min-h-[52px] px-1 flex flex-col items-center justify-center gap-1 rounded-2xl transition-colors ${
                    activeTab === 'home'
                      ? 'text-sky-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  aria-current={activeTab === 'home' ? 'page' : undefined}
                >
                  <Home className="w-5 h-5" />
                  <span className="text-[11px] font-medium whitespace-nowrap">
                    Home
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('recent')}
                  className={`min-h-[52px] px-1 flex flex-col items-center justify-center gap-1 rounded-2xl transition-colors ${
                    activeTab === 'recent'
                      ? 'text-sky-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  aria-current={activeTab === 'recent' ? 'page' : undefined}
                >
                  <History className="w-5 h-5" />
                  <span className="text-[11px] font-medium whitespace-nowrap">
                    Recent call
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('frequents')}
                  className={`min-h-[52px] px-1 flex flex-col items-center justify-center gap-1 rounded-2xl transition-colors ${
                    activeTab === 'frequents'
                      ? 'text-sky-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  aria-current={activeTab === 'frequents' ? 'page' : undefined}
                >
                  <Star className="w-5 h-5" />
                  <span className="text-[11px] font-medium whitespace-nowrap">
                    Frequents
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('tickets')}
                  className={`min-h-[52px] px-1 flex flex-col items-center justify-center gap-1 rounded-2xl transition-colors relative ${
                    activeTab === 'tickets'
                      ? 'text-sky-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  aria-current={activeTab === 'tickets' ? 'page' : undefined}
                >
                  <div className="relative">
                    <Ticket className="w-5 h-5" />
                    {bookedTickets.length > 0 && (
                      <span
                        className="absolute -top-1 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-teal-400 text-slate-950 font-mono-tabular text-[9px] font-bold flex items-center justify-center leading-none"
                        aria-hidden="true"
                      >
                        {bookedTickets.length > 9 ? '9+' : bookedTickets.length}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-medium whitespace-nowrap">
                    My Tickets
                  </span>
                </button>
                </div>
              </nav>
            </>
          ) : (
            /* ACTIVE / ENDED CALL SCREEN */
            <div className="flex-1 flex flex-col justify-between p-4 sm:p-6 gap-3 min-h-0">
              <header className="flex items-center gap-3 border-b border-white/[0.08] pb-3 shrink-0">
                <div
                  className="transition-transform duration-100 shrink-0 rounded-xl"
                  style={{ transform: `scale(${ringScale})` }}
                >
                  <BrandMark size="sm" active={callState === 'connected'} />
                </div>
                <div className="min-w-0 flex-1">
                  <h1 className="font-display font-bold text-base text-slate-50 tracking-tight truncate">
                    BusGuru
                  </h1>
                  <p className="text-xs text-slate-400 font-mono-tabular truncate">
                    {statusLine}
                  </p>
                </div>
              </header>

              {/* Live Call Status Readout */}
              <div className="px-1 shrink-0">
                <p className="text-sm font-medium text-slate-200 flex items-center gap-2">
                  {callState === 'connected' && isSearchingRoutes && (
                    <Loader2 className="w-4 h-4 animate-spin text-sky-300 shrink-0" />
                  )}
                  <span>
                    {callState === 'ringing' && 'Calling BusGuru...'}
                    {callState === 'connected' &&
                      (isSearchingRoutes
                        ? `Checking buses${searchingQuery ? ` to ${searchingQuery}` : ''}...`
                        : liveCallerText
                          ? 'Hearing you...'
                          : isAssistantSpeaking
                            ? 'BusGuru speaking'
                            : isMuted
                              ? 'Mic muted'
                              : 'Listening — ask for any bus stop')}
                    {callState === 'ended' && (endReason || 'Call ended')}
                    {callState === 'error' && 'Call could not connect'}
                  </span>
                </p>
                {errorMessage && (
                  <p className="text-xs text-rose-300 mt-1">{errorMessage}</p>
                )}
              </div>

              {/* Chronological Sequential Feed (Caller speech + Route Cards in exact conversation order) */}
              <div className="flex-1 overflow-y-auto call-scroll space-y-3 pr-0.5 min-h-0">
                {renderSequentialFeed()}
                <div ref={feedEndRef} />
              </div>

              {/* Optional Text Input Drawer */}
              {showTextDrawer && isCallActive && (
                <form
                  onSubmit={handleSendTyped}
                  className="flex items-center gap-2 pt-2 border-t border-white/[0.08] shrink-0"
                >
                  <div className="flex items-center gap-2 w-full max-w-2xl mx-auto">
                    <input
                      type="text"
                      value={typedQuery}
                      onChange={(e) => {
                        setTypedQuery(e.target.value);
                        notifyUserActivity();
                      }}
                      placeholder="Type stop (e.g. Silk Board, KBS)..."
                      className="flex-1 min-h-[44px] rounded-2xl bg-[#161B24] border border-white/10 px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                    />
                    <button
                      type="submit"
                      className="min-h-[44px] min-w-[44px] rounded-2xl bg-sky-400 text-slate-950 flex items-center justify-center hover:bg-sky-300 shrink-0 transition-colors"
                      aria-label="Send destination"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                </form>
              )}

              {/* Bottom 4-Button Call Dock */}
              <div className="pt-3 border-t border-white/[0.08] shrink-0">
                {isCallActive ? (
                  <div className="max-w-lg mx-auto grid grid-cols-4 gap-2 items-start justify-items-center">
                    <button
                      type="button"
                      onClick={() => setIsMuted((m) => !m)}
                      className="flex flex-col items-center gap-1.5 min-w-[60px]"
                    >
                      <span
                        className={`w-14 h-14 rounded-full flex items-center justify-center border transition-colors ${
                          isMuted
                            ? 'bg-rose-500/15 border-rose-400/50 text-rose-300'
                            : 'bg-[#171D28] border-white/10 text-slate-100 hover:bg-[#1E2634]'
                        }`}
                      >
                        {isMuted ? (
                          <MicOff className="w-6 h-6" />
                        ) : (
                          <Mic className="w-6 h-6" />
                        )}
                      </span>
                      <span className="text-[11px] font-medium text-slate-300 whitespace-nowrap">
                        {isMuted ? 'Unmute' : 'Mute'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsSpeakerOn((s) => !s)}
                      className="flex flex-col items-center gap-1.5 min-w-[60px]"
                    >
                      <span
                        className={`w-14 h-14 rounded-full flex items-center justify-center border transition-colors ${
                          isSpeakerOn
                            ? 'bg-[#202836] border-sky-300/30 text-sky-200'
                            : 'bg-[#141923] border-white/10 text-slate-400'
                        }`}
                      >
                        {isSpeakerOn ? (
                          <Volume2 className="w-6 h-6" />
                        ) : (
                          <VolumeX className="w-6 h-6" />
                        )}
                      </span>
                      <span className="text-[11px] font-medium text-slate-300 whitespace-nowrap">
                        {isSpeakerOn ? 'Speaker' : 'Quiet'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowTextDrawer((d) => !d)}
                      className="flex flex-col items-center gap-1.5 min-w-[60px]"
                    >
                      <span
                        className={`w-14 h-14 rounded-full flex items-center justify-center border transition-colors ${
                          showTextDrawer
                            ? 'bg-sky-400/15 border-sky-300/40 text-sky-200'
                            : 'bg-[#171D28] border-white/10 text-slate-100 hover:bg-[#1E2634]'
                        }`}
                      >
                        <Keyboard className="w-6 h-6" />
                      </span>
                      <span className="text-[11px] font-medium text-slate-300 whitespace-nowrap">
                        Type
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={endCall}
                      className="flex flex-col items-center gap-1.5 min-w-[60px]"
                    >
                      <span className="w-14 h-14 rounded-full bg-rose-500 hover:bg-rose-400 active:scale-95 transition-all flex items-center justify-center text-white">
                        <PhoneOff className="w-6 h-6" />
                      </span>
                      <span className="text-[11px] font-medium text-slate-300 whitespace-nowrap">
                        End
                      </span>
                    </button>
                  </div>
                ) : showPostCall ? (
                  <div className="max-w-lg mx-auto flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => startCall(location)}
                      className="flex-1 min-h-[48px] px-4 py-2.5 rounded-2xl bg-teal-400 hover:bg-teal-300 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
                    >
                      <Phone className="w-4 h-4 shrink-0" />
                      Call Again
                    </button>
                    <button
                      type="button"
                      onClick={resetToDialer}
                      className="flex-1 min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#1D2430] hover:bg-[#242D3B] border border-white/[0.08] text-slate-100 font-medium text-sm whitespace-nowrap transition-colors"
                    >
                      Home
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </section>
      </main>

      <BottomSheet
        sheet={activeBusSheet}
        onClose={() => setActiveBusSheet(null)}
      />

      <PaymentCheckoutModal
        booking={activeBookingForPayment}
        onClose={() => setActiveBookingForPayment(null)}
        onConfirmPayment={(bookingId, updates) => {
          confirmBookingPayment(bookingId, updates);
          setActiveBookingForPayment(null);
        }}
      />
    </div>
  );
}
