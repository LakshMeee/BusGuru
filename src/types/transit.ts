export type CallState = 'idle' | 'ringing' | 'connected' | 'ended' | 'error';

export interface UserLocation {
  lat: number;
  lng: number;
  label: string;
  source: 'gps' | 'manual';
  isInBengaluru: boolean;
}

export interface NearbyBusStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
  distanceMeters?: number;
}

export interface TransitLeg {
  mode: 'WALK' | 'BUS' | 'SUBWAY' | 'OTHER';
  durationText: string;
  durationMinutes: number;
  distanceText?: string;
  routeNumber?: string;
  lineName?: string;
  headsign?: string;
  boardingStop?: string;
  alightingStop?: string;
  departureTimeText?: string;
  arrivalTimeText?: string;
  stopCount?: number;
  instructions?: string;
}

export interface BmtcLiveVehicle {
  vehicleNo: string;
  etaMinutes?: number;
  lastStop?: string;
}

export interface FareComparison {
  serviceTier: 'ordinary' | 'vajra' | 'vayu_vajra' | 'metro';
  tierLabel: string;
  singleTicketInr: number;
  roundTripInr: number;
  dailyPassInr: number | null;
  dailyPassLabel: string | null;
  monthlyPassInr: number;
  monthlyPassLabel: string;
  fareSource: 'Google Transit' | 'BMTC Slab Estimate';
  recommendation: string;
}

export interface BmtcBusOption {
  id: string;
  routeNumber: string;
  lineName: string;
  headsign: string;
  boardingStop: string;
  alightingStop: string;
  departureTimeText: string;
  arrivalTimeText: string;
  minutesAway: number | null;
  stopCount: number;
  totalDurationText: string;
  distanceKm: number;
  walkMinutes: number;
  fareText?: string;
  fareComparison?: FareComparison;
  dataSource: 'BMTC Live' | 'Google Transit';
  scheduleNote?: string;
  liveBusCount?: number;
  liveVehicles?: BmtcLiveVehicle[];
  legs: TransitLeg[];
  summaryText: string;
}

export type SupportTicketCategory =
  | 'staff_driving'
  | 'ticketing_service'
  | 'emergency_harassment';

export interface SupportTicketRecord {
  id: string;
  referenceId: string;
  category: SupportTicketCategory;
  isEmergency: boolean;
  issueTitle: string;
  summary: string;
  routeNumber?: string;
  busRegNumber?: string;
  locationStop?: string;
  safetyGuidance?: string;
  portalUrl: string;
  createdAt: number;
}

export interface LostFoundRecord {
  id: string;
  referenceId: string;
  itemDescription: string;
  routeNumber?: string;
  busRegNumber?: string;
  boardingStop?: string;
  alightingStop?: string;
  depotName: string;
  portalUrl: string;
  createdAt: number;
}

export interface BookingDraftPayload {
  id: string;
  bookingKind: 'ticket' | 'daily_pass' | 'monthly_pass';
  serviceTier: 'ordinary' | 'vajra' | 'vayu_vajra';
  title: string;
  routeNumber?: string;
  originStop?: string;
  destinationStop?: string;
  passengerCount: number;
  passengerName?: string;
  passengerPhone?: string;
  kycSource?: 'digilocker' | 'gallery';
  kycDocType?: string;
  kycDocIdMasked?: string;
  fareInr: number;
  status: 'prefilled' | 'paid';
  paymentMethod?: 'UPI' | 'Card';
  ticketCode?: string;
  paidAt?: number;
  createdAt: number;
}

export interface TranscriptEntry {
  id: string;
  speaker: 'caller' | 'assistant' | 'system';
  text: string;
  timestamp: number;
  isFinal: boolean;
}

export type CallFeedItem =
  | {
      id: string;
      kind: 'caller';
      text: string;
      timestamp: number;
      isFinal: boolean;
    }
  | {
      id: string;
      kind: 'routes';
      destination: string;
      origin: UserLocation;
      routes: BmtcBusOption[];
      boardingStops?: NearbyBusStop[];
      timestamp: number;
    }
  | {
      id: string;
      kind: 'pass';
      routeNumber: string;
      fare: FareComparison;
      timestamp: number;
    }
  | {
      id: string;
      kind: 'supportTicket';
      ticket: SupportTicketRecord;
      timestamp: number;
    }
  | {
      id: string;
      kind: 'lostFound';
      report: LostFoundRecord;
      timestamp: number;
    }
  | {
      id: string;
      kind: 'booking';
      booking: BookingDraftPayload;
      timestamp: number;
    };

export interface RecentCallRecord {
  id: string;
  endedAt: number;
  durationSeconds: number;
  origin: UserLocation;
  lastDestination: string;
  feedItems: CallFeedItem[];
}

export interface FrequentDestination {
  id: string;
  destination: string;
  count: number;
  lastOrigin: UserLocation;
  lastRouteSummary: string;
  lastTicketInr: number | null;
  lastUsedAt: number;
}

export interface ShortcutDestination {
  id: string;
  label: string;
  subtitle: string;
  query: string;
  isRecent?: boolean;
}

export type WsClientMessage =
  | {
      type: 'init';
      location: UserLocation;
      initialQuery?: string;
      resumeSummary?: string;
    }
  | { type: 'audio'; data: string }
  | { type: 'text'; text: string }
  | { type: 'updateLocation'; location: UserLocation }
  | { type: 'end' };

export type WsServerMessage =
  | { type: 'ready' }
  | { type: 'audio'; data: string }
  | { type: 'interrupted' }
  | { type: 'inputTranscript'; text: string; isFinal?: boolean }
  | { type: 'outputTranscript'; text: string; isFinal?: boolean }
  | { type: 'turnComplete' }
  | { type: 'toolStatus'; status: 'searching' | 'done'; query?: string }
  | {
      type: 'busRoutes';
      destination: string;
      origin?: UserLocation;
      routes: BmtcBusOption[];
      nearbyStops?: string[];
      boardingStops?: NearbyBusStop[];
    }
  | { type: 'passComparison'; routeNumber: string; fare: FareComparison }
  | { type: 'supportTicket'; ticket: SupportTicketRecord }
  | { type: 'lostFound'; report: LostFoundRecord }
  | { type: 'bookingPrefill'; booking: BookingDraftPayload }
  | { type: 'quotaExceeded' }
  | { type: 'error'; message: string };
