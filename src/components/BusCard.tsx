import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { BmtcBusOption } from '../types/transit';
import {
  formatSingleEta,
  getSortMinutes,
  partitionBusRoutes,
  type ViaGroup,
} from '../utils/routeGrouping';
import type { BusSheetPayload } from './BottomSheet';

interface BusCardProps {
  routes: BmtcBusOption[];
  destination?: string;
  onShowMoreBuses?: (payload: BusSheetPayload) => void;
}

interface BusPillItem {
  key: string;
  routeNumber: string;
  etaText: string;
  sortMinutes: number;
}

function buildDirectPills(buses: BmtcBusOption[]): BusPillItem[] {
  const pillMap = new Map<string, BusPillItem>();

  for (const bus of buses) {
    const etaText = formatSingleEta(bus);
    const dedupKey = `${bus.routeNumber}@@${bus.departureTimeText || etaText}`;
    if (!pillMap.has(dedupKey)) {
      pillMap.set(dedupKey, {
        key: dedupKey,
        routeNumber: bus.routeNumber,
        etaText,
        sortMinutes: getSortMinutes(bus),
      });
    }
  }

  return Array.from(pillMap.values());
}

function buildTransferStages(
  buses: BmtcBusOption[]
): Array<{
  stageIndex: number;
  boardingStop: string;
  pills: BusPillItem[];
  showEta: boolean;
}> {
  const maxLegs = Math.max(
    ...buses.map((b) => b.legs.filter((l) => l.mode !== 'WALK').length)
  );
  const stages: Array<{
    stageIndex: number;
    boardingStop: string;
    pills: BusPillItem[];
    showEta: boolean;
  }> = [];

  for (let legIdx = 0; legIdx < maxLegs; legIdx++) {
    const pillMap = new Map<string, BusPillItem>();
    const stopsSeen = new Set<string>();

    for (const bus of buses) {
      const transitLegs = bus.legs.filter((l) => l.mode !== 'WALK');
      const leg = transitLegs[legIdx];
      if (!leg) continue;

      const routeNo = leg.routeNumber || bus.routeNumber;
      const bStop = leg.boardingStop?.trim();
      if (bStop) stopsSeen.add(bStop);

      if (legIdx === 0) {
        const etaText = formatSingleEta(bus);
        const dedupKey = `${routeNo}@@${bus.departureTimeText || etaText}`;
        if (!pillMap.has(dedupKey)) {
          pillMap.set(dedupKey, {
            key: dedupKey,
            routeNumber: routeNo,
            etaText,
            sortMinutes: getSortMinutes(bus),
          });
        }
      } else {
        if (!pillMap.has(routeNo)) {
          pillMap.set(routeNo, {
            key: routeNo,
            routeNumber: routeNo,
            etaText: leg.departureTimeText || '',
            sortMinutes: 0,
          });
        }
      }
    }

    if (pillMap.size > 0) {
      const pills = Array.from(pillMap.values());
      stages.push({
        stageIndex: legIdx,
        boardingStop:
          Array.from(stopsSeen).slice(0, 2).join(' / ') || 'Transfer stop',
        pills,
        showEta: legIdx === 0,
      });
    }
  }

  return stages;
}

function StageBusRow({
  pills,
  showEta,
  sheetTitle,
  sheetSubtitle,
  onShowMoreBuses,
}: {
  pills: BusPillItem[];
  showEta: boolean;
  sheetTitle: string;
  sheetSubtitle: string;
  onShowMoreBuses?: (payload: BusSheetPayload) => void;
}) {
  const recommended = pills[0];
  if (!recommended) return null;
  const remainingCount = pills.length - 1;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex items-center gap-2 rounded-full bg-sky-400/12 border border-sky-300/25 px-3.5 py-1.5 text-xs">
        <span className="font-display font-semibold text-sky-200 whitespace-nowrap">
          {recommended.routeNumber}
        </span>
        {showEta && recommended.etaText && (
          <>
            <span className="text-slate-500" aria-hidden="true">
              ·
            </span>
            <span className="font-mono-tabular font-medium text-teal-300 whitespace-nowrap">
              {recommended.etaText}
            </span>
          </>
        )}
      </span>

      {remainingCount > 0 && onShowMoreBuses && (
        <button
          type="button"
          onClick={() =>
            onShowMoreBuses({
              title: sheetTitle,
              subtitle: sheetSubtitle,
              pills: pills.map((p) => ({
                key: p.key,
                routeNumber: p.routeNumber,
                etaText: showEta ? p.etaText : p.etaText || 'Connecting',
              })),
            })
          }
          className="min-h-[40px] px-2 py-1 text-xs font-medium text-sky-300 hover:text-sky-200 hover:underline underline-offset-4 whitespace-nowrap transition-colors"
        >
          Show {remainingCount} more
        </button>
      )}
    </div>
  );
}

