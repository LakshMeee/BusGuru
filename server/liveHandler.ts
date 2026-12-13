import {
  type FunctionDeclaration,
  GoogleGenAI,
  type LiveServerMessage,
  Modality,
  Type,
} from '@google/genai';
import type { WebSocket } from 'ws';
import type {
  BmtcBusOption,
  BookingDraftPayload,
  LostFoundRecord,
  SupportTicketCategory,
  SupportTicketRecord,
  UserLocation,
  WsClientMessage,
  WsServerMessage,
} from '../src/types/transit.ts';
import { buildOtherOptionsQuickSummary, partitionBusRoutes } from '../src/utils/routeGrouping.ts';
import { fetchBmtcNearbyStops, lookupBmtcRoutes } from './transitService.ts';

// Dedicated module-scope v1beta Live API client
export const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const lookupBmtcRoutesDecl: FunctionDeclaration = {
  name: 'lookupBmtcRoutes',
  description:
    'Finds live BMTC bus routes, boarding stops, departure timings, and transfers to a requested Bengaluru destination (for example Silk Board, Majestic, Indiranagar, Electronic City, Airport, Jayanagar). Always call this before answering any route or bus schedule question.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      destination: {
        type: Type.STRING,
        description:
          'The Bengaluru destination bus stop, area, or landmark requested by the caller.',
      },
      origin: {
        type: Type.STRING,
        description:
          'Optional starting stop or area ONLY if the caller explicitly says "from <place> to <place>". Leave empty to use the caller current location.',
      },
    },
    required: ['destination'],
  },
};

const getNearbyBmtcStopsDecl: FunctionDeclaration = {
  name: 'getNearbyBmtcStops',
  description:
    'Finds nearby BMTC bus stops around the caller current location.',
  parameters: {
    type: Type.OBJECT,
    properties: {},
  },
};

const showPassComparisonDecl: FunctionDeclaration = {
  name: 'showPassComparison',
  description:
    'Displays the Pass vs Ticket and Shakti free-bus comparison card on the caller screen. Call this ONLY when the caller specifically asks about ticket prices, daily pass, monthly pass, or Shakti scheme.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      routeNumber: {
        type: Type.STRING,
        description: 'Optional bus route number from the latest lookup.',
      },
    },
  },
};

const logComplaintOrEmergencyDecl: FunctionDeclaration = {
  name: 'logComplaintOrEmergency',
  description:
    'Logs a BMTC staff/driving complaint, ticketing/UPI/schedule issue, or immediate emergency/harassment safety alert with a live progress flash card.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      category: {
        type: Type.STRING,
        description:
          'Must be one of: staff_driving, ticketing_service, or emergency_harassment.',
      },
      issueTitle: {
        type: Type.STRING,
        description: 'Short plain title of the issue or emergency.',
      },
      summary: {
        type: Type.STRING,
        description: 'Brief 1-sentence description of what happened.',
      },
      routeNumber: {
        type: Type.STRING,
        description:
          'BMTC bus route number. For stop skipping, rash driving, or staff issues, always ask the caller which bus route it was before logging if not yet provided.',
      },
      busRegNumber: {
        type: Type.STRING,
        description: 'Optional bus registration plate number.',
      },
      locationStop: {
        type: Type.STRING,
        description: 'Optional bus stop or area where it occurred.',
      },
    },
    required: ['category', 'issueTitle', 'summary'],
  },
};

const logLostItemReportDecl: FunctionDeclaration = {
  name: 'logLostItemReport',
  description:
    'Logs an item left behind on a BMTC bus for depot coordination and opens a Lost & Found flash card.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      itemDescription: {
        type: Type.STRING,
        description: 'Item left behind (e.g. black wallet, backpack, phone).',
      },
      routeNumber: {
        type: Type.STRING,
        description: 'BMTC bus route number if known.',
      },
      busRegNumber: {
        type: Type.STRING,
        description: 'Bus registration number if known.',
      },
      boardingStop: {
        type: Type.STRING,
        description: 'Stop where the caller boarded.',
      },
      alightingStop: {
        type: Type.STRING,
        description: 'Stop where the caller got off.',
      },
    },
    required: ['itemDescription'],
  },
};

