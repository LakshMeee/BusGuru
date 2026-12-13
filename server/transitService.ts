import type {
  BmtcBusOption,
  BmtcLiveVehicle,
  FareComparison,
  NearbyBusStop,
  TransitLeg,
  UserLocation,
} from '../src/types/transit.ts';
import { deduplicateBusOptions } from '../src/utils/routeGrouping.ts';

const BENGALURU_CENTER = { lat: 12.9716, lng: 77.5946 };
const BMTC_WEBAPI_BASE = 'https://bmtcmobileapi.karnataka.gov.in/WebAPI';

export interface RouteLookupResult {
  destinationName: string;
  destinationAddress: string;
  resolvedOrigin?: UserLocation;
  routes: BmtcBusOption[];
  nearbyStops: string[];
  boardingStops?: NearbyBusStop[];
  scheduleNote?: string;
  needsClarification?: boolean;
  suggestedLandmarks?: string[];
  quotaExceeded?: boolean;
  error?: string;
}

export interface ReverseGeocodeResult {
  label: string;
  isInBengaluru: boolean;
  quotaExceeded?: boolean;
}

const routeCache = new Map<string, { expiresAt: number; result: RouteLookupResult }>();
const nearbyStopsCache = new Map<
  string,
  { expiresAt: number; stops: NearbyBusStop[] }
>();
let quotaLatched = false;
let bmtcApiCooldownUntil = 0;

function getMapsApiKey(): string {
  return (
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    ''
  );
}

export function isInsideBengaluru(lat: number, lng: number): boolean {
  return lat >= 12.70 && lat <= 13.25 && lng >= 77.30 && lng <= 77.90;
}

function formatIstTime(isoString?: string): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

function parseDurationSeconds(durationStr?: string): number {
  if (!durationStr) return 0;
  const match = durationStr.match(/^(\d+(?:\.\d+)?)s$/);
  return match ? Math.round(Number(match[1])) : 0;
}

function formatDurationMinutes(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs = 3500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchBmtcNearbyStops(
  lat: number,
  lng: number
): Promise<string[]> {
  if (!isInsideBengaluru(lat, lng) || Date.now() < bmtcApiCooldownUntil) {
    return [];
  }
  try {
    const res = await fetchWithTimeout(
      `${BMTC_WEBAPI_BASE}/FindNearByBusStop_v2`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          lan: 'en',
        },
        body: JSON.stringify({ latitude: lat, longitude: lng }),
      },
      800
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      data?: Array<{ stationName?: string; stopname?: string; name?: string }>;
      Message?: string;
    };
    const items = Array.isArray(data?.data) ? data.data : [];
    const names = items
      .map((s) => s.stationName || s.stopname || s.name || '')
      .filter(Boolean);
    return Array.from(new Set(names)).slice(0, 5);
  } catch {
    bmtcApiCooldownUntil = Date.now() + 5 * 60 * 1000;
    return [];
  }
}

