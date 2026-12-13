import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BmtcBusOption,
  BookingDraftPayload,
  CallFeedItem,
  CallState,
  FrequentDestination,
  LostFoundRecord,
  NearbyBusStop,
  RecentCallRecord,
  SupportTicketRecord,
  UserLocation,
  WsServerMessage,
} from '../types/transit';
import {
  deleteBookedTicket,
  deleteLostFoundReport,
  deleteRecentCall,
  deleteSupportTicket,
  loadBookedTickets,
  loadFrequents,
  loadLostFoundReports,
  loadRecentCalls,
  loadSupportTickets,
  recordFrequentDestination,
  removeFrequentDestination,
  saveBookedTicket,
  saveLostFoundReport,
  saveRecentCall,
  saveSupportTicket,
} from '../utils/storage';

function downsampleTo16k(buffer: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(buffer.length);
    for (let i = 0; i < buffer.length; i++) {
      const s = Math.max(-1, Math.min(1, buffer[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / 16000;
  const newLength = Math.floor(buffer.length / ratio);
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const idx = Math.floor(i * ratio);
    const s = Math.max(-1, Math.min(1, buffer[idx]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(len / 2);
  const float32 = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function useLiveCall() {
  const [callState, setCallState] = useState<CallState>('idle');
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [isSearchingRoutes, setIsSearchingRoutes] = useState(false);
  const [searchingQuery, setSearchingQuery] = useState('');
  const [refreshingCardId, setRefreshingCardId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [endReason, setEndReason] = useState<string | null>(null);
  const [feedItems, setFeedItems] = useState<CallFeedItem[]>([]);
  const [nearbyStops, setNearbyStops] = useState<string[]>([]);
  const [lastDestination, setLastDestination] = useState<string>('');
  const [resolvedOrigin, setResolvedOrigin] = useState<UserLocation | null>(null);
  const [isAssistantSpeaking, setIsAssistantSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);

  const [recentCalls, setRecentCalls] = useState<RecentCallRecord[]>(() =>
    loadRecentCalls()
  );
  const [frequents, setFrequents] = useState<FrequentDestination[]>(() =>
    loadFrequents()
  );
  const [supportTickets, setSupportTickets] = useState<SupportTicketRecord[]>(
    () => loadSupportTickets()
  );
  const [lostFoundReports, setLostFoundReports] = useState<LostFoundRecord[]>(
    () => loadLostFoundReports()
  );
  const [bookedTickets, setBookedTickets] = useState<BookingDraftPayload[]>(
    () => loadBookedTickets()
  );

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextStartTimeRef = useRef<number>(0);
  const isMutedRef = useRef<boolean>(false);
  const ringTimerRef = useRef<number | null>(null);
  const lookupTimerRef = useRef<number | null>(null);
  const inactivityTimerRef = useRef<number | null>(null);
  const lastSpeechActivityMsRef = useRef<number>(0);

  const callStateRef = useRef<CallState>('idle');
  const isAssistantSpeakingRef = useRef<boolean>(false);
  const isSearchingRoutesRef = useRef<boolean>(false);
  const isInactivityPausedRef = useRef<boolean>(false);

  const activeCallIdRef = useRef<string>('');
  const currentOriginRef = useRef<UserLocation | null>(null);
  const lastDestinationRef = useRef<string>('');
  const durationSecondsRef = useRef<number>(0);
  const feedItemsRef = useRef<CallFeedItem[]>([]);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    isAssistantSpeakingRef.current = isAssistantSpeaking;
  }, [isAssistantSpeaking]);

  useEffect(() => {
    isSearchingRoutesRef.current = isSearchingRoutes;
  }, [isSearchingRoutes]);

  useEffect(() => {
    feedItemsRef.current = feedItems;
  }, [feedItems]);

  useEffect(() => {
    durationSecondsRef.current = durationSeconds;
  }, [durationSeconds]);

  useEffect(() => {
    lastDestinationRef.current = lastDestination;
  }, [lastDestination]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = isSpeakerOn ? 1.0 : 0.25;
    }
  }, [isSpeakerOn]);

  // Call duration timer while connected
  useEffect(() => {
    if (callState !== 'connected') return;
    const id = window.setInterval(() => {
      setDurationSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [callState]);

  const persistCurrentCallSnapshot = useCallback((overrideFeed?: CallFeedItem[]) => {
    const callId = activeCallIdRef.current;
    const origin = currentOriginRef.current;
    const items = (overrideFeed ?? feedItemsRef.current).map((item) =>
      item.kind === 'caller' && !item.isFinal ? { ...item, isFinal: true } : item
    );
    const hasActionableCards = items.some(
      (item) =>
        (item.kind === 'routes' && item.routes.length > 0) ||
        item.kind === 'supportTicket' ||
        item.kind === 'lostFound' ||
        item.kind === 'booking'
    );
    if (!callId || !origin || !hasActionableCards) return;

    const latestRoute = [...items]
      .reverse()
      .find(
        (item): item is Extract<CallFeedItem, { kind: 'routes' }> =>
          item.kind === 'routes' && item.routes.length > 0
      );
    const latestTicket = [...items]
      .reverse()
      .find(
        (item): item is Extract<CallFeedItem, { kind: 'supportTicket' }> =>
          item.kind === 'supportTicket'
      );
    const latestLost = [...items]
      .reverse()
      .find(
        (item): item is Extract<CallFeedItem, { kind: 'lostFound' }> =>
          item.kind === 'lostFound'
      );
    const latestBooking = [...items]
      .reverse()
      .find(
        (item): item is Extract<CallFeedItem, { kind: 'booking' }> =>
          item.kind === 'booking'
      );

    const summaryLabel =
      latestRoute?.destination ||
      lastDestinationRef.current ||
      (latestTicket
        ? `${latestTicket.ticket.issueTitle} (${latestTicket.ticket.referenceId})`
        : undefined) ||
      (latestLost
        ? `Lost: ${latestLost.report.itemDescription} (${latestLost.report.referenceId})`
        : undefined) ||
      (latestBooking
        ? latestBooking.booking.title.replace(/\bSingle Ticket\b/gi, 'Ticket')
        : 'BMTC Support Call');

    const record: RecentCallRecord = {
      id: callId,
      endedAt: Date.now(),
      durationSeconds: durationSecondsRef.current,
      origin: latestRoute?.origin ?? origin,
      lastDestination: summaryLabel,
      feedItems: items,
    };

    const updated = saveRecentCall(record);
    setRecentCalls(updated);
  }, []);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    isAssistantSpeakingRef.current = false;
    setIsAssistantSpeaking(false);
  }, []);

  const stopRingTone = useCallback(() => {
    if (ringTimerRef.current !== null) {
      window.clearInterval(ringTimerRef.current);
      ringTimerRef.current = null;
    }
  }, []);

  const stopLookupSound = useCallback(() => {
    if (lookupTimerRef.current !== null) {
      window.clearInterval(lookupTimerRef.current);
      lookupTimerRef.current = null;
    }
  }, []);

  const clearInactivityTimer = useCallback(() => {
    if (inactivityTimerRef.current !== null) {
      window.clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
  }, []);

  const playLookupPulse = useCallback((ctx: AudioContext) => {
    try {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const target = gainNodeRef.current ?? ctx.destination;
      const now = ctx.currentTime;

      const osc1 = ctx.createOscillator();
      const g1 = ctx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(523.25, now);
      g1.gain.setValueAtTime(0.0001, now);
      g1.gain.exponentialRampToValueAtTime(0.028, now + 0.025);
      g1.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc1.connect(g1);
      g1.connect(target);
      osc1.start(now);
      osc1.stop(now + 0.2);

      const osc2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(659.25, now + 0.12);
      g2.gain.setValueAtTime(0.0001, now + 0.12);
      g2.gain.exponentialRampToValueAtTime(0.026, now + 0.15);
      g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      osc2.connect(g2);
      g2.connect(target);
      osc2.start(now + 0.12);
      osc2.stop(now + 0.36);
    } catch {
      // ignore audio context lookup chime errors
    }
  }, []);

  const startLookupSound = useCallback(() => {
    stopLookupSound();
    if (!outputCtxRef.current) return;
    playLookupPulse(outputCtxRef.current);
    lookupTimerRef.current = window.setInterval(() => {
      if (outputCtxRef.current) {
        playLookupPulse(outputCtxRef.current);
      }
    }, 1250);
  }, [playLookupPulse, stopLookupSound]);

  const playRingPulse = useCallback((ctx: AudioContext) => {
    try {
      const now = ctx.currentTime;
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const g = ctx.createGain();
      osc1.frequency.value = 440;
      osc2.frequency.value = 480;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.04, now + 0.04);
      g.gain.setValueAtTime(0.04, now + 0.55);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
      osc1.connect(g);
      osc2.connect(g);
      g.connect(ctx.destination);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.68);
      osc2.stop(now + 0.68);
    } catch {
      // ignore audio context ring errors
    }
  }, []);

  const cleanupResources = useCallback(() => {
    clearInactivityTimer();
    stopRingTone();
    stopLookupSound();
    stopPlaybackQueue();

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }

    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
      gainNodeRef.current = null;
    }

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'end' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    setMicLevel(0);
    setIsSearchingRoutes(false);
    isSearchingRoutesRef.current = false;
  }, [clearInactivityTimer, stopLookupSound, stopPlaybackQueue, stopRingTone]);

  const scheduleInactivityCheck = useCallback(() => {
    clearInactivityTimer();
    if (
      callStateRef.current !== 'connected' ||
      isAssistantSpeakingRef.current ||
      isSearchingRoutesRef.current ||
      isInactivityPausedRef.current
    ) {
      return;
    }
    inactivityTimerRef.current = window.setTimeout(() => {
      inactivityTimerRef.current = null;
      if (
        callStateRef.current === 'connected' &&
        !isAssistantSpeakingRef.current &&
        !isSearchingRoutesRef.current &&
        !isInactivityPausedRef.current
      ) {
        persistCurrentCallSnapshot();
        cleanupResources();
        setEndReason('Call ended after 5s of inactivity');
        callStateRef.current = 'ended';
        setCallState('ended');
      }
    }, 5000);
  }, [cleanupResources, clearInactivityTimer, persistCurrentCallSnapshot]);

  const setInactivityPaused = useCallback(
    (paused: boolean) => {
      isInactivityPausedRef.current = paused;
      if (paused) {
        clearInactivityTimer();
      } else {
        scheduleInactivityCheck();
      }
    },
    [clearInactivityTimer, scheduleInactivityCheck]
  );

  useEffect(() => {
    if (callState === 'connected' && !isAssistantSpeaking && !isSearchingRoutes) {
      scheduleInactivityCheck();
    } else {
      clearInactivityTimer();
    }
  }, [
    callState,
    clearInactivityTimer,
    isAssistantSpeaking,
    isSearchingRoutes,
    scheduleInactivityCheck,
  ]);

  useEffect(() => {
    return () => {
      cleanupResources();
    };
  }, [cleanupResources]);

  const appendCallerTranscript = useCallback((chunkText: string) => {
    if (!chunkText) return;
    setFeedItems((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.kind === 'caller' && !last.isFinal) {
        const updated = [...prev];
        updated[updated.length - 1] = {
          ...last,
          text: last.text + chunkText,
        };
        feedItemsRef.current = updated;
        return updated;
      }
      const finalizedPrev = prev.map((item) =>
        item.kind === 'caller' && !item.isFinal ? { ...item, isFinal: true } : item
      );
      const next: CallFeedItem[] = [
        ...finalizedPrev,
        {
          id: `caller-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'caller',
          text: chunkText,
          timestamp: Date.now(),
          isFinal: false,
        },
      ];
      feedItemsRef.current = next;
      return next;
    });
  }, []);

  const finalizeCallerSpeech = useCallback(() => {
    setFeedItems((prev) => {
      let changed = false;
      const next = prev.map((item) => {
        if (item.kind === 'caller' && !item.isFinal) {
          changed = true;
          return { ...item, isFinal: true };
        }
        return item;
      });
      if (!changed) return prev;
      feedItemsRef.current = next;
      return next;
    });
  }, []);

  const playAudioChunk = useCallback((base64Audio: string) => {
    const ctx = outputCtxRef.current;
    const gainNode = gainNodeRef.current;
    if (!ctx || !gainNode) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const floatData = base64ToFloat32(base64Audio);
    if (floatData.length === 0) return;

    const audioBuffer = ctx.createBuffer(1, floatData.length, 24000);
    audioBuffer.getChannelData(0).set(floatData);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(gainNode);

    const now = ctx.currentTime;
    const startTime = Math.max(now, nextStartTimeRef.current);
    source.start(startTime);
    nextStartTimeRef.current = startTime + audioBuffer.duration;

    activeSourcesRef.current.push(source);
    isAssistantSpeakingRef.current = true;
    clearInactivityTimer();
    setIsAssistantSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter(
        (s) => s !== source
      );
      if (activeSourcesRef.current.length === 0) {
        isAssistantSpeakingRef.current = false;
        setIsAssistantSpeaking(false);
      }
    };
  }, [clearInactivityTimer]);

  const startCall = useCallback(
    async (
      location: UserLocation,
      initialQuery?: string,
      resumeSummary?: string,
      seedFeedItems?: CallFeedItem[]
    ) => {
      cleanupResources();
      const newCallId = `call-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      activeCallIdRef.current = newCallId;
      currentOriginRef.current = location;

      const initialSeed = (seedFeedItems ?? []).map((item) =>
        item.kind === 'caller' ? { ...item, isFinal: true } : item
      );
      feedItemsRef.current = initialSeed;
      setFeedItems(initialSeed);

      setErrorMessage(null);
      setEndReason(null);
      setDurationSeconds(0);
      durationSecondsRef.current = 0;
      setLastDestination('');
      setResolvedOrigin(null);
      setIsMuted(false);
      callStateRef.current = 'ringing';
      setCallState('ringing');

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (err) {
        setCallState('error');
        setErrorMessage(
          err instanceof Error
            ? `Microphone access needed for voice call: ${err.message}`
            : 'Microphone permission denied. Please allow microphone access to call.'
        );
        return;
      }

      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      const gainNode = outputCtx.createGain();
      gainNode.gain.value = isSpeakerOn ? 1.0 : 0.25;
      gainNode.connect(outputCtx.destination);

      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      gainNodeRef.current = gainNode;
      nextStartTimeRef.current = outputCtx.currentTime;

      playRingPulse(outputCtx);
      ringTimerRef.current = window.setInterval(() => {
        if (outputCtxRef.current) {
          playRingPulse(outputCtxRef.current);
        }
      }, 1800);

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({ type: 'init', location, initialQuery, resumeSummary })
        );
      };

      ws.onmessage = (event) => {
        let msg: WsServerMessage;
        try {
          msg = JSON.parse(event.data as string) as WsServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'ready') {
          stopRingTone();
          callStateRef.current = 'connected';
          setCallState('connected');

          const source = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          const silentSink = inputCtx.createGain();
          silentSink.gain.value = 0;

          source.connect(processor);
          processor.connect(silentSink);
          silentSink.connect(inputCtx.destination);

          processor.onaudioprocess = (e) => {
            if (isMutedRef.current) {
              setMicLevel(0);
              return;
            }
            const channel = e.inputBuffer.getChannelData(0);
            let sum = 0;
            for (let i = 0; i < channel.length; i += 8) {
              sum += Math.abs(channel[i]);
            }
            const avg = Math.min(1, (sum / (channel.length / 8)) * 6);
            setMicLevel(avg);

            if (avg >= 0.06 && !isAssistantSpeakingRef.current) {
              const nowMs = Date.now();
              if (nowMs - lastSpeechActivityMsRef.current > 250) {
                lastSpeechActivityMsRef.current = nowMs;
                scheduleInactivityCheck();
              }
            }

            if (ws.readyState === WebSocket.OPEN) {
              const pcm16 = downsampleTo16k(channel, inputCtx.sampleRate);
              const b64 = int16ToBase64(pcm16);
              ws.send(JSON.stringify({ type: 'audio', data: b64 }));
            }
          };
        } else if (msg.type === 'audio') {
          stopLookupSound();
          playAudioChunk(msg.data);
        } else if (msg.type === 'interrupted') {
          stopLookupSound();
          stopPlaybackQueue();
          finalizeCallerSpeech();
          isAssistantSpeakingRef.current = false;
          scheduleInactivityCheck();
        } else if (msg.type === 'inputTranscript') {
          appendCallerTranscript(msg.text);
          scheduleInactivityCheck();
        } else if (msg.type === 'outputTranscript') {
          // Audio-only assistant output; finalize caller caption turn cleanly
          finalizeCallerSpeech();
        } else if (msg.type === 'turnComplete') {
          finalizeCallerSpeech();
        } else if (msg.type === 'toolStatus') {
          const searching = msg.status === 'searching';
          isSearchingRoutesRef.current = searching;
          setIsSearchingRoutes(searching);
          setSearchingQuery(msg.query || '');
          if (searching) {
            clearInactivityTimer();
            finalizeCallerSpeech();
            startLookupSound();
          } else {
            stopLookupSound();
            scheduleInactivityCheck();
          }
        } else if (msg.type === 'busRoutes') {
          finalizeCallerSpeech();
          const effectiveOrigin = msg.origin ?? currentOriginRef.current ?? location;
          if (msg.origin) {
            currentOriginRef.current = msg.origin;
            setResolvedOrigin(msg.origin);
          }
          setLastDestination(msg.destination);
          lastDestinationRef.current = msg.destination;

          if (msg.nearbyStops && msg.nearbyStops.length > 0) {
            setNearbyStops(msg.nearbyStops);
          }

          if (msg.routes.length > 0) {
            const topBus = msg.routes[0];
            const routeCard: CallFeedItem = {
              id: `routes-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              kind: 'routes',
              destination: msg.destination,
              origin: effectiveOrigin,
              routes: msg.routes,
              boardingStops: msg.boardingStops,
              timestamp: Date.now(),
            };

            setFeedItems((prev) => {
              const finalized = prev.map((item) =>
                item.kind === 'caller' && !item.isFinal
                  ? { ...item, isFinal: true }
                  : item
              );
              const next = [...finalized, routeCard];
              feedItemsRef.current = next;
              persistCurrentCallSnapshot(next);
              return next;
            });

            const updatedFreq = recordFrequentDestination(
              msg.destination,
              effectiveOrigin,
              topBus.routeNumber,
              topBus.fareComparison?.singleTicketInr ?? null
            );
            setFrequents(updatedFreq);
          }
        } else if (msg.type === 'passComparison') {
          finalizeCallerSpeech();
          const passCard: CallFeedItem = {
            id: `pass-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'pass',
            routeNumber: msg.routeNumber,
            fare: msg.fare,
            timestamp: Date.now(),
          };
          setFeedItems((prev) => {
            const next = [...prev, passCard];
            feedItemsRef.current = next;
            persistCurrentCallSnapshot(next);
            return next;
          });
        } else if (msg.type === 'supportTicket') {
          finalizeCallerSpeech();
          setSupportTickets(saveSupportTicket(msg.ticket));
          const card: CallFeedItem = {
            id: msg.ticket.id,
            kind: 'supportTicket',
            ticket: msg.ticket,
            timestamp: msg.ticket.createdAt,
          };
          setFeedItems((prev) => {
            const next = [...prev, card];
            feedItemsRef.current = next;
            persistCurrentCallSnapshot(next);
            return next;
          });
        } else if (msg.type === 'lostFound') {
          finalizeCallerSpeech();
          setLostFoundReports(saveLostFoundReport(msg.report));
          const card: CallFeedItem = {
            id: msg.report.id,
            kind: 'lostFound',
            report: msg.report,
            timestamp: msg.report.createdAt,
          };
          setFeedItems((prev) => {
            const next = [...prev, card];
            feedItemsRef.current = next;
            persistCurrentCallSnapshot(next);
            return next;
          });
        } else if (msg.type === 'bookingPrefill') {
          finalizeCallerSpeech();
          setBookedTickets(saveBookedTicket(msg.booking));
          const card: CallFeedItem = {
            id: msg.booking.id,
            kind: 'booking',
            booking: msg.booking,
            timestamp: msg.booking.createdAt,
          };
          setFeedItems((prev) => {
            const next = [...prev, card];
            feedItemsRef.current = next;
            persistCurrentCallSnapshot(next);
            return next;
          });
        } else if (msg.type === 'quotaExceeded') {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        } else if (msg.type === 'error') {
          persistCurrentCallSnapshot();
          setErrorMessage(msg.message);
          setCallState('error');
          cleanupResources();
        }
      };

      ws.onerror = () => {
        persistCurrentCallSnapshot();
        setErrorMessage('Could not connect to live voice desk.');
        setCallState('error');
        cleanupResources();
      };

      ws.onclose = () => {
        stopRingTone();
        stopLookupSound();
      };
    },
      [
        appendCallerTranscript,
        cleanupResources,
        clearInactivityTimer,
        finalizeCallerSpeech,
        isSpeakerOn,
        persistCurrentCallSnapshot,
        playAudioChunk,
        playRingPulse,
        scheduleInactivityCheck,
        startLookupSound,
        stopLookupSound,
        stopPlaybackQueue,
        stopRingTone,
      ]
  );

  const endCall = useCallback(() => {
    persistCurrentCallSnapshot();
    cleanupResources();
    setEndReason(null);
    callStateRef.current = 'ended';
    setCallState('ended');
  }, [cleanupResources, persistCurrentCallSnapshot]);

  const resetToDialer = useCallback(() => {
    persistCurrentCallSnapshot();
    cleanupResources();
    callStateRef.current = 'idle';
    setCallState('idle');
    setEndReason(null);
    setErrorMessage(null);
    setResolvedOrigin(null);
  }, [cleanupResources, persistCurrentCallSnapshot]);

  const dismissPassCard = useCallback(
    (cardId: string) => {
      setFeedItems((prev) => {
        const next = prev.filter((item) => item.id !== cardId);
        feedItemsRef.current = next;
        persistCurrentCallSnapshot(next);
        return next;
      });
    },
    [persistCurrentCallSnapshot]
  );

  const sendTextQuery = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        return;
      }
      finalizeCallerSpeech();
      const callerEntry: CallFeedItem = {
        id: `caller-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'caller',
        text: clean,
        timestamp: Date.now(),
        isFinal: true,
      };
      setFeedItems((prev) => {
        const next = [...prev, callerEntry];
        feedItemsRef.current = next;
        return next;
      });
      scheduleInactivityCheck();
      wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    },
    [finalizeCallerSpeech, scheduleInactivityCheck]
  );

  const updateCallLocation = useCallback(
    (location: UserLocation) => {
      currentOriginRef.current = location;
      scheduleInactivityCheck();
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'updateLocation', location }));
      }
    },
    [scheduleInactivityCheck]
  );

  const notifyUserActivity = useCallback(() => {
    scheduleInactivityCheck();
  }, [scheduleInactivityCheck]);

  const refreshRoutesForNewOrigin = useCallback(
    async (newOrigin: UserLocation, targetCardId?: string) => {
      updateCallLocation(newOrigin);

      const items = feedItemsRef.current;
      const target = targetCardId
        ? items.find(
            (i): i is Extract<CallFeedItem, { kind: 'routes' }> =>
              i.id === targetCardId && i.kind === 'routes'
          )
        : [...items]
            .reverse()
            .find(
              (i): i is Extract<CallFeedItem, { kind: 'routes' }> =>
                i.kind === 'routes'
            );

      if (!target) return;

      setRefreshingCardId(target.id);
      try {
        const res = await fetch('/api/routes/bmtc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            origin: newOrigin,
            destination: target.destination,
          }),
        });
        if (res.status === 429) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        const data = (await res.json()) as {
          routes?: BmtcBusOption[];
          nearbyStops?: string[];
          boardingStops?: NearbyBusStop[];
        };
        if (Array.isArray(data.nearbyStops) && data.nearbyStops.length > 0) {
          setNearbyStops(data.nearbyStops);
        }
        if (Array.isArray(data.routes)) {
          const freshRoutes = data.routes;
          const freshBoardingStops = data.boardingStops;
          setFeedItems((prev) => {
            const next = prev.map((item) =>
              item.id === target.id && item.kind === 'routes'
                ? {
                    ...item,
                    origin: newOrigin,
                    routes: freshRoutes.length > 0 ? freshRoutes : item.routes,
                    boardingStops:
                      freshBoardingStops && freshBoardingStops.length > 0
                        ? freshBoardingStops
                        : item.boardingStops,
                  }
                : item
            );
            feedItemsRef.current = next;
            persistCurrentCallSnapshot(next);
            return next;
          });
        }
      } catch {
        // retain existing card if refresh request fails
      } finally {
        setRefreshingCardId(null);
      }
    },
    [persistCurrentCallSnapshot, updateCallLocation]
  );

  const confirmBookingPayment = useCallback(
    (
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
    ) => {
      const ticketCode = `BMTC-${Math.floor(100000 + Math.random() * 900000)}`;
      const paidAt = Date.now();

      const existing = loadBookedTickets().find((b) => b.id === bookingId);
      const feedMatch = feedItemsRef.current.find(
        (i): i is Extract<CallFeedItem, { kind: 'booking' }> =>
          i.kind === 'booking' && i.booking.id === bookingId
      )?.booking;
      const baseBooking = existing || feedMatch;

      if (baseBooking) {
        const updatedBooking: BookingDraftPayload = {
          ...baseBooking,
          ...updates,
          status: 'paid',
          ticketCode,
          paidAt,
        };
        setBookedTickets(saveBookedTicket(updatedBooking));

        setFeedItems((prev) => {
          const next = prev.map((item) =>
            item.kind === 'booking' && item.booking.id === bookingId
              ? { ...item, booking: updatedBooking }
              : item
          );
          feedItemsRef.current = next;
          persistCurrentCallSnapshot(next);
          return next;
        });
      }
    },
    [persistCurrentCallSnapshot]
  );

  const deleteRecent = useCallback((id: string) => {
    setRecentCalls(deleteRecentCall(id));
  }, []);

  const deleteFrequent = useCallback((id: string) => {
    setFrequents(removeFrequentDestination(id));
  }, []);

  const deleteSupport = useCallback((id: string) => {
    setSupportTickets(deleteSupportTicket(id));
  }, []);

  const deleteLostFound = useCallback((id: string) => {
    setLostFoundReports(deleteLostFoundReport(id));
  }, []);

  const deleteBooking = useCallback((id: string) => {
    setBookedTickets(deleteBookedTicket(id));
  }, []);

  const recordFrequent = useCallback(
    (
      destination: string,
      origin: UserLocation,
      routeSummary: string,
      ticketInr: number | null
    ) => {
      setFrequents(
        recordFrequentDestination(destination, origin, routeSummary, ticketInr)
      );
    },
    []
  );

  const liveCallerText = (() => {
    const last = feedItems[feedItems.length - 1];
    if (last && last.kind === 'caller' && !last.isFinal) {
      return last.text;
    }
    return '';
  })();

  return {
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
    nearbyStops,
    lastDestination,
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
    updateCallLocation,
    refreshRoutesForNewOrigin,
    deleteRecent,
    deleteFrequent,
    deleteSupport,
    deleteLostFound,
    deleteBooking,
    recordFrequent,
  };
}
