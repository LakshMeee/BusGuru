import type {
  BookingDraftPayload,
  CallFeedItem,
  FrequentDestination,
  LostFoundRecord,
  RecentCallRecord,
  SupportTicketRecord,
  UserLocation,
} from '../types/transit';

const RECENTS_KEY = 'namma_bus_recent_calls_v2';
const FREQUENTS_KEY = 'namma_bus_frequents_v2';
const SUPPORT_TICKETS_KEY = 'busguru_support_tickets_v1';
const LOST_FOUND_KEY = 'busguru_lost_found_v1';
const BOOKINGS_KEY = 'busguru_bookings_v1';

export function normalizeBookingTitle(title: string): string {
  return title.replace(/\bSingle Ticket\b/gi, 'Ticket');
}

export function loadRecentCalls(): RecentCallRecord[] {
  try {
    const raw = window.localStorage.getItem(RECENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as RecentCallRecord[]).map((rec) => ({
      ...rec,
      lastDestination: normalizeBookingTitle(rec.lastDestination),
      feedItems: Array.isArray(rec.feedItems)
        ? rec.feedItems.map((item) =>
            item.kind === 'booking'
              ? {
                  ...item,
                  booking: {
                    ...item.booking,
                    title: normalizeBookingTitle(item.booking.title),
                  },
                }
              : item
          )
        : [],
    }));
  } catch {
    return [];
  }
}

export function saveRecentCall(record: RecentCallRecord): RecentCallRecord[] {
  const existing = loadRecentCalls().filter((r) => r.id !== record.id);
  const next = [record, ...existing].slice(0, 12);
  try {
    window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function deleteRecentCall(id: string): RecentCallRecord[] {
  const next = loadRecentCalls().filter((r) => r.id !== id);
  try {
    window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function loadFrequents(): FrequentDestination[] {
  try {
    const raw = window.localStorage.getItem(FREQUENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as FrequentDestination[]).sort(
      (a, b) => b.count - a.count || b.lastUsedAt - a.lastUsedAt
    );
  } catch {
    return [];
  }
}

export function recordFrequentDestination(
  destination: string,
  origin: UserLocation,
  routeSummary: string,
  ticketInr: number | null
): FrequentDestination[] {
  const clean = destination.trim();
  if (!clean) return loadFrequents();

  const existing = loadFrequents();
  const key = clean.toLowerCase();
  const hit = existing.find((f) => f.destination.toLowerCase() === key);

  let next: FrequentDestination[];
  if (hit) {
    next = existing.map((f) =>
      f.id === hit.id
        ? {
            ...f,
            count: f.count + 1,
            lastOrigin: origin,
            lastRouteSummary: routeSummary || f.lastRouteSummary,
            lastTicketInr: ticketInr ?? f.lastTicketInr,
            lastUsedAt: Date.now(),
          }
        : f
    );
  } else {
    const created: FrequentDestination = {
      id: `freq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      destination: clean,
      count: 1,
      lastOrigin: origin,
      lastRouteSummary: routeSummary,
      lastTicketInr: ticketInr,
      lastUsedAt: Date.now(),
    };
    next = [created, ...existing];
  }

  next.sort((a, b) => b.count - a.count || b.lastUsedAt - a.lastUsedAt);
  const trimmed = next.slice(0, 12);
  try {
    window.localStorage.setItem(FREQUENTS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
  return trimmed;
}

export function removeFrequentDestination(id: string): FrequentDestination[] {
  const next = loadFrequents().filter((f) => f.id !== id);
  try {
    window.localStorage.setItem(FREQUENTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function loadSupportTickets(): SupportTicketRecord[] {
  try {
    const raw = window.localStorage.getItem(SUPPORT_TICKETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SupportTicketRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveSupportTicket(
  ticket: SupportTicketRecord
): SupportTicketRecord[] {
  const existing = loadSupportTickets().filter((t) => t.id !== ticket.id);
  const next = [ticket, ...existing].slice(0, 15);
  try {
    window.localStorage.setItem(SUPPORT_TICKETS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteSupportTicket(id: string): SupportTicketRecord[] {
  const next = loadSupportTickets().filter((t) => t.id !== id);
  try {
    window.localStorage.setItem(SUPPORT_TICKETS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function loadLostFoundReports(): LostFoundRecord[] {
  try {
    const raw = window.localStorage.getItem(LOST_FOUND_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as LostFoundRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLostFoundReport(
  report: LostFoundRecord
): LostFoundRecord[] {
  const existing = loadLostFoundReports().filter((r) => r.id !== report.id);
  const next = [report, ...existing].slice(0, 15);
  try {
    window.localStorage.setItem(LOST_FOUND_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteLostFoundReport(id: string): LostFoundRecord[] {
  const next = loadLostFoundReports().filter((r) => r.id !== id);
  try {
    window.localStorage.setItem(LOST_FOUND_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function loadBookedTickets(): BookingDraftPayload[] {
  try {
    const raw = window.localStorage.getItem(BOOKINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as BookingDraftPayload[]).map((b) => ({
      ...b,
      title: normalizeBookingTitle(b.title),
    }));
  } catch {
    return [];
  }
}

export function saveBookedTicket(
  booking: BookingDraftPayload
): BookingDraftPayload[] {
  const existing = loadBookedTickets().filter((b) => b.id !== booking.id);
  const next = [booking, ...existing].slice(0, 15);
  try {
    window.localStorage.setItem(BOOKINGS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteBookedTicket(id: string): BookingDraftPayload[] {
  const next = loadBookedTickets().filter((b) => b.id !== id);
  try {
    window.localStorage.setItem(BOOKINGS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function formatRelativeTime(timestamp: number): string {
  const diffMins = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const hrs = Math.floor(diffMins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function buildResumeSummary(record: RecentCallRecord): string {
  const routeItems = record.feedItems.filter(
    (item): item is Extract<CallFeedItem, { kind: 'routes' }> =>
      item.kind === 'routes' && item.routes.length > 0
  );
  const latest = routeItems[routeItems.length - 1];
  if (latest) {
    const topBus = latest.routes[0];
    return `Resuming previous call: from ${latest.origin.label} to ${latest.destination} (suggested ${topBus.routeNumber} from ${topBus.boardingStop} at ${topBus.departureTimeText}).`;
  }

  const latestTicket = [...record.feedItems]
    .reverse()
    .find((item) => item.kind === 'supportTicket');
  if (latestTicket && latestTicket.kind === 'supportTicket') {
    return `Resuming call with logged ticket ${latestTicket.ticket.referenceId} (${latestTicket.ticket.issueTitle}).`;
  }

  const latestLost = [...record.feedItems]
    .reverse()
    .find((item) => item.kind === 'lostFound');
  if (latestLost && latestLost.kind === 'lostFound') {
    return `Resuming call with Lost & Found case ${latestLost.report.referenceId} (${latestLost.report.itemDescription}).`;
  }

  const latestBooking = [...record.feedItems]
    .reverse()
    .find((item) => item.kind === 'booking');
  if (latestBooking && latestBooking.kind === 'booking') {
    return `Resuming call with ${normalizeBookingTitle(latestBooking.booking.title)} (₹${latestBooking.booking.fareInr}).`;
  }

  return `Resuming recent call from ${record.origin.label}.`;
}
