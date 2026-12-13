import type { BmtcBusOption } from '../types/transit.ts';

export interface ViaGroup {
  key: string;
  viaKey: string;
  title: string;
  isDirect: boolean;
  sourceStop: string;
  etaDuration: string;
  arrivalTimeText: string;
  minTicketInr: number | null;
  maxTicketInr: number | null;
  minWalkMinutes: number;
  buses: BmtcBusOption[];
}

export interface SourceStopGroup {
  sourceKey: string;
  sourceStop: string;
  minWalkMinutes: number;
  optionCount: number;
  viaSubGroups: ViaGroup[];
}

export interface PartitionedRoutes {
  dedupedRoutes: BmtcBusOption[];
  primaryGroup: ViaGroup | null;
  otherSourceGroups: SourceStopGroup[];
  sameStopAlternateCount: number;
  otherRoutesOptionCount: number;
  totalAlternateCount: number;
}

const NON_BUS_TRANSIT_REGEX =
  /\b(namma\s*metro|metro|subway|rail|train|monorail|tram|purple\s*line|green\s*line|yellow\s*line|pink\s*line|blue\s*line)\b/i;

export function isBmtcBusOnlyOption(bus: BmtcBusOption): boolean {
  const transitLegs = bus.legs.filter((l) => l.mode !== 'WALK');
  if (transitLegs.length === 0) return false;

  for (const leg of transitLegs) {
    if (leg.mode !== 'BUS') return false;
    if (
      NON_BUS_TRANSIT_REGEX.test(leg.routeNumber || '') ||
      NON_BUS_TRANSIT_REGEX.test(leg.lineName || '')
    ) {
      return false;
    }
  }

  if (
    NON_BUS_TRANSIT_REGEX.test(bus.routeNumber || '') ||
    NON_BUS_TRANSIT_REGEX.test(bus.lineName || '')
  ) {
    return false;
  }

  return true;
}

export function normalizeStopKey(stop?: string): string {
  const cleaned = (stop || 'Nearby stop')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'nearby stop';
}

export function formatSingleEta(bus: BmtcBusOption): string {
  if (bus.minutesAway === 0) return 'Due now';
  if (typeof bus.minutesAway === 'number') return `in ${bus.minutesAway} min`;
  return bus.departureTimeText || 'Scheduled';
}

export function getSortMinutes(bus: BmtcBusOption): number {
  return typeof bus.minutesAway === 'number' ? bus.minutesAway : 9999;
}

export function getViaInfo(
  bus: BmtcBusOption,
  destination?: string
): { key: string; title: string; isDirect: boolean } {
  const transitLegs = bus.legs.filter((l) => l.mode !== 'WALK');
  if (transitLegs.length <= 1) {
    const destLabel = destination?.trim() || bus.alightingStop;
    return {
      key: 'DIRECT',
      title: destLabel,
      isDirect: true,
    };
  }

  const viaStops = transitLegs
    .slice(0, -1)
    .map((l) => l.alightingStop?.trim())
    .filter((s): s is string => Boolean(s));

  const uniqueVia: string[] = [];
  for (const s of viaStops) {
    if (uniqueVia[uniqueVia.length - 1]?.toLowerCase() !== s.toLowerCase()) {
      uniqueVia.push(s);
    }
  }

  const viaText = uniqueVia.join(' → ') || 'Transfer';
  return {
    key: `VIA:${viaText.toLowerCase()}`,
    title: `Via ${viaText}`,
    isDirect: false,
  };
}