function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function normalizeStopKey(name: string): string {
  return name
    .toLowerCase()
    .split('/')[0]
    .replace(/\bjayanagara\b/g, 'jayanagar')
    .replace(/\bbus\s*(stop|stand|station)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export async function findNearbyBusStopsWithCoords(
  lat: number,
  lng: number
): Promise<{ stops: NearbyBusStop[]; quotaExceeded?: boolean }> {
  const inBlr = isInsideBengaluru(lat, lng);
  const queryLat = inBlr ? lat : 12.9756;
  const queryLng = inBlr ? lng : 77.6066;
  const cacheKey = `v2:${queryLat.toFixed(3)},${queryLng.toFixed(3)}`;

  const cached = nearbyStopsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { stops: cached.stops };
  }

  const hubFallback = (): NearbyBusStop[] =>
    BENGALURU_HUB_FAST_MATCH.map((hub) => ({
      id: `hub-${hub.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: hub.name,
      lat: hub.lat,
      lng: hub.lng,
      distanceMeters: inBlr
        ? haversineMeters(queryLat, queryLng, hub.lat, hub.lng)
        : undefined,
    }))
      .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0))
      .slice(0, 6);

  const apiKey = getMapsApiKey();
  if (!apiKey || quotaLatched) {
    return { stops: hubFallback(), quotaExceeded: quotaLatched };
  }

  try {
    const res = await fetchWithTimeout(
      'https://places.googleapis.com/v1/places:searchNearby',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'places.id,places.displayName,places.location',
        },
        body: JSON.stringify({
          includedTypes: ['bus_stop', 'bus_station'],
          maxResultCount: 10,
          rankPreference: 'DISTANCE',
          locationRestriction: {
            circle: {
              center: { latitude: queryLat, longitude: queryLng },
              radius: 2000,
            },
          },
        }),
      },
      4500
    );

    if (res.status === 429) {
      quotaLatched = true;
      return { stops: hubFallback(), quotaExceeded: true };
    }

    if (!res.ok) {
      console.warn(`[transitService] Places searchNearby failed with HTTP ${res.status}`);
      return { stops: hubFallback() };
    }

    const json = (await res.json()) as {
      places?: Array<{
        id?: string;
        displayName?: { text?: string };
        location?: { latitude?: number; longitude?: number };
      }>;
    };

    const seenKeys = new Set<string>();
    const stops: NearbyBusStop[] = [];
    for (const p of json.places ?? []) {
      const name = p.displayName?.text?.trim();
      const sLat = p.location?.latitude;
      const sLng = p.location?.longitude;
      if (!name || typeof sLat !== 'number' || typeof sLng !== 'number') continue;
      const normKey = normalizeStopKey(name);
      const isCloseDuplicate = stops.some(
        (existing) =>
          normalizeStopKey(existing.name) === normKey ||
          (haversineMeters(existing.lat, existing.lng, sLat, sLng) < 90 &&
            (normKey.includes(normalizeStopKey(existing.name)) ||
              normalizeStopKey(existing.name).includes(normKey)))
      );
      if (seenKeys.has(normKey) || isCloseDuplicate) continue;
      seenKeys.add(normKey);
      stops.push({
        id: p.id || `stop-${stops.length}`,
        name,
        lat: sLat,
        lng: sLng,
        distanceMeters: inBlr
          ? haversineMeters(queryLat, queryLng, sLat, sLng)
          : undefined,
      });
      if (stops.length >= 6) break;
    }

    const finalStops = stops.length > 0 ? stops : hubFallback();
    nearbyStopsCache.set(cacheKey, {
      expiresAt: Date.now() + 10 * 60 * 1000,
      stops: finalStops,
    });
    return { stops: finalStops };
  } catch {
    return { stops: hubFallback() };
  }
}

async function fetchBmtcLiveForRoute(
  routeNumber: string
): Promise<{ liveBusCount: number; vehicles: BmtcLiveVehicle[] } | null> {
  if (!routeNumber || routeNumber === 'BMTC' || Date.now() < bmtcApiCooldownUntil) {
    return null;
  }
  try {
    const searchRes = await fetchWithTimeout(
      `${BMTC_WEBAPI_BASE}/SearchRoute_v2`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          lan: 'en',
        },
        body: JSON.stringify({ routetext: routeNumber }),
      },
      750
    );
    if (!searchRes.ok) return null;
    const searchJson = (await searchRes.json()) as {
      data?: Array<{ routeid?: number; routeno?: string }>;
    };
    const match = (searchJson.data ?? []).find(
      (r) =>
        r.routeno &&
        r.routeno.replace(/\s+/g, '').toLowerCase() ===
          routeNumber.replace(/\s+/g, '').toLowerCase()
    );
    const routeId = match?.routeid ?? searchJson.data?.[0]?.routeid;
    if (!routeId) return null;

    const detailsRes = await fetchWithTimeout(
      `${BMTC_WEBAPI_BASE}/SearchByRouteDetails_v4`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          lan: 'en',
        },
        body: JSON.stringify({ routeid: routeId }),
      },
      750
    );
    if (!detailsRes.ok) return null;
    const detailsJson = (await detailsRes.json()) as {
      up?: { data?: Array<{ vehiclenumber?: string; vehicle_no?: string; eta?: string }> };
      down?: { data?: Array<{ vehiclenumber?: string; vehicle_no?: string; eta?: string }> };
      data?: Array<{ vehiclenumber?: string; vehicle_no?: string }>;
    };

    const rawVehicles = [
      ...(detailsJson.up?.data ?? []),
      ...(detailsJson.down?.data ?? []),
      ...(detailsJson.data ?? []),
    ];
    const vehicles: BmtcLiveVehicle[] = rawVehicles
      .map((v) => ({
        vehicleNo: v.vehiclenumber || v.vehicle_no || '',
      }))
      .filter((v) => Boolean(v.vehicleNo))
      .slice(0, 4);

    if (vehicles.length === 0) return null;
    return {
      liveBusCount: rawVehicles.length,
      vehicles,
    };
  } catch {
    bmtcApiCooldownUntil = Date.now() + 5 * 60 * 1000;
    return null;
  }
}

export async function reverseGeocodeLocation(
  lat: number,
  lng: number
): Promise<ReverseGeocodeResult> {
  const inBlr = isInsideBengaluru(lat, lng);
  const apiKey = getMapsApiKey();
  if (!apiKey || quotaLatched) {
    return {
      label: inBlr ? 'Bengaluru (Current GPS)' : 'Outside Bengaluru',
      isInBengaluru: inBlr,
      quotaExceeded: quotaLatched,
    };
  }

  try {
    const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    url.searchParams.set('latlng', `${lat},${lng}`);
    url.searchParams.set('language', 'en');
    url.searchParams.set('key', apiKey);

    const res = await fetchWithTimeout(url.toString(), { method: 'GET' }, 4500);
    if (res.status === 429) {
      quotaLatched = true;
      return {
        label: inBlr ? 'Bengaluru (GPS)' : 'Current GPS',
        isInBengaluru: inBlr,
        quotaExceeded: true,
      };
    }

    const data = (await res.json()) as {
      status?: string;
      results?: Array<{
        formatted_address?: string;
        address_components?: Array<{ long_name: string; types: string[] }>;
      }>;
    };

    if (data.status === 'OVER_QUERY_LIMIT') {
      quotaLatched = true;
      return {
        label: inBlr ? 'Bengaluru (GPS)' : 'Current GPS',
        isInBengaluru: inBlr,
        quotaExceeded: true,
      };
    }

    const first = data.results?.[0];
    if (!first) {
      if (data.status && data.status !== 'OK' && data.status !== 'ZERO_RESULTS') {
        console.warn(`[transitService] Geocoding returned status=${data.status}`);
      }
      if (inBlr) {
        const nearby = await findNearbyBusStopsWithCoords(lat, lng);
        const topStop = nearby.stops[0]?.name;
        if (topStop) {
          return {
            label: `Near ${topStop}, Bengaluru`,
            isInBengaluru: true,
          };
        }
      }
      return {
        label: inBlr ? 'Bengaluru (Current GPS)' : 'Current Location',
        isInBengaluru: inBlr,
      };
    }

    const comps = first.address_components ?? [];
    const sublocality = comps.find(
      (c) =>
        c.types.includes('sublocality_level_1') ||
        c.types.includes('neighborhood')
    )?.long_name;
    const locality = comps.find((c) => c.types.includes('locality'))?.long_name;
    const label =
      sublocality && locality
        ? `${sublocality}, ${locality}`
        : sublocality || locality || first.formatted_address?.split(',').slice(0, 2).join(', ') || 'Current Location';

    return { label, isInBengaluru: inBlr };
  } catch {
    if (inBlr) {
      const nearby = await findNearbyBusStopsWithCoords(lat, lng);
      const topStop = nearby.stops[0]?.name;
      if (topStop) {
        return {
          label: `Near ${topStop}, Bengaluru`,
          isInBengaluru: true,
        };
      }
    }
    return {
      label: inBlr ? 'Bengaluru (Current GPS)' : 'Current Location',
      isInBengaluru: inBlr,
    };
  }
}

const BENGALURU_HUB_FAST_MATCH: Array<{
  keys: string[];
  name: string;
  address: string;
  lat: number;
  lng: number;
}> = [
  { keys: ['silk board', 'central silk board', 'silkboard'], name: 'Central Silk Board', address: 'Silk Board Junction, Bengaluru', lat: 12.9177, lng: 77.6238 },
  { keys: ['majestic', 'kbs', 'kempegowda bus station'], name: 'Kempegowda Bus Station (Majestic)', address: 'Majestic, Bengaluru', lat: 12.9767, lng: 77.5713 },
  { keys: ['electronic city', 'e city', 'ecity'], name: 'Electronic City Phase 1', address: 'Electronic City, Bengaluru', lat: 12.8452, lng: 77.6602 },
  { keys: ['airport', 'kia', 'kempegowda international airport', 'blr airport', 'devanahalli airport'], name: 'Kempegowda International Airport (BLR)', address: 'Devanahalli, Bengaluru', lat: 13.1986, lng: 77.7066 },
  { keys: ['indiranagar', 'indira nagar'], name: 'Indiranagar', address: 'Indiranagar 100ft Rd, Bengaluru', lat: 12.9784, lng: 77.6408 },
  { keys: ['koramangala', 'kormangala'], name: 'Koramangala', address: 'Koramangala, Bengaluru', lat: 12.9352, lng: 77.6245 },
  { keys: ['whitefield', 'hope farm'], name: 'Whitefield', address: 'Whitefield Main Rd, Bengaluru', lat: 12.9698, lng: 77.7500 },
  { keys: ['marathahalli', 'marthahalli', 'marathalli'], name: 'Marathahalli Bridge', address: 'Marathahalli, Bengaluru', lat: 12.9592, lng: 77.6974 },
  { keys: ['hebbal'], name: 'Hebbal Flyover', address: 'Hebbal, Bengaluru', lat: 13.0358, lng: 77.5970 },
  { keys: ['yeshwanthpur', 'yeswanthpur', 'yeshwantpur'], name: 'Yeshwanthpur TTMC', address: 'Yeshwanthpur, Bengaluru', lat: 13.0250, lng: 77.5492 },
  { keys: ['mg road', 'mahatma gandhi road'], name: 'MG Road', address: 'MG Road, Bengaluru', lat: 12.9756, lng: 77.6066 },
  { keys: ['banashankari', 'bsk'], name: 'Banashankari TTMC', address: 'Banashankari, Bengaluru', lat: 12.9255, lng: 77.5468 },
  { keys: ['jayanagar', 'jayanagar 4th block'], name: 'Jayanagar 4th Block', address: 'Jayanagar 4th Block Bus Stand, Bengaluru', lat: 12.9254, lng: 77.5841 },
  { keys: ['hsr layout', 'hsr'], name: 'HSR Layout BDA Complex', address: 'HSR Layout, Bengaluru', lat: 12.9121, lng: 77.6446 },
  { keys: ['btm layout', 'btm'], name: 'BTM Layout', address: 'BTM 2nd Stage, Bengaluru', lat: 12.9166, lng: 77.6101 },
  { keys: ['tin factory', 'k r puram', 'kr puram'], name: 'KR Puram / Tin Factory', address: 'KR Puram, Bengaluru', lat: 12.9968, lng: 77.6611 },
  { keys: ['shivajinagar'], name: 'Shivajinagar Bus Stand', address: 'Shivajinagar, Bengaluru', lat: 12.9857, lng: 77.6057 },
  { keys: ['kr market', 'city market'], name: 'KR Market', address: 'Kalasipalya / KR Market, Bengaluru', lat: 12.9635, lng: 77.5754 },
  { keys: ['bellandur', 'ecospace'], name: 'Bellandur / Ecospace', address: 'Outer Ring Rd, Bellandur, Bengaluru', lat: 12.9279, lng: 77.6762 },
  { keys: ['sarjapur'], name: 'Sarjapur', address: 'Sarjapur, Bengaluru', lat: 12.8576, lng: 77.7864 },
  { keys: ['meenakshi mall', 'iimb', 'bannerghatta national park', 'bannerghatta zoo'], name: 'Bannerghatta (IIMB / Meenakshi Mall)', address: 'Bannerghatta Rd, Bengaluru', lat: 12.8933, lng: 77.5976 },
  { keys: ['mekhri circle', 'meghri circle'], name: 'Mekhri Circle', address: 'Sadashivanagar, Bengaluru', lat: 13.0117, lng: 77.5832 },
  { keys: ['kengeri', 'kengeri ttmc'], name: 'Kengeri TTMC', address: 'Kengeri, Bengaluru', lat: 12.9175, lng: 77.4827 },
  { keys: ['yelahanka'], name: 'Yelahanka', address: 'Yelahanka New Town, Bengaluru', lat: 13.1007, lng: 77.5963 },
  { keys: ['vijayanagar', 'vijaynagar'], name: 'Vijayanagar TTMC', address: 'Vijayanagar, Bengaluru', lat: 12.9719, lng: 77.5332 },
];

const VAGUE_CORRIDOR_SUGGESTIONS: Array<{
  keys: string[];
  label: string;
  landmarks: string[];
}> = [
  {
    keys: ['kanakapura road', 'kanakapura rd', 'kanakpura road', 'kanakpura rd', 'kanakapura main road'],
    label: 'Kanakapura Road',
    landmarks: ['Banashankari', 'JP Nagar', 'Konanakunte Cross', 'Vajarahalli', 'Art of Living'],
  },
  {
    keys: ['bannerghatta road', 'bannerghatta rd', 'bannerghatta main road', 'bg road'],
    label: 'Bannerghatta Road',
    landmarks: ['Dairy Circle', 'Jayadeva Hospital', 'IIMB', 'Meenakshi Mall'],
  },
  {
    keys: ['outer ring road', 'orr', 'ring road'],
    label: 'Outer Ring Road',
    landmarks: ['Silk Board', 'Bellandur', 'Marathahalli', 'KR Puram', 'Hebbal'],
  },
  {
    keys: ['hosur road', 'hosur rd', 'hosur main road'],
    label: 'Hosur Road',
    landmarks: ['Madiwala', 'Silk Board', 'Bommanahalli', 'Electronic City'],
  },
  {
    keys: ['mysore road', 'mysore rd', 'mysuru road'],
    label: 'Mysore Road',
    landmarks: ['Vijayanagar', 'Nayandahalli', 'RR Nagar', 'Kengeri'],
  },
  {
    keys: ['tumkur road', 'tumkur rd', 'tumakuru road'],
    label: 'Tumkur Road',
    landmarks: ['Yeshwanthpur', 'Gorguntepalya', 'Peenya', 'Jalahalli Cross'],
  },
  {
    keys: ['sarjapur road', 'sarjapur rd', 'sarjapur main road'],
    label: 'Sarjapur Road',
    landmarks: ['Iblur', 'Bellandur Gate', 'Kaikondrahalli', 'Wipro Gate'],
  },
  {
    keys: ['old airport road', 'airport road', 'hal road'],
    label: 'Old Airport Road',
    landmarks: ['Domlur', 'HAL', 'Marathahalli'],
  },
  {
    keys: ['bellary road', 'ballari road', 'airport highway'],
    label: 'Bellary Road',
    landmarks: ['Mekhri Circle', 'Hebbal', 'Yelahanka'],
  },
  {
    keys: ['old madras road', 'omr'],
    label: 'Old Madras Road',
    landmarks: ['Indiranagar', 'Baiyappanahalli', 'KR Puram'],
  },
  {
    keys: ['magadi road', 'magadi main road'],
    label: 'Magadi Road',
    landmarks: ['Rajajinagar', 'Toll Gate', 'Kamakshipalya'],
  },
];

function matchVagueCorridor(query: string): { label: string; landmarks: string[] } | null {
  const norm = query
    .toLowerCase()
    .replace(/,?\s*(bengaluru|bangalore|karnataka|india)\b/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const hit = VAGUE_CORRIDOR_SUGGESTIONS.find((c) => c.keys.includes(norm));
  return hit ? { label: hit.label, landmarks: hit.landmarks } : null;
}

async function resolveBengaluruDestination(
  query: string,
  apiKey: string
): Promise<{
  lat: number;
  lng: number;
  name: string;
  address: string;
  quotaExceeded?: boolean;
  error?: string;
} | null> {
  const normalized = query
    .toLowerCase()
    .replace(/,?\s*(bengaluru|bangalore|karnataka|india)\b/gi, '')
    .replace(/\b(bus stand|bus stop|bus station|ttmc|junction|flyover|circle|metro station)\b/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const fastMatch =
    BENGALURU_HUB_FAST_MATCH.find((hub) =>
      hub.keys.some((k) => normalized === k)
    ) ||
    BENGALURU_HUB_FAST_MATCH.find((hub) =>
      hub.keys.some((k) => k.length >= 5 && normalized.includes(k))
    );
  if (fastMatch) {
    return {
      lat: fastMatch.lat,
      lng: fastMatch.lng,
      name: fastMatch.name,
      address: fastMatch.address,
    };
  }

  if (quotaLatched) {
    return {
      lat: BENGALURU_CENTER.lat,
      lng: BENGALURU_CENTER.lng,
      name: query,
      address: 'Bengaluru',
      quotaExceeded: true,
      error: 'Google Maps API quota exceeded.',
    };
  }

  const trimmed = query.trim();
  const textQuery = /bengaluru|bangalore/i.test(trimmed)
    ? trimmed
    : `${trimmed}, Bengaluru, Karnataka`;

  const res = await fetchWithTimeout(
    'https://places.googleapis.com/v1/places:searchText',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.location',
      },
      body: JSON.stringify({
        textQuery,
        regionCode: 'IN',
        maxResultCount: 3,
        locationBias: {
          circle: {
            center: {
              latitude: BENGALURU_CENTER.lat,
              longitude: BENGALURU_CENTER.lng,
            },
            radius: 35000,
          },
        },
      }),
    },
    5500
  );

  if (res.status === 429) {
    quotaLatched = true;
    return {
      lat: 0,
      lng: 0,
      name: trimmed,
      address: '',
      quotaExceeded: true,
      error: 'Google Maps Places quota reached.',
    };
  }

  if (res.status === 403 || res.status === 400 || !res.ok) {
    const errText = await res.text();
    console.error(`[transitService] Places searchText failed (${res.status}): ${errText.slice(0, 200)}`);
    const hint =
      res.status === 403
        ? ' Check that Places API (New) and billing are enabled and the key does not use HTTP-referrer restrictions.'
        : '';
    return {
      lat: 0,
      lng: 0,
      name: trimmed,
      address: '',
      error: `Places search failed (${res.status}): ${errText.slice(0, 140)}${hint}`,
    };
  }

  const json = (await res.json()) as {
    places?: Array<{
      displayName?: { text?: string };
      formattedAddress?: string;
      location?: { latitude?: number; longitude?: number };
    }>;
    error?: { status?: string; message?: string };
  };

  if (json.error?.status === 'RESOURCE_EXHAUSTED') {
    quotaLatched = true;
    return {
      lat: 0,
      lng: 0,
      name: trimmed,
      address: '',
      quotaExceeded: true,
      error: 'Google Maps Places quota reached.',
    };
  }

  const place = json.places?.[0];
  if (!place?.location?.latitude || !place?.location?.longitude) {
    return null;
  }

  return {
    lat: place.location.latitude,
    lng: place.location.longitude,
    name: place.displayName?.text || trimmed,
    address: place.formattedAddress || 'Bengaluru, Karnataka',
  };
}

interface ComputeRoutesResponse {
  routes?: Array<{
    duration?: string;
    distanceMeters?: number;
    travelAdvisory?: {
      transitFare?: {
        currencyCode?: string;
        units?: string;
        nanos?: number;
      };
    };
    localizedValues?: {
      duration?: { text?: string };
      distance?: { text?: string };
      transitFare?: { text?: string };
    };
    legs?: Array<{
      duration?: string;
      distanceMeters?: number;
      steps?: Array<{
        travelMode?: string;
        staticDuration?: string;
        distanceMeters?: number;
        localizedValues?: {
          staticDuration?: { text?: string };
          distance?: { text?: string };
        };
        navigationInstruction?: { instructions?: string };
        transitDetails?: {
          headsign?: string;
          stopCount?: number;
          stopDetails?: {
            departureStop?: {
              name?: string;
              location?: { latLng?: { latitude?: number; longitude?: number } };
            };
            arrivalStop?: {
              name?: string;
              location?: { latLng?: { latitude?: number; longitude?: number } };
            };
            departureTime?: string;
            arrivalTime?: string;
          };
          localizedValues?: {
            departureTime?: { time?: { text?: string } };
            arrivalTime?: { time?: { text?: string } };
          };
          transitLine?: {
            name?: string;
            nameShort?: string;
            vehicle?: { type?: string; name?: { text?: string } };
          };
        };
      }>;
    }>;
  }>;
  error?: { status?: string; message?: string; code?: number };
}

function getNextMorningIstIso(): string {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const targetIst = new Date(istNow);
  targetIst.setUTCHours(8, 0, 0, 0);
  if (targetIst.getTime() <= istNow.getTime()) {
    targetIst.setUTCDate(targetIst.getUTCDate() + 1);
  }
  return new Date(targetIst.getTime() - istOffsetMs).toISOString();
}

async function callComputeRoutes(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number,
  apiKey: string,
  departureTimeIso?: string,
  allowedTravelModes: Array<'BUS' | 'SUBWAY'> = ['BUS']
): Promise<{ data?: ComputeRoutesResponse; status: number; quotaExceeded?: boolean; error?: string }> {
  const body: Record<string, unknown> = {
    origin: {
      location: { latLng: { latitude: originLat, longitude: originLng } },
    },
    destination: {
      location: { latLng: { latitude: destLat, longitude: destLng } },
    },
    travelMode: 'TRANSIT',
    computeAlternativeRoutes: true,
    transitPreferences: {
      allowedTravelModes,
      routingPreference: 'FEWER_TRANSFERS',
    },
    languageCode: 'en-IN',
    units: 'METRIC',
  };

  if (departureTimeIso) {
    body.departureTime = departureTimeIso;
  }

  const res = await fetchWithTimeout(
    'https://routes.googleapis.com/directions/v2:computeRoutes',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'routes.duration,routes.distanceMeters,routes.localizedValues,routes.travelAdvisory.transitFare,routes.legs.duration,routes.legs.distanceMeters,routes.legs.steps.travelMode,routes.legs.steps.staticDuration,routes.legs.steps.distanceMeters,routes.legs.steps.localizedValues,routes.legs.steps.navigationInstruction,routes.legs.steps.transitDetails',
      },
      body: JSON.stringify(body),
    },
    6500
  );

  if (res.status === 429) {
    quotaLatched = true;
    return { status: 429, quotaExceeded: true, error: 'Google Maps Routes API quota reached.' };
  }

  const data = (await res.json()) as ComputeRoutesResponse;
  if (data.error?.status === 'RESOURCE_EXHAUSTED') {
    quotaLatched = true;
    return { status: 429, quotaExceeded: true, error: 'Google Maps Routes API quota reached.' };
  }

  if (res.status === 403 || res.status === 400 || !res.ok) {
    const msg = data.error?.message || `Routes API error (${res.status})`;
    console.error(`[transitService] Routes computeRoutes failed (${res.status}): ${msg}`);
    const hint =
      res.status === 403
        ? ' Check that Routes API and billing are enabled and the key does not use HTTP-referrer restrictions.'
        : '';
    return {
      status: res.status,
      error: `${msg}${hint}`,
    };
  }

  return { status: res.status, data };
}

function estimateOrdinaryTicketInr(distanceKm: number): number {
  if (distanceKm <= 2) return 10;
  if (distanceKm <= 4) return 15;
  if (distanceKm <= 6) return 20;
  if (distanceKm <= 8) return 25;
  if (distanceKm <= 12) return 30;
  if (distanceKm <= 16) return 35;
  if (distanceKm <= 20) return 40;
  return 45;
}

function estimateVajraTicketInr(distanceKm: number): number {
  if (distanceKm <= 2) return 20;
  if (distanceKm <= 5) return 30;
  if (distanceKm <= 8) return 40;
  if (distanceKm <= 12) return 55;
  if (distanceKm <= 16) return 70;
  if (distanceKm <= 20) return 80;
  return 90;
}

function estimateVayuVajraTicketInr(distanceKm: number): number {
  if (distanceKm <= 10) return 120;
  if (distanceKm <= 20) return 200;
  if (distanceKm <= 30) return 275;
  if (distanceKm <= 40) return 340;
  return 425;
}

function computeBmtcFareComparison(
  routeNumber: string,
  distanceKm: number,
  apiFareUnits?: number
): FareComparison {
  const upper = routeNumber.toUpperCase();
  const isVayuVajra = /\bKIA[-\s]?\d+/i.test(upper);
  const isVajra = !isVayuVajra && (/\bV[-\s]?\d+/i.test(upper) || /\bMF[-\s]?\d+/i.test(upper) || /\bAC\b/i.test(upper));
  const isMetro = upper.includes('METRO') && !/\d/.test(upper);

  if (isMetro) {
    const single = apiFareUnits && apiFareUnits > 0 ? apiFareUnits : Math.min(60, Math.max(10, Math.round(distanceKm * 3)));
    return {
      serviceTier: 'metro',
      tierLabel: 'Namma Metro',
      singleTicketInr: single,
      roundTripInr: single * 2,
      dailyPassInr: null,
      dailyPassLabel: null,
      monthlyPassInr: 1200,
      monthlyPassLabel: 'BMTC Ordinary Monthly',
      fareSource: apiFareUnits ? 'Google Transit' : 'BMTC Slab Estimate',
      recommendation: `Single Metro fare ~₹${single}. NCMC/Metro smart card gives 5% discount.`,
    };
  }

  if (isVayuVajra) {
    const single = apiFareUnits && apiFareUnits > 0 ? apiFareUnits : estimateVayuVajraTicketInr(distanceKm);
    const roundTrip = single * 2;
    return {
      serviceTier: 'vayu_vajra',
      tierLabel: 'Vayu Vajra AC (Airport)',
      singleTicketInr: single,
      roundTripInr: roundTrip,
      dailyPassInr: null,
      dailyPassLabel: 'Not valid on KIA',
      monthlyPassInr: 4000,
      monthlyPassLabel: 'Vayu Vajra Gold Monthly',
      fareSource: apiFareUnits ? 'Google Transit' : 'BMTC Slab Estimate',
      recommendation: `Daily passes exclude KIA airport buses. Gold Monthly Pass (₹4,000) pays off at ${Math.ceil(4000 / single)}+ airport rides/month.`,
    };
  }

  if (isVajra) {
    const single = apiFareUnits && apiFareUnits > 0 ? apiFareUnits : estimateVajraTicketInr(distanceKm);
    const roundTrip = single * 2;
    const dailyPass = 140;
    const ridesToBreakEvenDay = Math.ceil(dailyPass / single);
    const monthlyPass = 2000;
    const roundTripsPerMonth = Math.ceil(monthlyPass / roundTrip);
    const recommendation =
      roundTrip >= dailyPass
        ? `Get the Vajra Day Pass (₹140) — it saves ₹${roundTrip - dailyPass} on a round trip.`
        : `Stick to single tickets (₹${single}, round trip ₹${roundTrip}) — cheaper than the ₹140 Vajra Day Pass unless taking ${ridesToBreakEvenDay}+ rides today.`;

    return {
      serviceTier: 'vajra',
      tierLabel: 'Vajra AC',
      singleTicketInr: single,
      roundTripInr: roundTrip,
      dailyPassInr: dailyPass,
      dailyPassLabel: 'Vajra Day Pass',
      monthlyPassInr: monthlyPass,
      monthlyPassLabel: 'Vajra Monthly',
      fareSource: apiFareUnits ? 'Google Transit' : 'BMTC Slab Estimate',
      recommendation,
    };
  }

  const single = apiFareUnits && apiFareUnits > 0 ? apiFareUnits : estimateOrdinaryTicketInr(distanceKm);
  const roundTrip = single * 2;
  const dailyPass = 80;
  const ridesToBreakEvenDay = Math.ceil(dailyPass / single);
  const monthlyPass = 1200;
  const recommendation =
    roundTrip >= dailyPass
      ? `Get the Ordinary Day Pass (₹80) — it saves ₹${roundTrip - dailyPass} on a round trip.`
      : `Stick to single tickets (₹${single}, round trip ₹${roundTrip}) — cheaper than the ₹80 Day Pass unless taking ${ridesToBreakEvenDay}+ rides today.`;

  return {
    serviceTier: 'ordinary',
    tierLabel: 'Ordinary Non-AC',
    singleTicketInr: single,
    roundTripInr: roundTrip,
    dailyPassInr: dailyPass,
    dailyPassLabel: 'Ordinary Day Pass',
    monthlyPassInr: monthlyPass,
    monthlyPassLabel: 'Ordinary Monthly',
    fareSource: apiFareUnits ? 'Google Transit' : 'BMTC Slab Estimate',
    recommendation,
  };
}

export async function lookupBmtcRoutes(
  origin: UserLocation,
  destinationQuery: string,
  originQuery?: string
): Promise<RouteLookupResult> {
  const apiKey = getMapsApiKey();
  const cleanDest = destinationQuery.trim();
  const cleanOriginQuery = originQuery?.trim() || '';
  const cacheKey = `${cleanOriginQuery || `${origin.lat.toFixed(3)},${origin.lng.toFixed(3)}`}->${cleanDest.toLowerCase()}`;
  const cached = routeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  if (!apiKey) {
    console.error('[transitService] Google Maps API key is not configured (VITE_GOOGLE_MAPS_API_KEY / GOOGLE_MAPS_API_KEY missing).');
    return {
      destinationName: cleanDest,
      destinationAddress: 'Bengaluru',
      routes: [],
      nearbyStops: [],
      error: 'Google Maps API key is not configured.',
    };
  }

  if (quotaLatched) {
    return {
      destinationName: cleanDest,
      destinationAddress: 'Bengaluru',
      routes: [],
      nearbyStops: [],
      quotaExceeded: true,
      error: 'Google Maps API quota reached.',
    };
  }

  const corridor = matchVagueCorridor(cleanDest);
  if (corridor) {
    return {
      destinationName: corridor.label,
      destinationAddress: 'Bengaluru',
      routes: [],
      nearbyStops: [],
      needsClarification: true,
      suggestedLandmarks: corridor.landmarks,
    };
  }

  let effectiveOrigin = isInsideBengaluru(origin.lat, origin.lng)
    ? origin
    : { ...origin, lat: 12.9756, lng: 77.6066, label: 'MG Road, Bengaluru' };
  let originWasOverridden = false;

  if (cleanOriginQuery) {
    const resolvedOrigin = await resolveBengaluruDestination(cleanOriginQuery, apiKey);
    if (resolvedOrigin && !resolvedOrigin.error && !resolvedOrigin.quotaExceeded) {
      effectiveOrigin = {
        lat: resolvedOrigin.lat,
        lng: resolvedOrigin.lng,
        label: resolvedOrigin.name,
        source: 'manual',
        isInBengaluru: true,
      };
      originWasOverridden = true;
    }
  }

  const [destResolved, nearbyStops] = await Promise.all([
    resolveBengaluruDestination(cleanDest, apiKey),
    fetchBmtcNearbyStops(effectiveOrigin.lat, effectiveOrigin.lng),
  ]);

  if (destResolved?.quotaExceeded) {
    return {
      destinationName: cleanDest,
      destinationAddress: 'Bengaluru',
      routes: [],
      nearbyStops,
      quotaExceeded: true,
      error: destResolved.error,
    };
  }

  if (!destResolved) {
    return {
      destinationName: cleanDest,
      destinationAddress: 'Bengaluru',
      routes: [],
      nearbyStops,
      needsClarification: true,
      error: `Could not locate "${cleanDest}" in Bengaluru.`,
    };
  }

  if (destResolved.error) {
    return {
      destinationName: cleanDest,
      destinationAddress: 'Bengaluru',
      routes: [],
      nearbyStops,
      error: destResolved.error,
    };
  }

  let scheduleNote: string | undefined;
  let routesResp = await callComputeRoutes(
    effectiveOrigin.lat,
    effectiveOrigin.lng,
    destResolved.lat,
    destResolved.lng,
    apiKey
  );

  if (routesResp.quotaExceeded) {
    return {
      destinationName: destResolved.name,
      destinationAddress: destResolved.address,
      routes: [],
      nearbyStops,
      quotaExceeded: true,
      error: routesResp.error,
    };
  }

  if (routesResp.error) {
    return {
      destinationName: destResolved.name,
      destinationAddress: destResolved.address,
      routes: [],
      nearbyStops,
      error: routesResp.error,
    };
  }

  let rawRoutes = routesResp.data?.routes ?? [];

  // Fallback 1: Snap origin to nearest major Bengaluru bus hub automatically if pinpoint had 0 BUS routes
  if (rawRoutes.length === 0) {
    const nearestHub = [...BENGALURU_HUB_FAST_MATCH].sort(
      (a, b) =>
        haversineMeters(effectiveOrigin.lat, effectiveOrigin.lng, a.lat, a.lng) -
        haversineMeters(effectiveOrigin.lat, effectiveOrigin.lng, b.lat, b.lng)
    )[0];
    if (nearestHub) {
      const hubResp = await callComputeRoutes(
        nearestHub.lat,
        nearestHub.lng,
        destResolved.lat,
        destResolved.lng,
        apiKey
      );
      if (!hubResp.error && !hubResp.quotaExceeded && (hubResp.data?.routes?.length ?? 0) > 0) {
        rawRoutes = hubResp.data!.routes!;
        scheduleNote = `From nearest major bus hub (${nearestHub.name})`;
      }
    }
  }

  // Fallback 3: Late-night 8:00 AM IST next-day service
  if (rawRoutes.length === 0) {
    const morningIso = getNextMorningIstIso();
    const morningResp = await callComputeRoutes(
      effectiveOrigin.lat,
      effectiveOrigin.lng,
      destResolved.lat,
      destResolved.lng,
      apiKey,
      morningIso
    );
    if (!morningResp.error && !morningResp.quotaExceeded && (morningResp.data?.routes?.length ?? 0) > 0) {
      rawRoutes = morningResp.data!.routes!;
      scheduleNote = 'No active buses right now — showing next 8:00 AM IST service';
    }
  }

  const parsedOptions: BmtcBusOption[] = [];
  const boardingStopsMap = new Map<string, NearbyBusStop>();

  for (let idx = 0; idx < rawRoutes.length; idx++) {
    const r = rawRoutes[idx];
    const leg = r.legs?.[0];
    if (!leg) continue;

    const steps = leg.steps ?? [];
    const mappedLegs: TransitLeg[] = [];
    let walkSeconds = 0;
    const busLegs: TransitLeg[] = [];
    let hasNonBusTransit = false;

    for (const s of steps) {
      const durSec = parseDurationSeconds(s.staticDuration);
      const durMins = Math.max(1, Math.round(durSec / 60));
      const durText = s.localizedValues?.staticDuration?.text || formatDurationMinutes(durSec);

      if (s.travelMode === 'WALK') {
        walkSeconds += durSec;
        mappedLegs.push({
          mode: 'WALK',
          durationText: durText,
          durationMinutes: durMins,
          distanceText: s.localizedValues?.distance?.text,
          instructions: s.navigationInstruction?.instructions,
        });
      } else if (s.travelMode === 'TRANSIT' && s.transitDetails) {
        const td = s.transitDetails;
        const vType = td.transitLine?.vehicle?.type;
        const lineText = `${td.transitLine?.nameShort || ''} ${td.transitLine?.name || ''}`;
        if (
          vType !== 'BUS' ||
          /\b(namma\s*metro|metro|subway|rail|train|monorail|tram|purple\s*line|green\s*line|yellow\s*line|pink\s*line|blue\s*line)\b/i.test(
            lineText
          )
        ) {
          hasNonBusTransit = true;
          break;
        }
        const routeNo =
          td.transitLine?.nameShort ||
          td.transitLine?.name ||
          'BMTC';

        const depIso = td.stopDetails?.departureTime;
        const arrIso = td.stopDetails?.arrivalTime;
        const depText =
          td.localizedValues?.departureTime?.time?.text || formatIstTime(depIso) || 'Scheduled';
        const arrText =
          td.localizedValues?.arrivalTime?.time?.text || formatIstTime(arrIso) || '';

        const depStopName = td.stopDetails?.departureStop?.name?.trim();
        const depStopCoords = td.stopDetails?.departureStop?.location?.latLng;
        if (
          busLegs.length === 0 &&
          depStopName &&
          typeof depStopCoords?.latitude === 'number' &&
          typeof depStopCoords?.longitude === 'number'
        ) {
          const stopKey = normalizeStopKey(depStopName);
          if (!boardingStopsMap.has(stopKey)) {
            boardingStopsMap.set(stopKey, {
              id: `board-${stopKey}`,
              name: depStopName,
              lat: depStopCoords.latitude,
              lng: depStopCoords.longitude,
              distanceMeters: haversineMeters(
                effectiveOrigin.lat,
                effectiveOrigin.lng,
                depStopCoords.latitude,
                depStopCoords.longitude
              ),
            });
          }
        }

        const tLeg: TransitLeg = {
          mode: 'BUS',
          durationText: durText,
          durationMinutes: durMins,
          distanceText: s.localizedValues?.distance?.text,
          routeNumber: routeNo,
          lineName: td.transitLine?.name || routeNo,
          headsign: td.headsign || destResolved.name,
          boardingStop: depStopName || nearbyStops[0] || effectiveOrigin.label,
          alightingStop: td.stopDetails?.arrivalStop?.name || destResolved.name,
          departureTimeText: depText,
          arrivalTimeText: arrText,
          stopCount: td.stopCount ?? 1,
        };
        mappedLegs.push(tLeg);
        busLegs.push(tLeg);
      }
    }

    if (hasNonBusTransit || busLegs.length === 0) continue;

    const primaryBus = busLegs.find((b) => b.mode === 'BUS') || busLegs[0];
    const firstTransitStep = steps.find((s) => s.transitDetails?.stopDetails?.departureTime);
    const depIsoStr = firstTransitStep?.transitDetails?.stopDetails?.departureTime;
    const depTimeMs = depIsoStr ? new Date(depIsoStr).getTime() : NaN;
    const minutesAway =
      Number.isFinite(depTimeMs)
        ? Math.max(0, Math.round((depTimeMs - Date.now()) / 60000))
        : null;
    const totalSec = parseDurationSeconds(r.duration || leg.duration);
    const totalDurationText =
      r.localizedValues?.duration?.text || formatDurationMinutes(totalSec);
    const totalStops = busLegs.reduce((sum, b) => sum + (b.stopCount ?? 0), 0);
    const distanceKm = Math.max(
      1,
      Math.round(((r.distanceMeters ?? leg.distanceMeters ?? 5000) / 1000) * 10) / 10
    );

    const routeDisplay =
      busLegs.length > 1
        ? busLegs.map((b) => b.routeNumber).join(' → ')
        : primaryBus.routeNumber || 'BMTC';

    const lastTransit = busLegs[busLegs.length - 1];
    const apiFareUnits = r.travelAdvisory?.transitFare?.currencyCode === 'INR'
      ? Number(r.travelAdvisory.transitFare.units ?? 0)
      : 0;
    const fareComparison = computeBmtcFareComparison(
      routeDisplay,
      distanceKm,
      apiFareUnits > 0 ? apiFareUnits : undefined
    );

    parsedOptions.push({
      id: `bmtc-${idx}-${routeDisplay}`,
      routeNumber: routeDisplay,
      lineName: primaryBus.lineName || routeDisplay,
      headsign: primaryBus.headsign || destResolved.name,
      boardingStop: primaryBus.boardingStop || effectiveOrigin.label,
      alightingStop: lastTransit.alightingStop || destResolved.name,
      departureTimeText: primaryBus.departureTimeText || 'Scheduled',
      arrivalTimeText: lastTransit.arrivalTimeText || '',
      minutesAway,
      stopCount: totalStops,
      totalDurationText,
      distanceKm,
      walkMinutes: Math.round(walkSeconds / 60),
      fareText: r.localizedValues?.transitFare?.text || `₹${fareComparison.singleTicketInr}`,
      fareComparison,
      dataSource: 'Google Transit',
      scheduleNote,
      legs: mappedLegs,
      summaryText: `Bus ${routeDisplay} from ${primaryBus.boardingStop} at ${primaryBus.departureTimeText}${minutesAway !== null ? ` (${minutesAway} min away)` : ''} to ${lastTransit.alightingStop}, ${totalStops} stops, total ${totalDurationText}, single ticket ₹${fareComparison.singleTicketInr}.`,
    });
  }

  // Canonical sort: direct routes first, then soonest departing bus, then shortest trip duration
  const parseDurationTextMinutes = (text?: string): number => {
    if (!text) return 9999;
    const hrMatch = text.match(/(\d+)\s*(?:hr|hour)/i);
    const minMatch = text.match(/(\d+)\s*min/i);
    const hrs = hrMatch ? Number(hrMatch[1]) : 0;
    const mins = minMatch ? Number(minMatch[1]) : 0;
    const total = hrs * 60 + mins;
    return total > 0 ? total : 9999;
  };

  parsedOptions.sort((a, b) => {
    const aTransfers = Math.max(0, a.legs.filter((l) => l.mode !== 'WALK').length - 1);
    const bTransfers = Math.max(0, b.legs.filter((l) => l.mode !== 'WALK').length - 1);
    if (aTransfers !== bTransfers) {
      return aTransfers - bTransfers;
    }

    const aWait = typeof a.minutesAway === 'number' ? a.minutesAway : 9999;
    const bWait = typeof b.minutesAway === 'number' ? b.minutesAway : 9999;
    if (aWait !== bWait) {
      return aWait - bWait;
    }

    return (
      parseDurationTextMinutes(a.totalDurationText) -
      parseDurationTextMinutes(b.totalDurationText)
    );
  });

  const dedupedOptions = deduplicateBusOptions(parsedOptions, destResolved.name);

  // Best-effort enrichment from BMTC WebAPI for top route only (skipped if in cooldown)
  const firstPrimaryNumber = dedupedOptions
    .map((o) => o.routeNumber.split(' → ')[0])
    .find((n) => n && n !== 'Namma Metro' && n !== 'BMTC');

  if (firstPrimaryNumber && Date.now() >= bmtcApiCooldownUntil) {
    const hit = await fetchBmtcLiveForRoute(firstPrimaryNumber);
    if (hit) {
      for (const option of dedupedOptions) {
        if (option.routeNumber.split(' → ')[0] === firstPrimaryNumber) {
          option.dataSource = 'BMTC Live';
          option.liveBusCount = hit.liveBusCount;
          option.liveVehicles = hit.vehicles;
        }
      }
    }
  }

  const finalResult: RouteLookupResult = {
    destinationName: destResolved.name,
    destinationAddress: destResolved.address,
    resolvedOrigin: originWasOverridden ? effectiveOrigin : undefined,
    routes: dedupedOptions,
    nearbyStops,
    boardingStops: Array.from(boardingStopsMap.values()).sort(
      (a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0)
    ),
    scheduleNote,
  };

  routeCache.set(cacheKey, {
    expiresAt: Date.now() + 60 * 1000,
    result: finalResult,
  });

  return finalResult;
}