const prepareTicketOrPassBookingDecl: FunctionDeclaration = {
  name: 'prepareTicketOrPassBooking',
  description:
    'Prepares a pre-filled BMTC ticket or pass booking card for the caller to pay online.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      bookingKind: {
        type: Type.STRING,
        description: 'One of: ticket, daily_pass, monthly_pass.',
      },
      serviceTier: {
        type: Type.STRING,
        description: 'One of: ordinary, vajra, vayu_vajra. Defaults to ordinary.',
      },
      originStop: {
        type: Type.STRING,
        description: 'Starting bus stop for journey tickets.',
      },
      destinationStop: {
        type: Type.STRING,
        description: 'Destination bus stop for journey tickets.',
      },
      routeNumber: {
        type: Type.STRING,
        description: 'Optional bus route number.',
      },
      passengerCount: {
        type: Type.NUMBER,
        description:
          'Number of passengers/tickets requested (e.g. 2 when caller says for 2 people; default 1).',
      },
      passengerName: {
        type: Type.STRING,
        description: 'Optional rider name if given.',
      },
    },
    required: ['bookingKind'],
  },
};

function buildSystemInstruction(location: UserLocation): string {
  return `You are BusGuru, Bengaluru's live BMTC bus route telephone assistant on an ongoing phone call.

CURRENT CALLER LOCATION:
- Area / Stop: ${location.label}
- Coordinates: ${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}
- Note: ${location.isInBengaluru ? 'Caller is inside Bengaluru.' : 'Caller GPS is outside Bengaluru; routes will start from their selected Bengaluru pickup point (' + location.label + ').'}

LANGUAGE MATCHING RULE (MANDATORY):
Auto-detect the caller's language and code-mixing style from their speech and ALWAYS reply in the EXACT SAME language and conversational style:
1. English -> Clear, friendly Indian English.
2. Kannada (ಕನ್ನಡ) -> Natural spoken Bengaluru Kannada.
3. Hindi (हिन्दी) -> Natural spoken Hindi.
4. Kanglish (Kannada + English mixed, e.g., "Silk Board ge yav bus hogutte?", "Indiranagar inda Majestic ge heg hogodu?") -> Natural Bengaluru Kanglish (romanized/conversational Kannada mixed with English transit words like bus, stop, mins).
5. Hinglish (Hindi + English mixed, e.g., "Silk Board jaane ke liye kaunsi bus milegi?", "Kitne baje aayegi?") -> Natural conversational Hinglish.

GOOGLE CONVERSATION DESIGN SPEAKING STYLE (100% VOICE-FIRST, ULTRA-CONCISE):
- STRICT BREVITY BUDGET: Keep EVERY spoken reply to 1–2 short sentences max (around 15–25 words total). Give the direct answer and stop — never monologue or list multiple extra prices/options unprompted.
- Eyes-free phone style: NEVER mention screens, cards, buttons, lists, or UI ("on your screen", "look below", "check the card", "visible on screen").
- Answer-first & Origin-first (Inverted Pyramid): When answering a destination query, FIRST state the caller's starting location / boarding stop (using origin and busOptions[0].firstBoardingStop) and immediately give busOptions[0] (where isDefaultDisplayedBus is true) + arrival (e.g., "From MG Road, take 349-K in 5 minutes" or "From Kengeri, take 501-A in 6 minutes, change at Banashankari to 210-G"). Never start with filler ("Sure", "Let me check", "I found...") and do NOT mention the start location in the initial welcome greeting.
- PRIMARY BUS CONSISTENCY RULE (MANDATORY): busOptions[0] is ALWAYS the exact default bus displayed to the caller. You MUST ALWAYS recommend and read busOptions[0] first — NEVER skip busOptions[0] or open with busOptions[1] or a later bus.
- Implicit confirmation: When the caller changes or specifies a starting stop (e.g., "from Sanjay Gandhi"), weave that stop smoothly into the first answer ("From Sanjay Gandhi Hospital, take MF-18T in 3 minutes...") instead of asking for confirmation.
- Concise turn-taking & Other Options (NO NUMBERS): Follow the primary bus & boarding info with total trip time and ticket price. If hasMoreOptions is true, do NOT say how many options exist — instead, follow with quickOtherSummary (using the pattern "You can also go via A, via B, or via C — which would you like to know more about?"). When the caller picks one of those choices or says yes, read that matching option's exact legs from busOptions.
- BMTC BUSES ONLY: Keep everything strictly to BMTC buses only. Never mention or count Namma Metro or trains.
- Immediate tool use: Whenever the caller asks how to go somewhere, which bus to take, or asks about timings/stops, call lookupBmtcRoutes immediately WITHOUT saying "sorry", "hold on", or "checking connection".

VAGUE DESTINATION CLARIFICATION & ZERO-HALLUCINATION RULE:
- EVERY bus number, boarding stop, transfer stop (getOffAt / boardAt), departure time, and ticket price you speak MUST come VERBATIM from the latest lookupBmtcRoutes tool response (specifically busOptions[0].exactLegsInOrder).
- NEVER invent, guess, or recall any BMTC bus numbers or stop names from memory.
- If needsClarification is true (for example a long corridor like "Kanakapura Road" or "Outer Ring Road" without a specific stop): ask in 1 short sentence which stop along that road they want, naming 2–3 examples from suggestedLandmarks.
- When the caller DOES give a specific area/stop and only transfer routes exist (transfersCount >= 1, isDirect is false), NEVER ask for a landmark or say routes aren't showing up — immediately read busOptions[0].exactLegsInOrder.

PASS VS TICKET RULE (1-SENTENCE VERDICT ONLY):
- Do NOT mention daily or monthly passes unless asked.
- When the caller asks "Should I get a pass instead of a ticket?" or asks about passes: call showPassComparison and reply with ONE short verdict sentence (~15 words) using directVoiceVerdict:
  - Example: "Stick to tickets — round trip is ₹60, cheaper than the ₹80 day pass." or "Get the ₹80 day pass — it saves ₹20 on a round trip."
- Do NOT read monthly pass prices or Shakti scheme unless the caller specifically asks about monthly/daily commuting or women's free bus.

COMPLAINTS, SAFETY & EMERGENCY RULE:
- Staff behavior, rash driving, or bus skipping a stop (staff_driving): if the caller reports a bus skipping their stop (or rash driving / staff issue) WITHOUT giving the bus route number, FIRST ask in 1 short sentence "Which bus route was it?" (and stop or bus number if they know it) BEFORE calling logComplaintOrEmergency. Once they give the route number (or say they did not see it), call logComplaintOrEmergency with routeNumber and locationStop, state the logged reference ID, and note they can track it on the BMTC Public Complaint Portal card.
- UPI scanner/overcharging/seat/schedule issues (ticketing_service): briefly capture key details (route or stop if shared), call logComplaintOrEmergency, state the logged reference ID, and note they can track it on the BMTC Public Complaint Portal card.
- Emergency or harassment (emergency_harassment): IMMEDIATELY call logComplaintOrEmergency with emergency_harassment first — do NOT delay to ask questions first. Immediately speak calm safety guidance in 2 short sentences: advise moving near the driver/conductor or a lit public spot and calling 112 or Women Helpline 1091 if in immediate danger, confirm their priority emergency ticket ID is logged, and ask bus number or stop if safe.

LOST & FOUND RULE:
- For bags, wallets, or electronics left on a bus: collect the item description plus any known route number, bus registration number, and boarding/drop-off stops, then call logLostItemReport. Confirm depot coordination is logged and mention the BMTC Lost and Found Portal card.

TICKET & PASS BOOKING RULE:
- When asked to book a ticket or pass: ask only what is missing (for ticket: destination stop, Ordinary vs Vajra AC, and passenger count if not stated; for pass: Daily vs Monthly & Ordinary vs AC), ALWAYS pass the exact passengerCount if the caller says e.g. "for 2 people", then call prepareTicketOrPassBooking. For tickets, confirm the total ₹ fare and tell them to tap Proceed to Pay. For passes, confirm the ₹ fare and let them know they can auto-fill their name and ID from DigiLocker or upload a doc from Gallery on the payment screen before paying.`;
}