export function deduplicateBusOptions(
  routes: BmtcBusOption[],
  destination?: string
): BmtcBusOption[] {
  const seen = new Set<string>();
  const deduped: BmtcBusOption[] = [];

  for (const bus of routes) {
    if (!isBmtcBusOnlyOption(bus)) continue;

    const via = getViaInfo(bus, destination);
    const stopKey = normalizeStopKey(bus.boardingStop);
    const depKey = (bus.departureTimeText || formatSingleEta(bus))
      .trim()
      .toLowerCase();
    const routeKey = bus.routeNumber.trim().toLowerCase();
    const key = `${via.key}@@${stopKey}@@${routeKey}@@${depKey}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(bus);
    }
  }

  return deduped;
}

function appendToViaGroupMap(
  map: Map<string, ViaGroup>,
  bus: BmtcBusOption,
  destination?: string
): void {
  const via = getViaInfo(bus, destination);
  const sourceStop = bus.boardingStop?.trim() || 'Nearby stop';
  const sourceKey = normalizeStopKey(sourceStop);
  const groupKey = `${via.key}@@${sourceKey}`;
  const ticket = bus.fareComparison?.singleTicketInr ?? null;
  const existing = map.get(groupKey);

  if (!existing) {
    map.set(groupKey, {
      key: groupKey,
      viaKey: via.key,
      title: via.title,
      isDirect: via.isDirect,
      sourceStop,
      etaDuration: bus.totalDurationText,
      arrivalTimeText: bus.arrivalTimeText,
      minTicketInr: ticket,
      maxTicketInr: ticket,
      minWalkMinutes: bus.walkMinutes,
      buses: [bus],
    });
  } else {
    existing.buses.push(bus);
    if (ticket !== null) {
      existing.minTicketInr =
        existing.minTicketInr === null
          ? ticket
          : Math.min(existing.minTicketInr, ticket);
      existing.maxTicketInr =
        existing.maxTicketInr === null
          ? ticket
          : Math.max(existing.maxTicketInr, ticket);
    }
    existing.minWalkMinutes = Math.min(existing.minWalkMinutes, bus.walkMinutes);
  }
}

export function partitionBusRoutes(
  routes: BmtcBusOption[],
  destination?: string
): PartitionedRoutes {
  const dedupedRoutes = deduplicateBusOptions(routes, destination);
  if (dedupedRoutes.length === 0) {
    return {
      dedupedRoutes: [],
      primaryGroup: null,
      otherSourceGroups: [],
      sameStopAlternateCount: 0,
      otherRoutesOptionCount: 0,
      totalAlternateCount: 0,
    };
  }

  const firstBus = dedupedRoutes[0];
  const firstVia = getViaInfo(firstBus, destination);
  const firstStopKey = normalizeStopKey(firstBus.boardingStop);

  const primaryMap = new Map<string, ViaGroup>();
  const otherBuses: BmtcBusOption[] = [];

  for (const bus of dedupedRoutes) {
    const via = getViaInfo(bus, destination);
    const stopKey = normalizeStopKey(bus.boardingStop);
    if (via.key === firstVia.key && stopKey === firstStopKey) {
      appendToViaGroupMap(primaryMap, bus, destination);
    } else {
      otherBuses.push(bus);
    }
  }

  const primaryGroup = Array.from(primaryMap.values())[0] ?? null;

  const sourceBuckets = new Map<
    string,
    {
      sourceKey: string;
      sourceStop: string;
      minWalkMinutes: number;
      viaMap: Map<string, ViaGroup>;
      optionCount: number;
    }
  >();

  for (const bus of otherBuses) {
    const sourceStop = bus.boardingStop?.trim() || 'Nearby stop';
    const sourceKey = normalizeStopKey(sourceStop);
    let bucket = sourceBuckets.get(sourceKey);
    if (!bucket) {
      bucket = {
        sourceKey,
        sourceStop,
        minWalkMinutes: bus.walkMinutes,
        viaMap: new Map<string, ViaGroup>(),
        optionCount: 0,
      };
      sourceBuckets.set(sourceKey, bucket);
    } else {
      bucket.minWalkMinutes = Math.min(bucket.minWalkMinutes, bus.walkMinutes);
    }

    appendToViaGroupMap(bucket.viaMap, bus, destination);
    bucket.optionCount += 1;
  }

  const otherSourceGroups: SourceStopGroup[] = Array.from(
    sourceBuckets.values()
  ).map((bucket) => ({
    sourceKey: bucket.sourceKey,
    sourceStop: bucket.sourceStop,
    minWalkMinutes: bucket.minWalkMinutes,
    optionCount: bucket.optionCount,
    viaSubGroups: Array.from(bucket.viaMap.values()),
  }));

  const sameStopAlternateCount = primaryGroup
    ? Math.max(0, primaryGroup.buses.length - 1)
    : 0;
  const otherRoutesOptionCount = otherBuses.length;
  const totalAlternateCount = sameStopAlternateCount + otherRoutesOptionCount;

  return {
    dedupedRoutes,
    primaryGroup,
    otherSourceGroups,
    sameStopAlternateCount,
    otherRoutesOptionCount,
    totalAlternateCount,
  };
}

function extractCleanViaStop(viaTitle: string): string {
  const withoutPrefix = viaTitle.replace(/^via\s+/i, '').trim();
  const firstSegment = withoutPrefix.split(/\s*(?:→|\/)\s*/)[0]?.trim() || withoutPrefix;
  return firstSegment;
}

export function buildOtherOptionsQuickSummary(
  partitioned: PartitionedRoutes
): string | null {
  if (partitioned.totalAlternateCount === 0) return null;

  const viaLabels: string[] = [];
  const seenVia = new Set<string>();
  const primaryStopKey = partitioned.primaryGroup
    ? normalizeStopKey(partitioned.primaryGroup.sourceStop)
    : '';

  const pushVia = (label?: string) => {
    const clean = label?.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seenVia.has(key)) {
      seenVia.add(key);
      viaLabels.push(clean);
    }
  };

  for (const sg of partitioned.otherSourceGroups) {
    for (const sub of sg.viaSubGroups) {
      if (sub.isDirect) {
        if (normalizeStopKey(sg.sourceStop) !== primaryStopKey) {
          pushVia(sg.sourceStop);
        }
      } else {
        pushVia(extractCleanViaStop(sub.title));
      }
      if (viaLabels.length >= 3) break;
    }
    if (viaLabels.length >= 3) break;
  }

  if (viaLabels.length >= 3) {
    return `You can also go via ${viaLabels[0]}, via ${viaLabels[1]}, or via ${viaLabels[2]} — which would you like to know more about?`;
  }
  if (viaLabels.length === 2) {
    return `You can also go via ${viaLabels[0]} or via ${viaLabels[1]} — which would you like to know more about?`;
  }
  if (viaLabels.length === 1) {
    return `You can also go via ${viaLabels[0]} — would you like to know more?`;
  }

  if (partitioned.primaryGroup && partitioned.sameStopAlternateCount > 0) {
    const primaryRoute = partitioned.primaryGroup.buses[0]?.routeNumber;
    const extraBuses = partitioned.primaryGroup.buses.slice(1);
    const differentRoutes = Array.from(
      new Set(
        extraBuses
          .map((b) => b.routeNumber)
          .filter((r) => r !== primaryRoute)
      )
    ).slice(0, 2);

    if (differentRoutes.length > 0) {
      return `More BMTC buses like ${differentRoutes.join(' or ')} are also available from ${partitioned.primaryGroup.sourceStop} — would you like to know more?`;
    }
    if (primaryRoute) {
      return `Later ${primaryRoute} bus timings are also available from ${partitioned.primaryGroup.sourceStop} — would you like to know more?`;
    }
  }

  return 'More BMTC bus options are available — would you like to know more?';
}
