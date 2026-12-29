"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Mic, Pencil, Square, X } from "lucide-react";
import { MotionConfig } from "motion/react";
import {
  formatMoney,
  MAX_ORDER_TEXT_LENGTH,
  type CartView,
  type Menu,
  type TurnPreview,
} from "@thela/core";
import { CoffeeMenu } from "@/components/coffee/coffee-menu";
import { OrderSlip, type PlacedOrder } from "@/components/coffee/order-slip";
import { Price } from "@/components/coffee/price";
import { VoiceMeter } from "@/components/coffee/voice-meter";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  COFFEE_PLACEHOLDER,
  coffeeSuggestions,
  formatOrderNumber,
  suggestionResultMessage,
} from "@/lib/coffee";
import { createPcmTap, encodePcm16, TARGET_SAMPLE_RATE, type PcmTap } from "@/lib/pcm";
import {
  readApiError,
  type SessionJson,
  type TurnAudioJson,
  type TurnClarificationJson,
  type TurnJson,
} from "@/lib/turn-json";
import type { ProviderStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { appendLiveTranscript, cleanTranscriptForPad, voiceStreamUrl } from "@/lib/voice-stream";

type Phase = "starting" | "ready" | "listening" | "hearing" | "transcribing" | "confirming" | "error";
type TurnSource = "voice" | "compose" | "confirm" | "cancel";

type Prompt = {
  kind: "clarified" | "info";
  message: string;
  heard?: string;
  candidates?: TurnClarificationJson["candidates"];
  sourceText?: string;
  partial?: boolean;
  /** The question came from a spoken utterance, so a candidate answer goes back as an utterance. */
  fromVoice?: boolean;
  /** The question came from typed pad text, so "Keep both" removes the unclear instruction from the pad. */
  fromCompose?: boolean;
  reason?: TurnClarificationJson["reason"];
};

type VadState = {
  /** Time of the first loud frame in the current clip. */
  aboveSince: number | null;
  /** Accumulated loud time in the current clip. */
  loudMs: number;
  speechDetected: boolean;
  lastVoiceAt: number;
  speechStartedAt: number;
  noiseFloor: number;
  lastTickAt: number;
};

const EMPTY_VAD: VadState = {
  aboveSince: null,
  loudMs: 0,
  speechDetected: false,
  lastVoiceAt: 0,
  speechStartedAt: 0,
  noiseFloor: 0.006,
  lastTickAt: 0,
};

type LiveUtterance = {
  id: number;
  socket: WebSocket | null;
  wsOpen: boolean;
  streamDead: boolean;
  queue: Uint8Array[];
  heardText: string;
  finalText: string | null;
  ended: boolean;
  stopRequested: boolean;
  stopTimer: number | null;
  previewTimer: number | null;
  previewAbort: AbortController | null;
  previewInFlight: boolean;
  pendingPreviewText: string;
  lastPreviewText: string;
  lastPreviewAt: number;
  previewSeq: number;
};

/** Coalesce keystrokes inside a word. A completed word (space, comma, or stop) applies at once. */
const LIVE_COMPOSE_KEY_MS = 200;
/** Wait this long after typing stops before an inline clarification appears for a compose turn. */
const CLARIFY_SETTLE_MS = 650;
/** Root-mean-square audio level that counts as speech. */
const VOICE_SPEECH_RMS = 0.02;
/** Loud time needed before a clip counts as speech and not a noise spike. */
const VOICE_START_MS = 140;
/** Quiet time that ends an utterance and sends it. */
const VOICE_SILENCE_MS = 1000;
/** A clip that reaches this length is sent even if the guest keeps talking. */
const VOICE_MAX_UTTERANCE_MS = 28000;
/** A clip with no confirmed speech is discarded after this time. */
const VOICE_NOISE_DISCARD_MS = 700;
/** Minimum gap between dry-run parses of live partial transcripts. */
const LIVE_PREVIEW_INTERVAL_MS = 320;
/** Time allowed for Sarvam to finalize after the client sends stop. */
const LIVE_STOP_TIMEOUT_MS = 2600;
/** Maximum PCM chunks buffered while the voice socket connects. Matches the relay cap. */
const LIVE_MAX_QUEUE_CHUNKS = 24;
/** Keep about half a second of audio before speech starts so the first word is not clipped. */
const PCM_PREROLL_MAX_BYTES = 16_000;

function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

/** Play reply speech. onDone runs on end, error, blocked autoplay, or a timeout. */
function playAudio(audio: TurnAudioJson, onDone: () => void): void {
  let finished = false;
  const fallback = window.setTimeout(() => done(), 15000);
  function done(): void {
    if (finished) return;
    finished = true;
    window.clearTimeout(fallback);
    onDone();
  }
  try {
    const player = new Audio(`data:${audio.mimeType};base64,${audio.base64}`);
    player.addEventListener("ended", done);
    player.addEventListener("error", done);
    void player.play().catch(done);
  } catch {
    done();
  }
}

export type CoffeeCounterProps = {
  menu: Menu;
  providers: ProviderStatus;
  className?: string;
};

/**
 * The live coffee counter: menu, order pad, and paper slip.
 * The live speech, preview, fallback, and pad state machine is shared by the home page and /kiosk.
 */
export function CoffeeCounter({ menu, providers, className }: CoffeeCounterProps) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("starting");
  const [applying, setApplying] = useState(false);
  const [composeUnresolved, setComposeUnresolved] = useState(false);
  const [lastComposed, setLastComposed] = useState("");
  const [voiceOn, setVoiceOn] = useState(false);
  const [cart, setCart] = useState<CartView>({ lines: [], itemCount: 0, subtotalMinor: 0, currency: menu.currency });
  /** Current live transcript shown in the pad, or null when no utterance is live or committing. */
  const [liveText, setLiveText] = useState<string | null>(null);
  /** Dry-run cart from partial speech. Null keeps the authoritative cart visible. */
  const [previewCart, setPreviewCart] = useState<CartView | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [placedOrder, setPlacedOrder] = useState<PlacedOrder | null>(null);
  /** Suggestions that changed nothing when tapped. Cleared when the cart changes. */
  const [dismissedSuggestions, setDismissedSuggestions] = useState<string[]>([]);
  const [slipOpen, setSlipOpen] = useState(false);
  /** On phones the fixed total bar hides while the inline slip is on screen. */
  const [slipInView, setSlipInView] = useState(false);
  const inlineSlipRef = useRef<HTMLDivElement | null>(null);

  const busyRef = useRef(false);
  /** Trimmed order pad text of the last compose request. "" means the pad is empty and in sync. */
  const lastComposedRef = useRef<string>("");
  /** Live compose pipeline. The newest pad text always wins, and only one request runs at a time. */
  const composeBusyRef = useRef(false);
  const pendingComposeRef = useRef<string | null>(null);
  const pendingComposeExplicitRef = useRef(false);
  const liveTimerRef = useRef<number | null>(null);
  const clarifyTimerRef = useRef<number | null>(null);
  const pumpComposeRef = useRef<() => Promise<void>>(async () => undefined);
  const queueComposeRef = useRef<(raw: string, explicit?: boolean) => void>(() => undefined);
  const textRef = useRef("");
  /** Trimmed pad text that the server last parsed cleanly. Used to undo an unclear tail. */
  const appliedPadRef = useRef("");
  const menuRef = useRef(menu);
  const voiceOnRef = useRef(false);
  const audioPlayingRef = useRef(false);
  const liveRef = useRef<LiveUtterance | null>(null);
  const liveSeqRef = useRef(0);
  const pcmTapRef = useRef<PcmTap | null>(null);
  const pcmReadyRef = useRef(false);
  const pcmRingRef = useRef<Uint8Array[]>([]);
  const pcmFrameRef = useRef<(frame: Float32Array, sampleRate: number) => void>(() => undefined);
  const previewRunnerRef = useRef<(live: LiveUtterance) => void>(() => undefined);
  const beginLiveRef = useRef<() => void>(() => undefined);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const orderPadRef = useRef<HTMLFormElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sampleBufferRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const vadRef = useRef<VadState>({ ...EMPTY_VAD });
  const vadTickRef = useRef<() => void>(() => undefined);
  const stopVoiceRef = useRef<() => void>(() => undefined);
  const levelRef = useRef(0);

  const settlePhase = useCallback(() => {
    setPhase(voiceOnRef.current ? "listening" : "ready");
  }, []);

  const resetVad = useCallback(() => {
    vadRef.current = { ...EMPTY_VAD, noiseFloor: vadRef.current.noiseFloor };
  }, []);

  const clearLiveTimer = useCallback(() => {
    if (liveTimerRef.current !== null) {
      window.clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
  }, []);

  const clearClarifyTimer = useCallback(() => {
    if (clarifyTimerRef.current !== null) {
      window.clearTimeout(clarifyTimerRef.current);
      clarifyTimerRef.current = null;
    }
  }, []);

  /** Record the pad text that the server has applied (or is applying) and keep render state in step. */
  const setComposed = useCallback((value: string) => {
    lastComposedRef.current = value;
    setLastComposed(value);
  }, []);

  const releaseLiveResources = useCallback((live: LiveUtterance) => {
    live.ended = true;
    if (live.stopTimer !== null) {
      window.clearTimeout(live.stopTimer);
      live.stopTimer = null;
    }
    if (live.previewTimer !== null) {
      window.clearTimeout(live.previewTimer);
      live.previewTimer = null;
    }
    live.previewAbort?.abort();
    live.previewAbort = null;
    live.previewSeq += 1;
    const socket = live.socket;
    live.socket = null;
    live.wsOpen = false;
    live.queue.length = 0;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      try {
        if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
          socket.close(1000, "done");
        }
      } catch {
        // The socket already closed. Nothing to clean up.
      }
    }
  }, []);

  const clearLiveUi = useCallback((live: LiveUtterance) => {
    if (liveRef.current === live) liveRef.current = null;
    if (liveSeqRef.current !== live.id) return;
    setLiveText(null);
    setPreviewCart(null);
  }, []);

  const discardRecorder = useCallback(() => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    chunksRef.current = [];
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // The recorder already stopped. Nothing to clean up.
        }
      }
    }
  }, []);

  /** Stop and throw away the current clip, for example when the guest confirms mid-sentence. */
  const cancelActiveCapture = useCallback(() => {
    discardRecorder();
    resetVad();
    pcmRingRef.current = [];
    const live = liveRef.current;
    if (live) {
      liveRef.current = null;
      releaseLiveResources(live);
      clearLiveUi(live);
    }
  }, [clearLiveUi, discardRecorder, releaseLiveResources, resetVad]);

  /**
   * Dry-run the latest partial transcript. Only one preview request runs at a time and requests
   * are spaced by LIVE_PREVIEW_INTERVAL_MS. Results from older utterances are ignored.
   */
  const previewTextForLive = useCallback(
    async (live: LiveUtterance) => {
      if (live.ended || live.stopRequested || liveRef.current !== live) return;
      const text = live.pendingPreviewText.trim();
      if (text.length === 0 || text === live.lastPreviewText) return;
      const now = performance.now();
      const wait = live.lastPreviewAt + LIVE_PREVIEW_INTERVAL_MS - now;
      if (wait > 0) {
        if (live.previewTimer === null) {
          live.previewTimer = window.setTimeout(() => {
            live.previewTimer = null;
            previewRunnerRef.current(live);
          }, wait);
        }
        return;
      }
      if (!sessionId) return;
      live.lastPreviewText = text;
      live.lastPreviewAt = now;
      live.previewInFlight = true;
      const seq = ++live.previewSeq;
      const controller = new AbortController();
      live.previewAbort = controller;
      try {
        const response = await fetch("/api/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, text }),
          signal: controller.signal,
        });
        if (response.ok) {
          const data = (await response.json().catch(() => null)) as Partial<TurnPreview> | null;
          const valid =
            data !== null &&
            typeof data === "object" &&
            typeof data.applied === "boolean" &&
            typeof data.cart === "object" &&
            data.cart !== null;
          if (
            valid &&
            data?.applied === true &&
            data.cart &&
            !live.ended &&
            !live.stopRequested &&
            liveRef.current === live &&
            seq === live.previewSeq
          ) {
            setPreviewCart(data.cart);
          }
        }
      } catch {
        // Live preview is best effort. The final transcript is parsed again by /api/turn.
      } finally {
        if (live.previewAbort === controller) live.previewAbort = null;
        live.previewInFlight = false;
      }
      if (
        !live.ended &&
        !live.stopRequested &&
        liveRef.current === live &&
        live.pendingPreviewText.trim() !== live.lastPreviewText
      ) {
        previewRunnerRef.current(live);
      }
    },
    [sessionId],
  );

  useEffect(() => {
    previewRunnerRef.current = (live) => {
      void previewTextForLive(live);
    };
  }, [previewTextForLive]);

  const scheduleLivePreview = useCallback((live: LiveUtterance, text: string) => {
    live.pendingPreviewText = text;
    if (live.previewInFlight || live.previewTimer !== null) return;
    previewRunnerRef.current(live);
  }, []);

  const resetComposer = useCallback(() => {
    setComposed("");
    appliedPadRef.current = "";
    textRef.current = "";
    setText("");
  }, [setComposed]);

  /**
   * Update the shared state from a turn and put clarifications right under the order pad.
   * A compose clarification while the guest is still typing waits for a quiet beat, so partial
   * words never flash errors. An explicit action (Enter, a chip, voice, confirm) shows it at once.
   */
  const applyTurn = useCallback(
    (turn: TurnJson, source: TurnSource, options?: { explicit?: boolean }) => {
      setError(null);
      setCart(turn.cart);
      const explicit = options?.explicit ?? true;
      if (turn.status === "confirmed" && turn.order) setPlacedOrder(turn.order);
      else if (turn.status === "applied" || turn.status === "cancelled") setPlacedOrder(null);

      if (turn.status === "clarified" || turn.status === "other") {
        const heard = source === "voice" ? turn.transcript.trim() : "";
        const kind = turn.status === "clarified" ? ("clarified" as const) : ("info" as const);
        const clarification = turn.clarification;
        const details = clarification
          ? {
              reason: clarification.reason,
              ...(clarification.candidates.length > 0 ? { candidates: clarification.candidates } : {}),
              ...(clarification.sourceText ? { sourceText: clarification.sourceText } : {}),
              ...(clarification.partial ? { partial: true } : {}),
            }
          : {};
        clearClarifyTimer();
        if (source === "compose" && turn.status === "clarified" && !explicit) {
          const clarifiedText = turn.transcript.trim();
          clarifyTimerRef.current = window.setTimeout(() => {
            clarifyTimerRef.current = null;
            if (textRef.current.trim() !== clarifiedText) return;
            setPrompt({ kind, message: turn.replyText, ...(source === "compose" ? { fromCompose: true } : {}), ...details });
            setNotice(null);
            setAnnouncement(turn.replyText);
          }, CLARIFY_SETTLE_MS);
        } else {
          setPrompt({
            kind,
            message: turn.replyText,
            ...(heard !== "" ? { heard } : {}),
            ...(source === "voice" ? { fromVoice: true } : {}),
            ...(source === "compose" ? { fromCompose: true } : {}),
            ...details,
          });
          setNotice(null);
          setAnnouncement(turn.replyText);
        }
      } else {
        clearClarifyTimer();
        setPrompt(null);
        setDismissedSuggestions([]);
        if (turn.status === "unchanged" || turn.status === "cancelled") {
          // One message for the visible status and the live region. Never announce a change that did not happen.
          setNotice(turn.replyText);
          setAnnouncement(turn.replyText);
        } else if (turn.status === "confirmed" && turn.order) {
          setNotice(null);
          setAnnouncement(`Order placed. Your order number is ${formatOrderNumber(turn.order.externalId)}.`);
        } else {
          setNotice(null);
          setAnnouncement(turn.replyText);
        }
      }

      if (turn.replyAudio) {
        audioPlayingRef.current = true;
        playAudio(turn.replyAudio, () => {
          audioPlayingRef.current = false;
        });
      }
    },
    [clearClarifyTimer],
  );

  /**
   * The waiter keeps the order pad in step with voice turns.
   * An applied voice phrase goes into the pad. A placed or cleared order empties the pad.
   */
  const handleVoiceTurn = useCallback(
    (turn: TurnJson) => {
      if (turn.status === "confirmed" || turn.status === "cancelled") {
        resetComposer();
        return;
      }
      // A partial clarification applied the clear items, so the spoken phrase belongs in the pad too.
      const appliedPart = turn.status === "applied" || (turn.status === "clarified" && turn.clarification?.partial === true);
      if (!appliedPart) return;
      const phrase = cleanTranscriptForPad(turn.transcript);
      if (phrase.length === 0) return;
      const base = textRef.current.trim();
      const next = base.length === 0 ? phrase : `${base}, ${phrase}`;
      if (next.length > MAX_ORDER_TEXT_LENGTH) return;
      // The voice turn already updated the draft, so mark the new pad text as composed.
      appliedPadRef.current = next.trim();
      setComposed(next.trim());
      textRef.current = next;
      setText(next);
    },
    [resetComposer, setComposed],
  );

  const sendAudio = useCallback(
    async (blob: Blob, fileName: string) => {
      if (!sessionId) {
        busyRef.current = false;
        settlePhase();
        return;
      }
      busyRef.current = true;
      setPhase("transcribing");
      try {
        const form = new FormData();
        form.append("sessionId", sessionId);
        form.append("audio", blob, fileName);
        const response = await fetch("/api/turn", { method: "POST", body: form });
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          setError(readApiError(data));
          // A spent voice quota will not clear by listening again. Stop the mic and let the guest type or read the wait time.
          if (response.status === 429) stopVoiceRef.current();
          return;
        }
        const turn = data as TurnJson;
        applyTurn(turn, "voice");
        handleVoiceTurn(turn);
      } catch {
        setError("Network error. Check your connection and try again.");
      } finally {
        busyRef.current = false;
        settlePhase();
        queueComposeRef.current(textRef.current, false);
      }
    },
    [applyTurn, handleVoiceTurn, sessionId, settlePhase],
  );

  /**
   * Send the whole order pad text to /api/compose. The server replaces the draft with the order
   * that the text describes, and the field keeps its text so the guest can keep editing.
   * Live typing keeps only the newest pad text queued while one request is in flight.
   */
  const pumpCompose = useCallback(async () => {
    if (composeBusyRef.current || busyRef.current) return;
    const pending = pendingComposeRef.current;
    if (pending === null) return;
    pendingComposeRef.current = null;
    const explicit = pendingComposeExplicitRef.current;
    pendingComposeExplicitRef.current = false;
    if (pending === lastComposedRef.current) return;

    const previousComposed = lastComposedRef.current;
    setComposed(pending);
    composeBusyRef.current = true;
    busyRef.current = true;
    cancelActiveCapture();
    clearClarifyTimer();
    setError(null);
    setApplying(true);
    try {
      const response = await fetch("/api/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, text: pending }),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setComposed(previousComposed);
        setComposeUnresolved(false);
        setError(readApiError(data));
        return;
      }
      const turn = data as TurnJson;
      if (turn.status === "applied" || turn.status === "unchanged") appliedPadRef.current = pending;
      else if (turn.status === "cancelled") appliedPadRef.current = "";
      applyTurn(turn, "compose", { explicit });
      setComposeUnresolved(turn.status === "clarified");
    } catch {
      setComposed(previousComposed);
      setComposeUnresolved(false);
      setError("Network error. Check your connection and try again.");
    } finally {
      composeBusyRef.current = false;
      busyRef.current = false;
      setApplying(false);
      if (pendingComposeRef.current !== null) {
        void pumpComposeRef.current();
      } else {
        settlePhase();
      }
    }
  }, [applyTurn, cancelActiveCapture, clearClarifyTimer, sessionId, setComposed, settlePhase]);

  useEffect(() => {
    pumpComposeRef.current = pumpCompose;
  }, [pumpCompose]);

  /** Queue the newest pad text for compose. explicit turns show clarifications at once. */
  const queueCompose = useCallback(
    (raw: string, explicit = false) => {
      if (!sessionId) return;
      const trimmed = raw.trim();
      if (trimmed === lastComposedRef.current && pendingComposeRef.current === null && !composeBusyRef.current) return;
      if (explicit) pendingComposeExplicitRef.current = true;
      pendingComposeRef.current = trimmed;
      void pumpComposeRef.current();
    },
    [sessionId],
  );

  useEffect(() => {
    queueComposeRef.current = queueCompose;
  }, [queueCompose]);

  const confirmOrder = useCallback(async () => {
    if (!sessionId || busyRef.current) return;
    clearLiveTimer();
    clearClarifyTimer();
    pendingComposeRef.current = null;
    pendingComposeExplicitRef.current = false;
    busyRef.current = true;
    cancelActiveCapture();
    setError(null);
    setPhase("confirming");
    try {
      const response = await fetch("/api/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setError(readApiError(data));
        return;
      }
      const turn = data as TurnJson;
      applyTurn(turn, "confirm");
      if (turn.status === "confirmed") resetComposer();
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      busyRef.current = false;
      settlePhase();
      queueComposeRef.current(textRef.current, false);
    }
  }, [applyTurn, cancelActiveCapture, clearClarifyTimer, clearLiveTimer, resetComposer, sessionId, settlePhase]);

  const cancelOrder = useCallback(async () => {
    if (!sessionId || busyRef.current) return;
    clearLiveTimer();
    clearClarifyTimer();
    pendingComposeRef.current = null;
    pendingComposeExplicitRef.current = false;
    busyRef.current = true;
    cancelActiveCapture();
    setError(null);
    setPhase("confirming");
    try {
      const response = await fetch("/api/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setError(readApiError(data));
        return;
      }
      applyTurn(data as TurnJson, "cancel");
      resetComposer();
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      busyRef.current = false;
      settlePhase();
      queueComposeRef.current(textRef.current, false);
    }
  }, [applyTurn, cancelActiveCapture, clearClarifyTimer, clearLiveTimer, resetComposer, sessionId, settlePhase]);

  const stopRecorderAndGetBlob = useCallback((): Promise<Blob | null> => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    const chunks = chunksRef.current;
    chunksRef.current = [];
    if (!recorder) return Promise.resolve(null);
    return new Promise<Blob | null>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
      };
      if (recorder.state === "inactive") {
        finish();
        return;
      }
      recorder.onstop = finish;
      try {
        recorder.stop();
      } catch {
        finish();
      }
    });
  }, []);

  const startRecorder = useCallback((): boolean => {
    const stream = streamRef.current;
    if (!stream || recorderRef.current) return false;
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((type) =>
      MediaRecorder.isTypeSupported(type),
    );
    try {
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      chunksRef.current = chunks;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.start();
      recorderRef.current = recorder;
      return true;
    } catch {
      return false;
    }
  }, []);

  /**
   * Fall back to the REST clip path when the streaming socket fails, stalls, or times out.
   * The parallel MediaRecorder clip holds the complete utterance, so no speech is lost.
   */
  const fallbackLiveToClip = useCallback(
    async (live: LiveUtterance) => {
      if (live.ended) return;
      live.ended = true;
      live.stopRequested = true;
      if (liveRef.current === live) liveRef.current = null;
      if (live.stopTimer !== null) {
        window.clearTimeout(live.stopTimer);
        live.stopTimer = null;
      }
      if (live.previewTimer !== null) {
        window.clearTimeout(live.previewTimer);
        live.previewTimer = null;
      }
      live.previewAbort?.abort();
      live.previewAbort = null;
      live.previewSeq += 1;
      live.queue = [];
      const socket = live.socket;
      live.socket = null;
      live.wsOpen = false;
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        try {
          if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
            socket.close(1000, "fallback");
          }
        } catch {
          // The socket already closed. The recorded clip is still available.
        }
      }
      busyRef.current = true;
      resetVad();
      setPhase("transcribing");
      const blob = await stopRecorderAndGetBlob();
      clearLiveUi(live);
      if (!blob || blob.size === 0) {
        busyRef.current = false;
        settlePhase();
        return;
      }
      const type = blob.type || "audio/webm";
      const extension = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
      await sendAudio(blob, `order.${extension}`);
    },
    [clearLiveUi, resetVad, sendAudio, settlePhase, stopRecorderAndGetBlob],
  );

  /**
   * Apply the authoritative final transcript through the utterance path. The preview never mutates
   * the draft; this request is the only voice mutation for the utterance.
   */
  const commitLiveFinal = useCallback(
    async (live: LiveUtterance, rawText: string) => {
      if (live.ended) return;
      const transcript = rawText.trim();
      live.ended = true;
      live.finalText = transcript;
      live.stopRequested = true;
      if (liveRef.current === live) liveRef.current = null;
      if (live.stopTimer !== null) {
        window.clearTimeout(live.stopTimer);
        live.stopTimer = null;
      }
      if (live.previewTimer !== null) {
        window.clearTimeout(live.previewTimer);
        live.previewTimer = null;
      }
      live.previewAbort?.abort();
      live.previewAbort = null;
      live.previewSeq += 1;
      live.queue = [];
      const socket = live.socket;
      live.socket = null;
      live.wsOpen = false;
      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        try {
          if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
            socket.close(1000, "final");
          }
        } catch {
          // The relay already closed after sending the final transcript.
        }
      }
      discardRecorder();
      resetVad();

      if (!sessionId) {
        clearLiveUi(live);
        settlePhase();
        return;
      }
      if (transcript.length > 0 && appendLiveTranscript(textRef.current, cleanTranscriptForPad(transcript)).length > MAX_ORDER_TEXT_LENGTH) {
        clearLiveUi(live);
        setError("The order pad is full. Confirm the order or shorten the pad before adding more.");
        settlePhase();
        return;
      }
      if (transcript.length === 0) {
        clearLiveUi(live);
        settlePhase();
        return;
      }

      busyRef.current = true;
      setError(null);
      setPhase("transcribing");
      setLiveText(transcript);
      try {
        const response = await fetch("/api/turn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, text: transcript }),
        });
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          setError(readApiError(data));
          return;
        }
        const turn = data as TurnJson;
        applyTurn(turn, "voice");
        handleVoiceTurn(turn);
      } catch {
        setError("Network error. Check your connection and try again.");
      } finally {
        clearLiveUi(live);
        busyRef.current = false;
        settlePhase();
        queueComposeRef.current(textRef.current, false);
      }
    },
    [applyTurn, clearLiveUi, discardRecorder, handleVoiceTurn, resetVad, sessionId, settlePhase],
  );

  const handleLiveMessage = useCallback(
    (live: LiveUtterance, raw: string) => {
      if (liveRef.current !== live || live.ended) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw) as unknown;
      } catch {
        return;
      }
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return;
      const message = parsed as Record<string, unknown>;
      if (message.type === "partial") {
        if (typeof message.text !== "string" || live.stopRequested) return;
        const text = message.text.trim();
        live.heardText = text;
        setLiveText(text);
        if (text.length > 0) scheduleLivePreview(live, text);
        return;
      }
      if (message.type === "final") {
        if (typeof message.text !== "string") return;
        void commitLiveFinal(live, message.text);
        return;
      }
      if (message.type !== "error") return;
      const code = typeof message.code === "string" ? message.code : "VOICE_STREAM_ERROR";
      const detail =
        typeof message.message === "string" && message.message.length > 0
          ? message.message
          : "Live transcription stopped. Please try again.";
      if (code === "VOICE_RATE_LIMITED" || code === "VOICE_NOT_CONFIGURED") {
        if (liveRef.current === live) liveRef.current = null;
        releaseLiveResources(live);
        clearLiveUi(live);
        discardRecorder();
        resetVad();
        stopVoiceRef.current();
        setError(
          code === "VOICE_NOT_CONFIGURED"
            ? "Live voice input is not configured. Please type your order."
            : detail,
        );
        return;
      }
      if (message.fatal === true) {
        live.streamDead = true;
        if (live.previewTimer !== null) {
          window.clearTimeout(live.previewTimer);
          live.previewTimer = null;
        }
        live.previewAbort?.abort();
        live.previewAbort = null;
        live.previewSeq += 1;
        live.queue = [];
        const socket = live.socket;
        live.socket = null;
        live.wsOpen = false;
        if (socket) {
          socket.onopen = null;
          socket.onmessage = null;
          socket.onerror = null;
          socket.onclose = null;
          try {
            socket.close(1000, "dead");
          } catch {
            // The socket already closed. The recorded clip is still available.
          }
        }
        if (live.stopRequested) void fallbackLiveToClip(live);
      }
    },
    [clearLiveUi, commitLiveFinal, discardRecorder, fallbackLiveToClip, releaseLiveResources, resetVad, scheduleLivePreview],
  );

  /** Open one utterance WebSocket when speech is confirmed. Audio is queued until the socket opens. */
  const beginLiveUtterance = useCallback(() => {
    if (liveRef.current || busyRef.current || !sessionId || !voiceOnRef.current || !pcmReadyRef.current) return;
    if (typeof WebSocket === "undefined") return;
    let url: string;
    try {
      url = voiceStreamUrl(window.location, menuRef.current);
    } catch {
      return;
    }
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      return;
    }
    socket.binaryType = "arraybuffer";
    const preRoll = pcmRingRef.current;
    pcmRingRef.current = [];
    const live: LiveUtterance = {
      id: (liveSeqRef.current += 1),
      socket,
      wsOpen: false,
      streamDead: false,
      queue: [...preRoll],
      heardText: "",
      finalText: null,
      ended: false,
      stopRequested: false,
      stopTimer: null,
      previewTimer: null,
      previewAbort: null,
      previewInFlight: false,
      pendingPreviewText: "",
      lastPreviewText: "",
      lastPreviewAt: 0,
      previewSeq: 0,
    };
    liveRef.current = live;
    setLiveText("");
    setPreviewCart(null);

    socket.onopen = () => {
      if (liveRef.current !== live || live.ended || live.streamDead) {
        try {
          socket.close(1000, "done");
        } catch {
          // The socket already closed.
        }
        return;
      }
      live.wsOpen = true;
      const queued = live.queue;
      live.queue = [];
      for (const chunk of queued) {
        if (socket.readyState !== WebSocket.OPEN) break;
        try {
          socket.send(chunk);
        } catch {
          live.streamDead = true;
          live.wsOpen = false;
          live.queue = [];
          try {
            socket.close(1000, "dead");
          } catch {
            // The socket already closed. The recorded clip is still available.
          }
          return;
        }
      }
    };
    socket.onmessage = (event: MessageEvent<unknown>) => {
      if (liveRef.current !== live || live.ended || typeof event.data !== "string") return;
      handleLiveMessage(live, event.data);
    };
    socket.onerror = () => {
      // onclose runs next and decides whether to finish with the recorded clip.
    };
    socket.onclose = () => {
      if (liveRef.current !== live || live.ended) return;
      live.socket = null;
      live.wsOpen = false;
      live.streamDead = true;
      live.queue = [];
      if (live.previewTimer !== null) {
        window.clearTimeout(live.previewTimer);
        live.previewTimer = null;
      }
      live.previewAbort?.abort();
      live.previewAbort = null;
      live.previewSeq += 1;
      if (live.stopRequested) void fallbackLiveToClip(live);
    };
  }, [fallbackLiveToClip, handleLiveMessage, sessionId]);

  useEffect(() => {
    beginLiveRef.current = beginLiveUtterance;
  }, [beginLiveUtterance]);

  /** Route each PCM frame: into the live utterance while active, otherwise into the pre-roll ring. */
  const handlePcmFrame = useCallback((frame: Float32Array, sampleRate: number) => {
    if (!voiceOnRef.current || busyRef.current || audioPlayingRef.current) return;
    let bytes: Uint8Array;
    try {
      bytes = encodePcm16(frame, sampleRate);
    } catch {
      return;
    }
    if (bytes.byteLength === 0) return;
    const live = liveRef.current;
    if (live) {
      if (live.ended || live.stopRequested) return;
      if (live.wsOpen && live.socket && live.socket.readyState === WebSocket.OPEN) {
        try {
          live.socket.send(bytes);
        } catch {
          live.streamDead = true;
          live.wsOpen = false;
          live.queue = [];
          const socket = live.socket;
          live.socket = null;
          socket?.close();
        }
      } else if (!live.streamDead) {
        live.queue.push(bytes);
        if (live.queue.length > LIVE_MAX_QUEUE_CHUNKS) {
          live.streamDead = true;
          live.queue = [];
          live.wsOpen = false;
          const socket = live.socket;
          live.socket = null;
          if (socket) {
            socket.onopen = null;
            socket.onmessage = null;
            socket.onerror = null;
            socket.onclose = null;
            try {
              socket.close(1000, "slow");
            } catch {
              // The socket already closed. The recorded clip is still available.
            }
          }
        }
      }
      return;
    }
    const ring = pcmRingRef.current;
    ring.push(bytes);
    let total = 0;
    for (const part of ring) total += part.byteLength;
    while (ring.length > 1 && total > PCM_PREROLL_MAX_BYTES) {
      const removed = ring.shift();
      total -= removed?.byteLength ?? 0;
    }
  }, []);

  useEffect(() => {
    pcmFrameRef.current = handlePcmFrame;
  }, [handlePcmFrame]);

  const finishUtterance = useCallback(async () => {
    const live = liveRef.current;
    resetVad();
    if (live && !live.ended) {
      if (live.stopRequested) return;
      live.stopRequested = true;
      if (live.previewTimer !== null) {
        window.clearTimeout(live.previewTimer);
        live.previewTimer = null;
      }
      live.previewAbort?.abort();
      live.previewAbort = null;
      live.previewSeq += 1;
      const socket = live.socket;
      if (live.streamDead || !socket || !live.wsOpen || socket.readyState !== WebSocket.OPEN) {
        void fallbackLiveToClip(live);
        return;
      }
      setPhase("transcribing");
      try {
        socket.send(JSON.stringify({ type: "stop" }));
      } catch {
        void fallbackLiveToClip(live);
        return;
      }
      live.stopTimer = window.setTimeout(() => {
        live.stopTimer = null;
        if (liveRef.current === live && !live.ended) void fallbackLiveToClip(live);
      }, LIVE_STOP_TIMEOUT_MS);
      return;
    }

    busyRef.current = true;
    const blob = await stopRecorderAndGetBlob();
    if (!blob || blob.size === 0) {
      busyRef.current = false;
      settlePhase();
      return;
    }
    const type = blob.type || "audio/webm";
    const extension = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
    await sendAudio(blob, `order.${extension}`);
  }, [fallbackLiveToClip, resetVad, sendAudio, settlePhase, stopRecorderAndGetBlob]);

  /**
   * Hands-free voice activity loop. It watches the microphone level, starts a clip at the first loud
   * frame, opens the live speech stream, and finishes the utterance after VOICE_SILENCE_MS of quiet.
   */
  const vadTick = useCallback(() => {
    if (!voiceOnRef.current) {
      rafRef.current = null;
      return;
    }
    rafRef.current = window.requestAnimationFrame(() => vadTickRef.current());
    const analyser = analyserRef.current;
    const buffer = sampleBufferRef.current;
    if (!analyser || !buffer) return;

    const now = performance.now();
    const vad = vadRef.current;
    const dt = vad.lastTickAt === 0 ? 0 : Math.min(now - vad.lastTickAt, 200);
    vad.lastTickAt = now;

    if (busyRef.current || audioPlayingRef.current) {
      levelRef.current = 0;
      if (recorderRef.current || liveRef.current) cancelActiveCapture();
      vad.aboveSince = null;
      vad.loudMs = 0;
      vad.speechDetected = false;
      return;
    }
    if (liveRef.current?.stopRequested) {
      levelRef.current = 0;
      return;
    }

    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (let index = 0; index < buffer.length; index += 1) {
      const value = buffer[index] ?? 0;
      sum += value * value;
    }
    const rms = Math.sqrt(sum / buffer.length);
    levelRef.current = rms;
    const threshold = Math.max(VOICE_SPEECH_RMS, vad.noiseFloor * 2.5);
    const loud = rms >= threshold;
    const recorder = recorderRef.current;

    if (!recorder) {
      if (loud) {
        if (vad.aboveSince === null) {
          vad.aboveSince = now;
          vad.loudMs = 0;
          vad.speechDetected = false;
          if (!startRecorder()) {
            vad.aboveSince = null;
            return;
          }
        }
        vad.loudMs += dt;
        if (vad.loudMs >= VOICE_START_MS) {
          vad.speechDetected = true;
          vad.speechStartedAt = vad.aboveSince ?? now;
          vad.lastVoiceAt = now;
          setPhase("hearing");
          beginLiveRef.current();
        }
      } else {
        vad.noiseFloor = Math.min(0.03, Math.max(0.004, vad.noiseFloor * 0.97 + rms * 0.03));
      }
      return;
    }

    if (!vad.speechDetected) {
      if (loud) {
        vad.loudMs += dt;
        vad.lastVoiceAt = now;
      }
      if (vad.loudMs >= VOICE_START_MS) {
        vad.speechDetected = true;
        vad.speechStartedAt = vad.aboveSince ?? now;
        vad.lastVoiceAt = now;
        setPhase("hearing");
        beginLiveRef.current();
        return;
      }
      if (now - (vad.aboveSince ?? now) >= VOICE_NOISE_DISCARD_MS) {
        cancelActiveCapture();
        vad.aboveSince = null;
        vad.loudMs = 0;
      }
      return;
    }

    if (loud) vad.lastVoiceAt = now;
    const silentFor = now - vad.lastVoiceAt;
    const spokenFor = now - vad.speechStartedAt;
    if (silentFor >= VOICE_SILENCE_MS || spokenFor >= VOICE_MAX_UTTERANCE_MS) {
      void finishUtterance();
    }
  }, [cancelActiveCapture, finishUtterance, startRecorder]);

  const startVoice = useCallback(async () => {
    if (voiceOnRef.current || !sessionId || !providers.speechInput) return;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Voice recording is not supported in this browser. Please type your order.");
      return;
    }
    const AudioCtx: typeof AudioContext | undefined =
      window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      setError("Voice recording is not supported in this browser. Please type your order.");
      return;
    }

    // The draft must match the pad before voice touches it. Apply any pending edit and wait.
    if (textRef.current.trim() !== lastComposedRef.current) {
      queueComposeRef.current(textRef.current, true);
    }
    const syncDeadline = performance.now() + 3000;
    while (
      (composeBusyRef.current || pendingComposeRef.current !== null || busyRef.current) &&
      performance.now() < syncDeadline
    ) {
      await new Promise((resolve) => window.setTimeout(resolve, 25));
    }
    if (voiceOnRef.current) return;
    if (composeBusyRef.current || pendingComposeRef.current !== null || busyRef.current) {
      setError("Finish the current update before you start voice.");
      return;
    }
    if (textRef.current.trim() !== lastComposedRef.current) {
      setError("Apply or fix the order pad text before you start voice.");
      return;
    }

    setError(null);
    let acquired: MediaStream | null = null;
    try {
      acquired = await navigator.mediaDevices.getUserMedia({ audio: true });
      let context: AudioContext;
      try {
        context = new AudioCtx({ sampleRate: TARGET_SAMPLE_RATE, latencyHint: "interactive" });
      } catch {
        context = new AudioCtx();
      }
      if (context.state === "suspended") await context.resume().catch(() => undefined);
      const source = context.createMediaStreamSource(acquired);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      source.connect(analyser);
      const tap = await createPcmTap(context, source, (frame) => {
        pcmFrameRef.current(frame, context.sampleRate);
      }).catch(() => null);
      streamRef.current = acquired;
      audioContextRef.current = context;
      analyserRef.current = analyser;
      pcmTapRef.current = tap;
      pcmReadyRef.current = tap !== null;
      pcmRingRef.current = [];
      sampleBufferRef.current = new Float32Array(analyser.fftSize);
      vadRef.current = { ...EMPTY_VAD };
      voiceOnRef.current = true;
      setVoiceOn(true);
      setPhase("listening");
      rafRef.current = window.requestAnimationFrame(() => vadTickRef.current());
    } catch {
      stopStream(acquired ?? streamRef.current);
      streamRef.current = null;
      pcmTapRef.current?.stop();
      pcmTapRef.current = null;
      pcmReadyRef.current = false;
      pcmRingRef.current = [];
      void audioContextRef.current?.close().catch(() => undefined);
      audioContextRef.current = null;
      analyserRef.current = null;
      voiceOnRef.current = false;
      setVoiceOn(false);
      setError("Microphone access was blocked. Allow the microphone in your browser or type your order.");
    }
  }, [providers.speechInput, sessionId]);

  const stopVoice = useCallback(() => {
    voiceOnRef.current = false;
    levelRef.current = 0;
    setVoiceOn(false);
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    cancelActiveCapture();
    pcmTapRef.current?.stop();
    pcmTapRef.current = null;
    pcmReadyRef.current = false;
    pcmRingRef.current = [];
    stopStream(streamRef.current);
    streamRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    analyserRef.current = null;
    if (context) void context.close().catch(() => undefined);
    setPhase((current) => (current === "starting" || current === "confirming" || current === "error" ? current : "ready"));
  }, [cancelActiveCapture]);

  useEffect(() => {
    stopVoiceRef.current = stopVoice;
  }, [stopVoice]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ menuId: menu.id }),
        });
        const data: unknown = await response.json().catch(() => null);
        if (cancelled) return;
        if (!response.ok) {
          setError(readApiError(data));
          setPhase("error");
          return;
        }
        const session = data as SessionJson;
        setSessionId(session.sessionId);
        setCart(session.cart);
        setPhase("ready");
      } catch {
        if (!cancelled) {
          setError("Could not reach the kiosk server. Check your connection and reload the page.");
          setPhase("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [menu.id]);

  useEffect(() => {
    textRef.current = text;
  }, [text]);

  useEffect(() => {
    menuRef.current = menu;
  }, [menu]);

  useEffect(() => {
    vadTickRef.current = vadTick;
  }, [vadTick]);

  useEffect(() => {
    const node = inlineSlipRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setSlipInView(entry.isIntersecting);
      },
      { threshold: 0.12 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      voiceOnRef.current = false;
      if (liveTimerRef.current !== null) window.clearTimeout(liveTimerRef.current);
      if (clarifyTimerRef.current !== null) window.clearTimeout(clarifyTimerRef.current);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      const live = liveRef.current;
      liveRef.current = null;
      if (live) {
        live.ended = true;
        if (live.stopTimer !== null) window.clearTimeout(live.stopTimer);
        if (live.previewTimer !== null) window.clearTimeout(live.previewTimer);
        live.previewAbort?.abort();
        const socket = live.socket;
        live.socket = null;
        if (socket) {
          socket.onopen = null;
          socket.onmessage = null;
          socket.onerror = null;
          socket.onclose = null;
          try {
            if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
              socket.close(1000, "unmount");
            }
          } catch {
            // The socket already closed.
          }
        }
      }
      pcmTapRef.current?.stop();
      pcmTapRef.current = null;
      pcmReadyRef.current = false;
      pcmRingRef.current = [];
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state !== "inactive") {
          try {
            recorder.stop();
          } catch {
            // The recorder already stopped. Nothing to clean up.
          }
        }
      }
      chunksRef.current = [];
      stopStream(streamRef.current);
      streamRef.current = null;
      const context = audioContextRef.current;
      audioContextRef.current = null;
      if (context) void context.close().catch(() => undefined);
    };
  }, []);

  const locked = phase === "starting" || phase === "transcribing" || phase === "confirming" || phase === "error";

  /**
   * Live compose scheduler. A completed word (space or punctuation) applies at once.
   * Keystrokes inside a word coalesce for a beat, so one word sends one request.
   */
  const scheduleLiveCompose = useCallback(
    (value: string, immediate: boolean) => {
      clearLiveTimer();
      if (!sessionId) return;
      const trimmed = value.trim();
      if (trimmed === lastComposedRef.current && pendingComposeRef.current === null) return;
      const timer = window.setTimeout(
        () => {
          liveTimerRef.current = null;
          if (textRef.current.trim() !== trimmed) return;
          queueComposeRef.current(value, false);
        },
        immediate ? 0 : LIVE_COMPOSE_KEY_MS,
      );
      liveTimerRef.current = timer;
    },
    [clearLiveTimer, sessionId],
  );

  const liveActive = liveText !== null;
  const displayText = liveActive ? appendLiveTranscript(text, liveText) : text;

  // Grow the order pad with its text, up to a comfortable height, then scroll inside it.
  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    const next = Math.min(Math.max(node.scrollHeight, 148), 300);
    node.style.height = `${next}px`;
    if (liveActive) node.scrollTop = node.scrollHeight;
  }, [displayText, liveActive]);

  function handleTextChange(value: string): void {
    const previous = textRef.current;
    textRef.current = value;
    setText(value);
    setPrompt(null);
    setNotice(null);
    clearClarifyTimer();
    if (locked) return;
    const grew = value.length > previous.length;
    const completedWord = grew && /[\s,.;:!?]$/.test(value);
    const removedBlock = value.length < previous.length && previous.length - value.length > 1;
    const emptied = value.trim() === "";
    scheduleLiveCompose(value, completedWord || removedBlock || emptied);
  }

  function flushPadNow(): void {
    if (locked) return;
    clearLiveTimer();
    clearClarifyTimer();
    queueComposeRef.current(textRef.current, true);
  }

  function handlePadKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    flushPadNow();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    flushPadNow();
  }

  /** Append a phrase to the end of the same order pad and apply it at once. */
  function appendPhrase(phrase: string): void {
    if (locked) return;
    cancelActiveCapture();
    const clean = phrase.trim();
    if (clean === "") return;
    const base = textRef.current.trim();
    const next = base.length === 0 ? clean : `${base}, ${clean}`;
    if (next.length > MAX_ORDER_TEXT_LENGTH) return;
    clearLiveTimer();
    clearClarifyTimer();
    textRef.current = next;
    setText(next);
    setPrompt(null);
    setNotice(null);
    queueComposeRef.current(next, true);
  }

  /**
   * Apply a suggestion chip without letting it edit the pad or slip when it changes nothing.
   * The request runs first, so the pad only changes after the server confirms a real change.
   */
  function applySuggestion(sample: string): void {
    if (locked || !sessionId || busyRef.current) return;
    cancelActiveCapture();
    const clean = sample.trim();
    if (clean === "") return;
    const previous = textRef.current.trim();
    const next = previous.length === 0 ? clean : `${previous}, ${clean}`;
    if (next.length > MAX_ORDER_TEXT_LENGTH) return;
    const before = cart;
    clearLiveTimer();
    clearClarifyTimer();
    void (async () => {
      busyRef.current = true;
      setApplying(true);
      setError(null);
      try {
        const response = await fetch("/api/compose", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, text: next }),
        });
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          setError(readApiError(data));
          return;
        }
        const turn = data as TurnJson;
        const message = suggestionResultMessage(before, turn.cart);
        if (turn.status === "unchanged") {
          // The pad and slip stay as they are. Drop the stale chip and say why.
          setDismissedSuggestions((current) => (current.includes(clean) ? current : [...current, clean]));
          setPrompt(null);
          setComposeUnresolved(false);
          setNotice(message);
          setAnnouncement(message);
          return;
        }
        textRef.current = next;
        setText(next);
        setComposed(next.trim());
        if (turn.status === "applied") appliedPadRef.current = next;
        applyTurn(turn, "compose", { explicit: true });
        setComposeUnresolved(turn.status === "clarified");
        if (turn.status === "applied") {
          // Replace the generic server reply with the exact change for this chip.
          setNotice(message);
          setAnnouncement(message);
        }
      } catch {
        setError("Network error. Check your connection and try again.");
      } finally {
        busyRef.current = false;
        setApplying(false);
        settlePhase();
      }
    })();
  }

  /** Remove one unclear instruction from typed pad text, such as a trailing "Remove the flat white". */
  function withoutClarifiedInstruction(current: string, source: string): string | null {
    const needle = source.trim();
    if (needle === "") return null;
    const index = current.toLowerCase().lastIndexOf(needle.toLowerCase());
    if (index < 0) return null;
    const before = current.slice(0, index).replace(/[\s,.;:!?]+$/u, "").trimEnd();
    const after = current.slice(index + needle.length).replace(/^[\s,.;:!?]+/u, "").trimStart();
    if (before === "") return after;
    if (after === "") return before;
    return `${before}, ${after}`;
  }

  function isLineChoicePrompt(value: Prompt | null): boolean {
    return value !== null && value.reason === "AMBIGUOUS_LINE" && (value.candidates?.length ?? 0) > 0;
  }

  function isRemovalPrompt(value: Prompt | null): boolean {
    return (
      isLineChoicePrompt(value) &&
      (value?.candidates ?? []).every((candidate) => /^remove\b/i.test(candidate.phrase))
    );
  }

  /**
   * Answer "Keep both" or dismiss a line question: keep the current slip and remove the
   * unclear instruction from the pad so the pad, the slip, and the server agree again.
   */
  function keepOrderAsIs(): void {
    const current = prompt;
    if (!current) return;
    const message = isRemovalPrompt(current) ? "Kept both. Nothing removed." : "Kept the order as it is.";
    clearLiveTimer();
    clearClarifyTimer();
    setPrompt(null);
    if (current.fromVoice) {
      setNotice(message);
      setAnnouncement(message);
      return;
    }
    const textBefore = textRef.current;
    const stripped = withoutClarifiedInstruction(textBefore, current.sourceText ?? "")?.trim() ?? "";
    // If the unclear instruction was the whole pad, restore the last clean pad text instead of clearing the order.
    const next = stripped !== "" ? stripped : appliedPadRef.current.trim();
    if (next !== textBefore.trim()) {
      textRef.current = next;
      setText(next);
      setNotice(message);
      setAnnouncement(message);
      if (next === "") {
        setComposed("");
      } else {
        queueComposeRef.current(next, true);
      }
      textareaRef.current?.focus();
      return;
    }
    setNotice(message);
    setAnnouncement(message);
  }

  /**
   * Resolve a clarification with a tappable candidate. A spoken question is answered as the next
   * utterance so the server can resolve its pending choice. For typed orders, the unclear words in
   * the pad are replaced in place. Otherwise the candidate phrase is appended as a new instruction.
   */
  async function handleCandidate(candidate: { label: string; phrase: string }): Promise<void> {
    if (locked || !sessionId) return;
    cancelActiveCapture();
    const phrase = candidate.phrase.trim();
    if (phrase === "") return;
    if (prompt?.fromVoice && !prompt.partial) {
      clearLiveTimer();
      clearClarifyTimer();
      setPrompt(null);
      setNotice(null);
      setAnnouncement(`Selected ${candidate.label}`);
      busyRef.current = true;
      setApplying(true);
      try {
        const response = await fetch("/api/turn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, text: phrase }),
        });
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          setError(readApiError(data));
          return;
        }
        const turn = data as TurnJson;
        applyTurn(turn, "voice");
        handleVoiceTurn(turn);
      } catch {
        setError("Network error. Check your connection and try again.");
      } finally {
        busyRef.current = false;
        setApplying(false);
        settlePhase();
        queueComposeRef.current(textRef.current, false);
      }
      textareaRef.current?.focus();
      return;
    }
    const current = textRef.current;
    const source = prompt?.sourceText?.trim() ?? "";
    const index = source === "" ? -1 : current.toLowerCase().indexOf(source.toLowerCase());
    const next =
      index >= 0
        ? `${current.slice(0, index)}${phrase}${current.slice(index + source.length)}`
        : current.trim() === ""
          ? phrase
          : `${current.trim()}, ${phrase}`;
    if (next.length > MAX_ORDER_TEXT_LENGTH) return;
    clearLiveTimer();
    clearClarifyTimer();
    textRef.current = next;
    setText(next);
    setPrompt(null);
    setNotice(null);
    setAnnouncement(`Selected ${candidate.label}`);
    queueComposeRef.current(next, true);
    textareaRef.current?.focus();
  }

  /** Put a heard voice phrase into the pad so the guest can edit it by hand. */
  function putHeardInPad(heard: string): void {
    const phrase = heard.trim().replace(/[.!?]+$/g, "").trim();
    if (phrase === "") return;
    appendPhrase(phrase);
    textareaRef.current?.focus();
  }

  function handleStartNext(): void {
    setPlacedOrder(null);
    setPrompt(null);
    setNotice(null);
    setDismissedSuggestions([]);
    setAnnouncement("New order ready. Say or type your order.");
    setSlipOpen(false);
    window.setTimeout(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.focus({ preventScroll: true });
      // On phones, keep the "Your order" label and "Type or speak" in view above the pad.
      if (window.matchMedia("(max-width: 1023px)").matches) {
        orderPadRef.current?.scrollIntoView({ block: "start" });
      }
    }, 80);
  }

  const updating = applying || phase === "transcribing" || phase === "confirming";
  const listeningActive = phase === "listening" || phase === "hearing";
  const dirty = displayText.trim() !== lastComposed;
  const shownCart = liveActive && previewCart !== null ? previewCart : cart;
  const livePreviewShown = liveActive && previewCart !== null;
  const canConfirm =
    !locked && !applying && !composeUnresolved && !prompt && !liveActive && cart.lines.length > 0 && !dirty;
  const canClear = !locked && !applying && !liveActive && cart.lines.length > 0;


  const itemCounts: Record<string, number> = {};
  for (const line of cart.lines) {
    itemCounts[line.itemId] = (itemCounts[line.itemId] ?? 0) + line.quantity;
  }

  let statusText: string;
  if (phase === "starting") statusText = "Opening the counter…";
  else if (phase === "error") statusText = "The counter is offline.";
  else if (phase === "confirming" || (applying && !liveActive)) statusText = "Updating the slip…";
  else if (phase === "transcribing") statusText = liveActive ? "Finishing your words…" : "Updating the slip…";
  else if (phase === "hearing") statusText = "Hearing you. The slip updates live.";
  else if (phase === "listening") statusText = "Listening. Speak, then pause.";
  else if (prompt) statusText = prompt.message;
  else if (notice) statusText = notice;
  else if (dirty) statusText = "Applies as you type. Press Enter to apply now.";
  else if (cart.lines.length > 0) statusText = "Slip in sync. Edit the pad to change it.";
  else statusText = providers.speechInput ? "Say your order, or type it above." : "Type your order. It applies as you go.";

  const suggestions = coffeeSuggestions(cart).filter((sample) => !dismissedSuggestions.includes(sample));
  const micTooltip = !providers.speechInput
    ? "Voice input needs SARVAM_API_KEY"
    : voiceOn
      ? "Pause listening"
      : "Order by voice";

  const slipProps = {
    cart: shownCart,
    previewing: livePreviewShown,
    placedOrder,
    menuName: menu.name,
    canConfirm,
    canClear,
    confirming: phase === "confirming",
    onConfirm: () => void confirmOrder(),
    onClear: () => void cancelOrder(),
    onStartNext: handleStartNext,
  };

  const mobileTotal = placedOrder
    ? { total: formatMoney(placedOrder.totalMinor, placedOrder.currency), label: "Order placed" }
    : {
        total: formatMoney(shownCart.subtotalMinor, shownCart.currency),
        label: `${shownCart.itemCount} ${shownCart.itemCount === 1 ? "drink" : "drinks"}`,
      };
  // The fixed total bar would cover the question choices on phones, so it waits until the question is resolved.
  const showMobileBar = (placedOrder !== null || shownCart.lines.length > 0) && !slipInView && !slipOpen && !prompt;

  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={250}>
        <div className={cn("counter-light", className)}>
          <div className="grid gap-x-10 gap-y-12 pb-16 lg:pb-0 xl:grid-cols-12">
            <section id="menu" aria-label="Coffee menu" className="min-w-0 scroll-mt-6 xl:col-span-4">
              <CoffeeMenu menu={menu} itemCounts={itemCounts} onAdd={appendPhrase} />
            </section>

            <div className="min-w-0 xl:col-span-8">
              <div className="grid gap-x-8 gap-y-10 lg:grid-cols-[minmax(0,1.14fr)_minmax(300px,0.86fr)] lg:items-start">
                <section aria-label="Order pad and suggestions" className="min-w-0">
                  <form ref={orderPadRef} onSubmit={handleSubmit} className="relative scroll-mt-4" aria-label="Order pad">
                    <div className="flex items-baseline justify-between gap-4">
                      <label htmlFor="order-text" className="text-[12.5px] font-semibold text-espresso">
                        Your order
                      </label>
                      <span className="text-[12px] text-espresso-muted">Type or speak</span>
                    </div>

                    <div
                      className={cn(
                        "relative mt-3 rounded-[8px] border bg-limestone-deep/55 transition-colors duration-200",
                        liveActive ? "border-brass-ink" : "border-ink-line-strong focus-within:border-espresso",
                      )}
                    >
                      <textarea
                        ref={textareaRef}
                        id="order-text"
                        value={displayText}
                        onChange={(event) => handleTextChange(event.target.value)}
                        onKeyDown={handlePadKeyDown}
                        placeholder={COFFEE_PLACEHOLDER}
                        rows={1}
                        readOnly={liveActive}
                        disabled={phase === "starting" || phase === "error" || phase === "confirming"}
                        spellCheck={true}
                        autoCapitalize="sentences"
                        maxLength={MAX_ORDER_TEXT_LENGTH}
                        aria-describedby="order-pad-status"
                        className="block min-h-[148px] w-full resize-none rounded-[7px] bg-transparent px-4 pt-4 pr-16 pb-16 font-display text-[clamp(1.3rem,1.8vw,1.62rem)] leading-[1.38] font-normal tracking-[-0.012em] text-espresso placeholder:text-espresso-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-ink disabled:opacity-55 sm:px-5"
                      />
                      <div className="absolute right-4 bottom-4">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="inline-flex" title={micTooltip}>
                              <button
                                type="button"
                                aria-label={voiceOn ? "Pause listening" : "Start voice ordering"}
                                aria-pressed={voiceOn}
                                disabled={!providers.speechInput || locked}
                                onClick={() => {
                                  if (voiceOn) stopVoice();
                                  else void startVoice();
                                }}
                                className={cn(
                                  "flex size-12 items-center justify-center rounded-full transition-[background-color,color,transform,opacity] duration-200 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-ink active:scale-95 disabled:cursor-not-allowed disabled:opacity-40",
                                  voiceOn && listeningActive
                                    ? "bg-brass text-walnut hover:bg-brass-bright"
                                    : providers.speechInput
                                      ? "bg-espresso text-ivory hover:bg-espresso-hover"
                                      : "border border-ink-line-strong bg-transparent text-espresso-muted",
                                )}
                              >
                                {voiceOn ? (
                                  <Square aria-hidden="true" className="size-3.5 fill-current" />
                                ) : (
                                  <Mic aria-hidden="true" className="size-4.5" />
                                )}
                              </button>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top">{micTooltip}</TooltipContent>
                        </Tooltip>
                      </div>
                    </div>
                  </form>

                  <div
                    id="order-pad-status"
                    className="mt-3.5 flex min-h-6 flex-wrap items-center gap-x-2.5 gap-y-1.5"
                  >
                    {listeningActive && providers.speechInput ? (
                      <VoiceMeter active={listeningActive} levelRef={levelRef} className="text-brass-ink" />
                    ) : null}
                    {updating ? (
                      <span
                        aria-hidden="true"
                        className="spin-slow size-3.5 rounded-full border-2 border-brass-ink/25 border-t-brass-ink"
                      />
                    ) : null}
                    <p
                      role="status"
                      aria-live="polite"
                      className={cn(
                        "text-[13px] leading-snug",
                        phase === "error"
                          ? "text-danger"
                          : listeningActive || updating
                            ? "text-brass-ink"
                            : "text-espresso-muted",
                      )}
                    >
                      {statusText}
                    </p>
                    {phase === "error" ? (
                      <Button type="button" variant="outlineInk" size="xs" onClick={() => window.location.reload()}>
                        Reload
                      </Button>
                    ) : null}
                  </div>

                  {error && phase !== "error" ? (
                    <div
                      role="alert"
                      className="mt-4 border-l-2 border-danger bg-danger-bg py-2.5 pr-3 pl-3.5 text-[13px] leading-relaxed text-danger"
                    >
                      {error}
                    </div>
                  ) : null}

                  {prompt ? (
                    <div
                      role="group"
                      aria-label="Order question"
                      className="relative mt-5 border-y border-ink-line py-4 pr-9"
                    >
                      {prompt.heard ? (
                        <p className="text-[11.5px] leading-relaxed text-espresso-muted">
                          Heard: “{prompt.heard}”
                        </p>
                      ) : null}
                      {prompt.partial && !prompt.fromCompose ? (
                        <p className="mt-0.5 text-[11.5px] font-medium text-brass-ink">
                          Clear items applied. One question left.
                        </p>
                      ) : null}
                      <p className="mt-1 font-display text-[20px] leading-snug font-medium tracking-[-0.015em] text-espresso">
                        {prompt.message}
                      </p>
                      {prompt.candidates && prompt.candidates.length > 0 ? (
                        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Suggested matches">
                          {prompt.candidates.map((candidate) => (
                            <button
                              key={candidate.id}
                              type="button"
                              disabled={locked}
                              onClick={() => void handleCandidate(candidate)}
                              className="rounded-[6px] border border-ink-line-strong px-3.5 py-2 text-left text-[13px] leading-tight font-medium text-espresso transition-colors duration-150 hover:border-espresso hover:bg-espresso hover:text-ivory focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-ink disabled:pointer-events-none disabled:opacity-40"
                            >
                              {candidate.label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      {isRemovalPrompt(prompt) ? (
                        <div className="mt-3">
                          <button
                            type="button"
                            disabled={locked}
                            onClick={keepOrderAsIs}
                            className="rounded-sm text-[13px] font-medium text-espresso underline decoration-ink-line-strong decoration-1 underline-offset-4 transition-colors hover:text-brass-ink hover:decoration-brass-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass-ink disabled:pointer-events-none disabled:opacity-40"
                          >
                            Keep both
                          </button>
                        </div>
                      ) : null}
                      {prompt.heard ? (
                        <div className="mt-3">
                          <Button
                            type="button"
                            variant="outlineInk"
                            size="sm"
                            onClick={() => putHeardInPad(prompt.heard ?? "")}
                          >
                            <Pencil aria-hidden="true" className="size-3.5" />
                            Put in the order pad
                          </Button>
                        </div>
                      ) : null}
                      <button
                        type="button"
                        aria-label="Dismiss message"
                        onClick={() => (isLineChoicePrompt(prompt) ? keepOrderAsIs() : setPrompt(null))}
                        className="absolute top-3.5 right-0 flex size-8 items-center justify-center rounded-full text-espresso-muted transition-colors hover:bg-espresso/[0.06] hover:text-espresso focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-ink"
                      >
                        <X aria-hidden="true" className="size-4" />
                      </button>
                    </div>
                  ) : null}

                  {!prompt ? (
                    <div className="mt-8">
                      <p className="text-[12px] text-espresso-muted">
                        {cart.lines.length > 0 ? "Try next" : "Try saying"}
                      </p>
                      <div className="mt-2 flex flex-col items-start gap-2">
                        {suggestions.slice(0, 3).map((sample) => (
                          <button
                            key={sample}
                            type="button"
                            disabled={locked}
                            onClick={() => applySuggestion(sample)}
                            className="text-left text-[14px] leading-relaxed text-espresso underline decoration-ink-line-strong decoration-1 underline-offset-[5px] transition-colors duration-150 hover:text-brass-ink hover:decoration-brass-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass-ink disabled:pointer-events-none disabled:opacity-40"
                          >
                            {sample}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {showMobileBar ? (
                    <div className="fixed inset-x-4 bottom-3 z-30 mx-auto max-w-[640px] lg:hidden">
                      <button
                        type="button"
                        onClick={() => setSlipOpen(true)}
                        className="flex w-full items-center justify-between gap-3 rounded-[8px] border border-ivory-line bg-espresso px-4 py-3.5 text-ivory shadow-[var(--shadow-bar)] transition-transform duration-200 ease-[var(--ease-out)] active:scale-[0.995] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
                      >
                        <span className="text-[13px] font-medium">
                          {mobileTotal.label}
                          <span className="ml-2 font-normal text-ivory-muted">View slip</span>
                        </span>
                        <Price value={mobileTotal.total} className="text-[14px] font-bold" />
                      </button>
                    </div>
                  ) : null}
                </section>

                <aside className="hidden min-w-0 lg:sticky lg:top-8 lg:block">
                  <OrderSlip {...slipProps} />
                </aside>
              </div>

              <div ref={inlineSlipRef} className="mt-8 lg:hidden">
                <OrderSlip {...slipProps} />
              </div>
            </div>
          </div>

          <Sheet open={slipOpen} onOpenChange={setSlipOpen}>
            <SheetContent title="Your order slip" className="bg-paper px-4 pt-14 pb-4 sm:max-w-[430px] sm:px-6">
              <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-4">
                <OrderSlip {...slipProps} />
              </div>
            </SheetContent>
          </Sheet>

          <p className="sr-only" role="status" aria-live="polite">
            {announcement}
          </p>
        </div>
      </TooltipProvider>
    </MotionConfig>
  );
}