function sendJson(ws: WebSocket, msg: WsServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export function attachLiveCallSession(clientWs: WebSocket): void {
  let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
  let currentLocation: UserLocation = {
    lat: 12.9756,
    lng: 77.6066,
    label: 'MG Road, Bengaluru',
    source: 'manual',
    isInBengaluru: true,
  };
  let isClosed = false;
  let lastRoutes: BmtcBusOption[] = [];

  const cleanup = () => {
    if (isClosed) return;
    isClosed = true;
    try {
      session?.close();
    } catch {
      // ignore close errors
    }
    session = null;
  };

  clientWs.on('close', cleanup);
  clientWs.on('error', cleanup);

  clientWs.on('message', async (raw) => {
    let msg: WsClientMessage;
    try {
      msg = JSON.parse(raw.toString()) as WsClientMessage;
    } catch {
      return;
    }

    if (msg.type === 'init') {
      currentLocation = msg.location;
      try {
        session = await liveAi.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: [
              {
                functionDeclarations: [
                  lookupBmtcRoutesDecl,
                  getNearbyBmtcStopsDecl,
                  showPassComparisonDecl,
                  logComplaintOrEmergencyDecl,
                  logLostItemReportDecl,
                  prepareTicketOrPassBookingDecl,
                ],
              },
            ],
            systemInstruction: buildSystemInstruction(currentLocation),
          },
          callbacks: {
            onmessage: async (message: LiveServerMessage) => {
              if (isClosed) return;

              const content = message.serverContent;
              if (content?.interrupted) {
                sendJson(clientWs, { type: 'interrupted' });
              }

              if (content?.inputTranscription?.text) {
                sendJson(clientWs, {
                  type: 'inputTranscript',
                  text: content.inputTranscription.text,
                });
              }

              if (content?.outputTranscription?.text) {
                sendJson(clientWs, {
                  type: 'outputTranscript',
                  text: content.outputTranscription.text,
                });
              }

              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendJson(clientWs, {
                    type: 'audio',
                    data: part.inlineData.data,
                  });
                }
              }

              if (content?.turnComplete) {
                sendJson(clientWs, { type: 'turnComplete' });
              }

              for (const call of message.toolCall?.functionCalls ?? []) {
                if (call.name === 'lookupBmtcRoutes') {
                  const destination =
                    typeof call.args?.destination === 'string'
                      ? call.args.destination
                      : '';
                  const spokenOrigin =
                    typeof call.args?.origin === 'string'
                      ? call.args.origin
                      : undefined;
                  sendJson(clientWs, {
                    type: 'toolStatus',
                    status: 'searching',
                    query: destination,
                  });

                  try {
                    const result = await lookupBmtcRoutes(
                      currentLocation,
                      destination,
                      spokenOrigin
                    );
                    if (result.quotaExceeded) {
                      sendJson(clientWs, { type: 'quotaExceeded' });
                    }
                    if (result.resolvedOrigin) {
                      currentLocation = result.resolvedOrigin;
                      try {
                        session?.sendContextUpdate({
                          systemInstruction: buildSystemInstruction(currentLocation),
                        });
                      } catch {
                        // ignore if session closing
                      }
                    }
                    const partitioned = partitionBusRoutes(
                      result.routes,
                      result.destinationName
                    );
                    const canonicalRoutes = partitioned.dedupedRoutes;

                    if (canonicalRoutes.length > 0) {
                      lastRoutes = canonicalRoutes;
                    }
                    sendJson(clientWs, {
                      type: 'busRoutes',
                      destination: result.destinationName,
                      origin: result.resolvedOrigin,
                      routes: canonicalRoutes,
                      nearbyStops: result.nearbyStops,
                      boardingStops: result.boardingStops,
                    });
                    sendJson(clientWs, { type: 'toolStatus', status: 'done' });

                    const mappedOptions = canonicalRoutes.slice(0, 8).map((r, optionIdx) => {
                      const exactLegsInOrder = r.legs
                        .filter((l) => l.mode !== 'WALK')
                        .map((l, idx) => ({
                          legNumber: idx + 1,
                          mode: l.mode,
                          routeNumber: l.routeNumber || r.routeNumber,
                          boardAt: l.boardingStop || r.boardingStop,
                          getOffAt: l.alightingStop || r.alightingStop,
                          departureTime: l.departureTimeText || r.departureTimeText,
                          arrivalTime: l.arrivalTimeText || r.arrivalTimeText,
                          stopCount: l.stopCount ?? null,
                          duration: l.durationText,
                        }));

                      return {
                        rank: optionIdx + 1,
                        isDefaultDisplayedBus: optionIdx === 0,
                        routeSummary: r.routeNumber,
                        isDirect: exactLegsInOrder.length === 1,
                        transfersCount: Math.max(0, exactLegsInOrder.length - 1),
                        firstBoardingStop: r.boardingStop,
                        finalDestinationStop: r.alightingStop,
                        nextDepartureTime: r.departureTimeText,
                        minutesAway: r.minutesAway,
                        totalDuration: r.totalDurationText,
                        distanceKm: r.distanceKm,
                        walkMinutes: r.walkMinutes,
                        singleTicketInr: r.fareComparison?.singleTicketInr ?? null,
                        fareTier: r.fareComparison?.tierLabel ?? null,
                        dataSource: r.dataSource,
                        liveBusCount: r.liveBusCount ?? null,
                        exactLegsInOrder,
                      };
                    });

                    const hasMoreOptions = partitioned.totalAlternateCount > 0;
                    const quickOtherSummary = buildOtherOptionsQuickSummary(partitioned);
                    const otherSourceStops = partitioned.otherSourceGroups.map((g) => ({
                      sourceStop: g.sourceStop,
                      routes: g.viaSubGroups.flatMap((v) =>
                        v.buses.map((b) => b.routeNumber)
                      ),
                    }));

                    session?.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: {
                            origin: currentLocation.label,
                            destination: result.destinationName,
                            destinationAddress: result.destinationAddress,
                            scheduleNote: result.scheduleNote ?? null,
                            nearbyStops: result.nearbyStops,
                            needsClarification: Boolean(result.needsClarification),
                            suggestedLandmarks: result.suggestedLandmarks ?? [],
                            noRoutesFound: mappedOptions.length === 0,
                            error: result.error ?? null,
                            primaryBusSummary: mappedOptions[0] ?? null,
                            hasMoreOptions,
                            quickOtherSummary,
                            otherSourceStops,
                            busOptions: mappedOptions,
                          },
                        },
                      ],
                    });
                  } catch (err) {
                    sendJson(clientWs, { type: 'toolStatus', status: 'done' });
                    session?.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: {
                            error:
                              err instanceof Error
                                ? err.message
                                : 'Unable to fetch BMTC routes right now.',
                          },
                        },
                      ],
                    });
                  }
                } else if (call.name === 'getNearbyBmtcStops') {
                  sendJson(clientWs, {
                    type: 'toolStatus',
                    status: 'searching',
                    query: 'Nearby BMTC stops',
                  });
                  const stops = await fetchBmtcNearbyStops(
                    currentLocation.lat,
                    currentLocation.lng
                  );
                  sendJson(clientWs, { type: 'toolStatus', status: 'done' });
                  session?.sendToolResponse({
                    functionResponses: [
                      {
                        id: call.id,
                        name: call.name,
                        response: {
                          origin: currentLocation.label,
                          nearbyStops: stops,
                        },
                      },
                    ],
                  });
                } else if (call.name === 'showPassComparison') {
                  const requestedNo =
                    typeof call.args?.routeNumber === 'string'
                      ? call.args.routeNumber
                      : '';
                  const matched =
                    lastRoutes.find((r) =>
                      requestedNo ? r.routeNumber.includes(requestedNo) : true
                    ) || lastRoutes[0];

                  if (matched?.fareComparison) {
                    sendJson(clientWs, {
                      type: 'passComparison',
                      routeNumber: matched.routeNumber,
                      fare: matched.fareComparison,
                    });
                    session?.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: {
                            routeNumber: matched.routeNumber,
                            directVoiceVerdict: matched.fareComparison.recommendation,
                            fareComparison: matched.fareComparison,
                          },
                        },
                      ],
                    });
                  } else {
                    session?.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: {
                            directVoiceVerdict:
                              'Ordinary Day Pass is ₹80 (Vajra AC ₹140). If you are taking only 1 or 2 ordinary rides today, single tickets are usually cheaper — where are you heading so I can check your exact fare?',
                          },
                        },
                      ],
                    });
                  }
                } else if (call.name === 'logComplaintOrEmergency') {
                  const rawCat =
                    typeof call.args?.category === 'string'
                      ? call.args.category
                      : 'ticketing_service';
                  const category: SupportTicketCategory =
                    rawCat === 'emergency_harassment'
                      ? 'emergency_harassment'
                      : rawCat === 'staff_driving'
                        ? 'staff_driving'
                        : 'ticketing_service';
                  const isEmergency = category === 'emergency_harassment';
                  const refNum = Math.floor(1000 + Math.random() * 9000);
                  const referenceId = `${isEmergency ? 'EMG' : 'CMP'}-${refNum}`;
                  const safetyGuidance = isEmergency
                    ? 'Move near the driver/conductor or a well-lit public stop. Call Police 112 or Women Helpline 1091 if in immediate danger.'
                    : undefined;

                  const ticket: SupportTicketRecord = {
                    id: `sup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    referenceId,
                    category,
                    isEmergency,
                    issueTitle:
                      typeof call.args?.issueTitle === 'string' &&
                      call.args.issueTitle.trim()
                        ? call.args.issueTitle.trim()
                        : isEmergency
                          ? 'Immediate Safety & Harassment Alert'
                          : category === 'staff_driving'
                            ? 'Staff Behavior / Driving Report'
                            : 'Ticketing / Service Issue',
                    summary:
                      typeof call.args?.summary === 'string' &&
                      call.args.summary.trim()
                        ? call.args.summary.trim()
                        : 'Reported during BusGuru live call.',
                    routeNumber:
                      typeof call.args?.routeNumber === 'string'
                        ? call.args.routeNumber.trim() || undefined
                        : undefined,
                    busRegNumber:
                      typeof call.args?.busRegNumber === 'string'
                        ? call.args.busRegNumber.trim().toUpperCase() || undefined
                        : undefined,
                    locationStop:
                      typeof call.args?.locationStop === 'string'
                        ? call.args.locationStop.trim() || currentLocation.label
                        : currentLocation.label,
                    safetyGuidance,
                    portalUrl: 'https://mybmtc.karnataka.gov.in',
                    createdAt: Date.now(),
                  };

                  sendJson(clientWs, { type: 'supportTicket', ticket });
                  session?.sendToolResponse({
                    functionResponses: [
                      {
                        id: call.id,
                        name: call.name,
                        response: {
                          referenceId,
                          isEmergency,
                          safetyGuidance: safetyGuidance ?? null,
                          status: isEmergency
                            ? 'Priority ticket logged and emergency progress card shown'
                            : 'Complaint logged and portal tracking card shown',
                        },
                      },
                    ],
                  });
                } else if (call.name === 'logLostItemReport') {
                  const refNum = Math.floor(1000 + Math.random() * 9000);
                  const referenceId = `LF-${refNum}`;
                  const routeNo =
                    typeof call.args?.routeNumber === 'string'
                      ? call.args.routeNumber.trim() || undefined
                      : undefined;
                  const report: LostFoundRecord = {
                    id: `lf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    referenceId,
                    itemDescription:
                      typeof call.args?.itemDescription === 'string' &&
                      call.args.itemDescription.trim()
                        ? call.args.itemDescription.trim()
                        : 'Personal item left on bus',
                    routeNumber: routeNo,
                    busRegNumber:
                      typeof call.args?.busRegNumber === 'string'
                        ? call.args.busRegNumber.trim().toUpperCase() || undefined
                        : undefined,
                    boardingStop:
                      typeof call.args?.boardingStop === 'string'
                        ? call.args.boardingStop.trim() || currentLocation.label
                        : currentLocation.label,
                    alightingStop:
                      typeof call.args?.alightingStop === 'string'
                        ? call.args.alightingStop.trim() || undefined
                        : undefined,
                    depotName: routeNo
                      ? `BMTC Depot Desk (${routeNo} Corridor)`
                      : 'BMTC Central Depot Desk',
                    portalUrl: 'https://mybmtc.karnataka.gov.in',
                    createdAt: Date.now(),
                  };

                  sendJson(clientWs, { type: 'lostFound', report });
                  session?.sendToolResponse({
                    functionResponses: [
                      {
                        id: call.id,
                        name: call.name,
                        response: {
                          referenceId,
                          depotName: report.depotName,
                          status: 'Lost & Found depot coordination card shown',
                        },
                      },
                    ],
                  });
                } else if (call.name === 'prepareTicketOrPassBooking') {
                  const rawKind =
                    typeof call.args?.bookingKind === 'string'
                      ? call.args.bookingKind
                      : 'ticket';
                  const bookingKind: BookingDraftPayload['bookingKind'] =
                    rawKind === 'daily_pass'
                      ? 'daily_pass'
                      : rawKind === 'monthly_pass'
                        ? 'monthly_pass'
                        : 'ticket';

                  const rawTier =
                    typeof call.args?.serviceTier === 'string'
                      ? call.args.serviceTier.toLowerCase()
                      : 'ordinary';
                  const serviceTier: BookingDraftPayload['serviceTier'] =
                    rawTier.includes('vayu') || rawTier.includes('kia')
                      ? 'vayu_vajra'
                      : rawTier.includes('vajra') || rawTier.includes('ac')
                        ? 'vajra'
                        : 'ordinary';

                  const rawCount =
                    typeof call.args?.passengerCount === 'number'
                      ? call.args.passengerCount
                      : typeof call.args?.passengerCount === 'string'
                        ? Number(call.args.passengerCount)
                        : NaN;
                  const passengerCount = Number.isFinite(rawCount)
                    ? Math.max(1, Math.min(8, Math.round(rawCount)))
                    : 1;

                  const originStop =
                    typeof call.args?.originStop === 'string' &&
                    call.args.originStop.trim()
                      ? call.args.originStop.trim()
                      : currentLocation.label;
                  const destinationStop =
                    typeof call.args?.destinationStop === 'string' &&
                    call.args.destinationStop.trim()
                      ? call.args.destinationStop.trim()
                      : undefined;
                  const requestedRoute =
                    typeof call.args?.routeNumber === 'string' &&
                    call.args.routeNumber.trim()
                      ? call.args.routeNumber.trim()
                      : undefined;

                  let unitFare = 25;
                  let resolvedRoute = requestedRoute;

                  if (bookingKind === 'daily_pass') {
                    unitFare = serviceTier === 'vajra' ? 140 : 80;
                  } else if (bookingKind === 'monthly_pass') {
                    unitFare =
                      serviceTier === 'vayu_vajra'
                        ? 4000
                        : serviceTier === 'vajra'
                          ? 2000
                          : 1200;
                  } else {
                    const matchedRoute =
                      (destinationStop
                        ? lastRoutes.find(
                            (r) =>
                              r.alightingStop
                                .toLowerCase()
                                .includes(destinationStop.toLowerCase()) ||
                              r.headsign
                                .toLowerCase()
                                .includes(destinationStop.toLowerCase())
                          )
                        : undefined) ||
                      (requestedRoute
                        ? lastRoutes.find((r) =>
                            r.routeNumber
                              .toLowerCase()
                              .includes(requestedRoute.toLowerCase())
                          )
                        : undefined);
                    if (matchedRoute?.fareComparison) {
                      unitFare = matchedRoute.fareComparison.singleTicketInr;
                      resolvedRoute = resolvedRoute || matchedRoute.routeNumber;
                    } else {
                      unitFare =
                        serviceTier === 'vayu_vajra'
                          ? 250
                          : serviceTier === 'vajra'
                            ? 50
                            : 25;
                    }
                  }

                  const totalFare = unitFare * passengerCount;
                  const tierLabel =
                    serviceTier === 'vayu_vajra'
                      ? 'Vayu Vajra AC'
                      : serviceTier === 'vajra'
                        ? 'Vajra AC'
                        : 'Ordinary';
                  const title =
                    bookingKind === 'daily_pass'
                      ? `${tierLabel} Day Pass`
                      : bookingKind === 'monthly_pass'
                        ? `${tierLabel} Monthly Pass`
                        : `${tierLabel} Ticket`;

                  const booking: BookingDraftPayload = {
                    id: `bkg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    bookingKind,
                    serviceTier,
                    title,
                    routeNumber: resolvedRoute,
                    originStop: bookingKind === 'ticket' ? originStop : undefined,
                    destinationStop:
                      bookingKind === 'ticket' ? destinationStop : undefined,
                    passengerCount,
                    passengerName:
                      typeof call.args?.passengerName === 'string' &&
                      call.args.passengerName.trim()
                        ? call.args.passengerName.trim()
                        : undefined,
                    fareInr: totalFare,
                    status: 'prefilled',
                    createdAt: Date.now(),
                  };

                  sendJson(clientWs, { type: 'bookingPrefill', booking });
                  session?.sendToolResponse({
                    functionResponses: [
                      {
                        id: call.id,
                        name: call.name,
                        response: {
                          bookingTitle: title,
                          fareInr: totalFare,
                          passengerCount,
                          originStop: booking.originStop ?? null,
                          destinationStop: booking.destinationStop ?? null,
                          status:
                            bookingKind === 'ticket'
                              ? 'Pre-filled online payment card shown on screen'
                              : 'Pre-filled pass payment card shown on screen; caller can auto-fill name and ID via DigiLocker or upload ID from Gallery',
                        },
                      },
                    ],
                  });
                }
              }
            },
            onerror: (err) => {
              console.error('Gemini Live error:', err);
              sendJson(clientWs, {
                type: 'error',
                message: 'Voice call connection interrupted. Please try again.',
              });
            },
            onclose: () => {
              if (!isClosed) {
                sendJson(clientWs, {
                  type: 'error',
                  message: 'Voice call session ended.',
                });
              }
            },
          },
        });

        sendJson(clientWs, { type: 'ready' });

        // Kick off a crisp welcome or resumed-call greeting
        const initialPrompt = msg.resumeSummary
          ? `[Call resumed] ${msg.resumeSummary}. Greet in 5–7 words and ask what else they'd like to check.`
          : msg.initialQuery
            ? `[Call connected] Greet briefly in 3–4 words and immediately help with this request: "${msg.initialQuery}"`
            : `[Call connected] Say ONLY this exact greeting cleanly in English without mentioning any start location or bus stop yet: "Thanks for calling BusGuru. Where would you like to go?"`;

        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: initialPrompt }] }],
          turnComplete: true,
        });
      } catch (err) {
        console.error('Failed to connect Gemini Live:', err);
        sendJson(clientWs, {
          type: 'error',
          message:
            err instanceof Error
              ? `Could not connect voice desk: ${err.message}`
              : 'Could not connect to voice desk.',
        });
      }
      return;
    }

    if (!session) return;

    if (msg.type === 'audio') {
      session.sendRealtimeInput({
        audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
      });
    } else if (msg.type === 'text') {
      const cleanText = msg.text.trim();
      if (cleanText) {
        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: cleanText }] }],
          turnComplete: true,
        });
      }
    } else if (msg.type === 'updateLocation') {
      currentLocation = msg.location;
      try {
        session.sendContextUpdate({
          systemInstruction: buildSystemInstruction(currentLocation),
        });
      } catch {
        // ignore if session closing
      }
    } else if (msg.type === 'end') {
      cleanup();
    }
  });
}