function ViaGroupBlock({
  group,
  destination,
  groupedUnderSource = false,
  onShowMoreBuses,
}: {
  group: ViaGroup;
  destination?: string;
  groupedUnderSource?: boolean;
  onShowMoreBuses?: (payload: BusSheetPayload) => void;
}) {
  const ticketText =
    group.minTicketInr === null
      ? null
      : group.maxTicketInr !== null &&
          group.maxTicketInr !== group.minTicketInr
        ? `Ticket ₹${group.minTicketInr}–₹${group.maxTicketInr}`
        : `Ticket ₹${group.minTicketInr}`;

  const walkText =
    group.minWalkMinutes > 0 ? `${group.minWalkMinutes} min walk` : 'At stop';

  const directPills = group.isDirect ? buildDirectPills(group.buses) : [];
  const transferStages = !group.isDirect ? buildTransferStages(group.buses) : [];
  const destContext = destination?.trim() || group.title;

  return (
    <div className="space-y-3">
      {/* Header: Via / Direct Destination + Total ETA */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            className={`font-display font-semibold text-slate-100 truncate ${
              groupedUnderSource ? 'text-[14px]' : 'text-[15px]'
            }`}
          >
            {group.isDirect ? `Direct · ${group.title}` : group.title}
          </h3>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400 mt-1">
            {ticketText && (
              <span className="font-mono-tabular font-medium text-sky-200">
                {ticketText}
              </span>
            )}
            {!groupedUnderSource && (
              <>
                {ticketText && <span aria-hidden="true">·</span>}
                <span className="font-mono-tabular">{walkText}</span>
              </>
            )}
            {groupedUnderSource && group.buses.length > 1 && (
              <>
                {ticketText && <span aria-hidden="true">·</span>}
                <span className="font-mono-tabular">
                  {group.buses.length} options
                </span>
              </>
            )}
          </div>
        </div>

        <div className="text-right shrink-0">
          <span className="font-mono-tabular text-xs font-semibold text-teal-300 whitespace-nowrap">
            {group.etaDuration}
          </span>
          {group.arrivalTimeText && (
            <p className="font-mono-tabular text-[11px] text-slate-400 whitespace-nowrap mt-0.5">
              Arr {group.arrivalTimeText}
            </p>
          )}
        </div>
      </div>

      {/* Direct Route Breakdown */}
      {group.isDirect && directPills.length > 0 && (
        <div className="space-y-1.5">
          {!groupedUnderSource && (
            <p className="text-xs text-slate-400">
              {group.minWalkMinutes > 0 ? (
                <>
                  Walk {group.minWalkMinutes} min to{' '}
                  <span className="text-slate-200 font-medium">
                    {group.sourceStop}
                  </span>
                </>
              ) : (
                <>
                  Board at{' '}
                  <span className="text-slate-200 font-medium">
                    {group.sourceStop}
                  </span>
                </>
              )}
            </p>
          )}
          <StageBusRow
            pills={directPills}
            showEta={true}
            sheetTitle={`Buses from ${group.sourceStop}`}
            sheetSubtitle={`Direct to ${destContext}`}
            onShowMoreBuses={onShowMoreBuses}
          />
        </div>
      )}

      {/* Transfer Route Breakdown */}
      {!group.isDirect && (
        <div className="space-y-2.5">
          {transferStages.map((stage) => (
            <div key={`stage-${stage.stageIndex}`} className="space-y-1.5">
              {!(groupedUnderSource && stage.stageIndex === 0) && (
                <p className="text-xs text-slate-400">
                  {stage.stageIndex === 0 ? (
                    group.minWalkMinutes > 0 ? (
                      <>
                        Walk {group.minWalkMinutes} min to{' '}
                        <span className="text-slate-200 font-medium">
                          {stage.boardingStop}
                        </span>
                      </>
                    ) : (
                      <>
                        Board at{' '}
                        <span className="text-slate-200 font-medium">
                          {stage.boardingStop}
                        </span>
                      </>
                    )
                  ) : (
                    <>
                      Change at{' '}
                      <span className="text-slate-200 font-medium">
                        {stage.boardingStop}
                      </span>
                    </>
                  )}
                </p>
              )}
              <StageBusRow
                pills={stage.pills}
                showEta={stage.showEta}
                sheetTitle={
                  stage.stageIndex === 0
                    ? `Buses from ${group.sourceStop}`
                    : `Connecting buses at ${stage.boardingStop}`
                }
                sheetSubtitle={
                  stage.stageIndex === 0
                    ? `${group.title} · ${destContext}`
                    : `Toward ${destContext}`
                }
                onShowMoreBuses={onShowMoreBuses}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function BusCard({ routes, destination, onShowMoreBuses }: BusCardProps) {
  const [showOtherVias, setShowOtherVias] = useState(false);

  useEffect(() => {
    setShowOtherVias(false);
  }, [routes]);

  if (routes.length === 0) return null;

  const {
    dedupedRoutes,
    primaryGroup,
    otherSourceGroups,
    otherRoutesOptionCount,
  } = partitionBusRoutes(routes, destination);

  const scheduleNote = dedupedRoutes.find((r) => r.scheduleNote)?.scheduleNote;

  if (!primaryGroup) return null;

  return (
    <div className="rounded-3xl bg-[#161B24] border border-white/[0.08] p-4 sm:p-5 space-y-3.5">
      {scheduleNote && (
        <p className="text-xs text-sky-300/90">{scheduleNote}</p>
      )}

      <ViaGroupBlock
        group={primaryGroup}
        destination={destination}
        onShowMoreBuses={onShowMoreBuses}
      />

      {otherRoutesOptionCount > 0 && (
        <div className="pt-2.5 border-t border-white/[0.07]">
          <button
            type="button"
            onClick={() => setShowOtherVias((v) => !v)}
            className="w-full min-h-[44px] flex items-center justify-between text-xs font-medium text-slate-300 hover:text-white transition-colors"
            aria-expanded={showOtherVias}
          >
            <span>
              {showOtherVias
                ? 'Hide other routes'
                : `Other routes (${otherRoutesOptionCount} more ${otherRoutesOptionCount === 1 ? 'option' : 'options'})`}
            </span>
            {showOtherVias ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {showOtherVias && (
            <div className="mt-3 space-y-5 pt-3.5 border-t border-white/[0.07]">
              {otherSourceGroups.map((sourceGroup, sIdx) => (
                <section
                  key={sourceGroup.sourceKey}
                  aria-label={`Routes from ${sourceGroup.sourceStop}`}
                  className={
                    sIdx > 0
                      ? 'pt-4 border-t border-white/[0.08] space-y-3.5'
                      : 'space-y-3.5'
                  }
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <h4 className="font-display font-semibold text-[13px] text-sky-200">
                      From {sourceGroup.sourceStop}
                    </h4>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono-tabular">
                      <span>
                        {sourceGroup.minWalkMinutes > 0
                          ? `${sourceGroup.minWalkMinutes} min walk`
                          : 'At stop'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {sourceGroup.optionCount}{' '}
                        {sourceGroup.optionCount === 1 ? 'option' : 'options'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3.5">
                    {sourceGroup.viaSubGroups.map((group, gIdx) => (
                      <div
                        key={group.key}
                        className={
                          gIdx > 0 ? 'pt-3 border-t border-white/[0.05]' : ''
                        }
                      >
                        <ViaGroupBlock
                          group={group}
                          destination={destination}
                          groupedUnderSource={true}
                          onShowMoreBuses={onShowMoreBuses}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
