"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  MAX_ORDER_TEXT_LENGTH,
  formatMoney,
  type CartView,
  type Menu,
  type MenuItem,
  type MenuOption,
  type OptionGroup,
} from "@voice-kiosk/core";
import { readApiError, type SessionJson, type TurnAudioJson, type TurnJson } from "@/lib/turn-json";
import type { ProviderStatus } from "@/server/runtime";

type Phase = "starting" | "ready" | "listening" | "hearing" | "transcribing" | "thinking" | "error";

type Message = {
  id: number;
  from: "guest" | "kiosk";
  text: string;
  meta?: string;
};

type PlacedOrder = { externalId: string; totalMinor: number; currency: string };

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

/** Wait this long after the last keystroke before the order pad applies on its own. */
const AUTO_COMPOSE_DELAY_MS = 1100;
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

const SAMPLE_PHRASES: Record<string, string[]> = {
  "sadak-chaap": [
    "full afghani chaap",
    "Make it two",
    "Add a chaap tikka roll with roomali",
    "I'll take a sweet lassi",
    "Remove the sweet lassi",
  ],
  "mocha-house": [
    "I'd like a large oat milk latte",
    "Add an extra shot",
    "Make it two",
    "I'll take a brownie",
    "Remove the brownie",
    "Another latte",
  ],
};

const SAMPLE_PLACEHOLDERS: Record<string, string> = {
  "sadak-chaap": "Write your order, like: 2 full afghani chaap with sweet lassi",
  "mocha-house": "Write your order, like: 2 large oat milk lattes and a brownie",
};

const STATUS_LABEL: Record<TurnJson["status"], string> = {
  applied: "Order updated",
  clarified: "Needs clarification",
  confirmed: "Order placed",
  cancelled: "Order cleared",
  other: "General reply",
};

const CARD =
  "rounded-3xl border border-stone-200/90 bg-white/90 shadow-xl shadow-stone-900/5 dark:border-stone-800 dark:bg-stone-900/80 dark:shadow-none";
const CONFIRM_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-full bg-amber-900 px-6 py-3.5 text-base font-semibold text-amber-50 hover:bg-amber-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-40 motion-safe:transition-colors dark:bg-amber-300 dark:text-stone-950 dark:hover:bg-amber-200 dark:focus-visible:outline-amber-300";
const SECONDARY_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-full border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-stone-800 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-40 motion-safe:transition-colors dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800 dark:focus-visible:outline-amber-300";
const CHIP_BUTTON =
  "rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:border-amber-700 hover:text-amber-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-40 motion-safe:transition-colors dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:border-amber-300 dark:hover:text-amber-200 dark:focus-visible:outline-amber-300";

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

function MicIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  );
}

function phaseText(phase: Phase): string {
  switch (phase) {
    case "starting":
      return "Starting";
    case "ready":
      return "Ready";
    case "listening":
      return "Listening…";
    case "hearing":
      return "Hearing you…";
    case "transcribing":
    case "thinking":
      return "Updating order…";
    case "error":
      return "Offline";
  }
}

function voiceHint(voiceOn: boolean, phase: Phase): string {
  if (!voiceOn) return "Hands-free. Tap start, speak, then pause. The kiosk writes it into your order pad.";
  if (phase === "hearing") return "Hearing you. Pause when you finish and the kiosk writes it into your order pad.";
  if (phase === "listening") return "Listening. Speak, then pause. The kiosk writes it into your order pad.";
  return "Voice is on. Listening resumes after this update.";
}

function formatOptionChoice(option: MenuOption, currency: string): string {
  if (option.priceDeltaMinor === 0) return option.name;
  const sign = option.priceDeltaMinor > 0 ? "+" : "−";
  return `${option.name} ${sign}${formatMoney(Math.abs(option.priceDeltaMinor), currency)}`;
}

function MenuCategory({
  name,
  count,
  defaultOpen,
  children,
}: {
  name: string;
  count: number;
  defaultOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group rounded-2xl border border-stone-200 bg-stone-50/60 dark:border-stone-800 dark:bg-stone-950/40"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-3 py-2.5 text-sm font-semibold text-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 dark:text-stone-100 dark:focus-visible:outline-amber-300 [&::-webkit-details-marker]:hidden">
        <span>{name}</span>
        <span className="flex items-center gap-1.5 text-xs font-medium text-stone-500 tabular-nums dark:text-stone-400">
          {count} {count === 1 ? "item" : "items"}
          <span
            aria-hidden="true"
            className="inline-block motion-safe:transition-transform group-open:rotate-180"
          >
            ▾
          </span>
        </span>
      </summary>
      <div className="border-t border-stone-200 px-3 py-1.5 dark:border-stone-800">{children}</div>
    </details>
  );
}

export function Kiosk({ menu, providers }: { menu: Menu; providers: ProviderStatus }) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("starting");
  const [voiceOn, setVoiceOn] = useState(false);
  const [cart, setCart] = useState<CartView>({ lines: [], itemCount: 0, subtotalMinor: 0, currency: menu.currency });
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 0,
      from: "kiosk",
      text: `Hi! Welcome to ${menu.name}. Tell me what you would like to order. I will write it in your order pad and keep the order updated as you go.`,
    },
  ]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lastTurn, setLastTurn] = useState<TurnJson | null>(null);
  const [placedOrder, setPlacedOrder] = useState<PlacedOrder | null>(null);

  const busyRef = useRef(false);
  /** Trimmed order pad text of the last compose request. "" means the pad is empty and in sync. */
  const lastComposedRef = useRef<string | null>("");
  const textRef = useRef("");
  const voiceOnRef = useRef(false);
  const audioPlayingRef = useRef(false);
  const nextIdRef = useRef(1);
  const logRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sampleBufferRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const vadRef = useRef<VadState>({ ...EMPTY_VAD });
  const vadTickRef = useRef<() => void>(() => undefined);

  const settlePhase = useCallback(() => {
    setPhase(voiceOnRef.current ? "listening" : "ready");
  }, []);

  const resetVad = useCallback(() => {
    vadRef.current = { ...EMPTY_VAD, noiseFloor: vadRef.current.noiseFloor };
  }, []);

  /** Stop and throw away the current clip, for example when the guest confirms mid-sentence. */
  const cancelActiveCapture = useCallback(() => {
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
    resetVad();
  }, [resetVad]);

  const resetComposer = useCallback(() => {
    lastComposedRef.current = "";
    textRef.current = "";
    setText("");
  }, []);

  /** Play reply audio from a turn and update the shared state. Returns the turn on success. */
  const consumeTurn = useCallback((response: Response, data: unknown, guestFallback: string): TurnJson | null => {
    if (!response.ok) {
      setError(readApiError(data));
      return null;
    }
    const turn = data as TurnJson;
    setError(null);
    setCart(turn.cart);
    setLastTurn(turn);
    setPlacedOrder(turn.status === "confirmed" && turn.order ? turn.order : null);
    setMessages((current) => {
      const guest: Message = { id: nextIdRef.current++, from: "guest", text: turn.transcript.trim() || guestFallback };
      const kiosk: Message = { id: nextIdRef.current++, from: "kiosk", text: turn.replyText, meta: STATUS_LABEL[turn.status] };
      return [...current, guest, kiosk].slice(-14);
    });
    if (turn.replyAudio) {
      audioPlayingRef.current = true;
      playAudio(turn.replyAudio, () => {
        audioPlayingRef.current = false;
      });
    }
    return turn;
  }, []);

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
      if (turn.status !== "applied") return;
      const phrase = turn.transcript.trim().replace(/[.!?]+$/g, "").trim();
      if (phrase.length === 0) return;
      const base = textRef.current.trim();
      const next = base.length === 0 ? phrase : `${base}, ${phrase}`;
      if (next.length > MAX_ORDER_TEXT_LENGTH) return;
      // The voice turn already updated the draft, so mark the new pad text as composed.
      lastComposedRef.current = next.trim();
      textRef.current = next;
      setText(next);
    },
    [resetComposer],
  );

  /** One applied compose turn changes the whole draft, so the chat shows only the kiosk reply. */
  const consumeComposeTurn = useCallback((response: Response, data: unknown) => {
    if (!response.ok) {
      setError(readApiError(data));
      return;
    }
    const turn = data as TurnJson;
    setError(null);
    setCart(turn.cart);
    setLastTurn(turn);
    if (turn.status === "applied" || turn.status === "cancelled") setPlacedOrder(null);
    setMessages((current) =>
      [...current, { id: nextIdRef.current++, from: "kiosk" as const, text: turn.replyText, meta: STATUS_LABEL[turn.status] }].slice(-14),
    );
    if (turn.replyAudio) {
      audioPlayingRef.current = true;
      playAudio(turn.replyAudio, () => {
        audioPlayingRef.current = false;
      });
    }
  }, []);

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
        const turn = consumeTurn(response, data, "Voice message");
        if (turn) handleVoiceTurn(turn);
      } catch {
        setError("Network error. Check your connection and try again.");
      } finally {
        busyRef.current = false;
        settlePhase();
      }
    },
    [consumeTurn, handleVoiceTurn, sessionId, settlePhase],
  );

  /**
   * Send the whole order pad text to /api/compose. The server replaces the draft with the order
   * that the text describes, and the field keeps its text so the guest can keep editing.
   */
  const composeOrder = useCallback(
    async (raw: string) => {
      if (!sessionId || busyRef.current) return;
      const trimmed = raw.trim();
      if (trimmed === lastComposedRef.current) return;
      lastComposedRef.current = trimmed;
      busyRef.current = true;
      cancelActiveCapture();
      setError(null);
      setPhase("thinking");
      try {
        const response = await fetch("/api/compose", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, text: trimmed }),
        });
        const data: unknown = await response.json().catch(() => null);
        consumeComposeTurn(response, data);
      } catch {
        setError("Network error. Check your connection and try again.");
      } finally {
        busyRef.current = false;
        settlePhase();
      }
    },
    [cancelActiveCapture, consumeComposeTurn, sessionId, settlePhase],
  );

  const confirmOrder = useCallback(async () => {
    if (!sessionId || busyRef.current) return;
    busyRef.current = true;
    cancelActiveCapture();
    setError(null);
    setPhase("thinking");
    try {
      const response = await fetch("/api/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data: unknown = await response.json().catch(() => null);
      const turn = consumeTurn(response, data, "Confirm order");
      if (turn?.status === "confirmed") resetComposer();
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      busyRef.current = false;
      settlePhase();
    }
  }, [cancelActiveCapture, consumeTurn, resetComposer, sessionId, settlePhase]);

  const cancelOrder = useCallback(async () => {
    if (!sessionId || busyRef.current) return;
    busyRef.current = true;
    cancelActiveCapture();
    setError(null);
    setPhase("thinking");
    try {
      const response = await fetch("/api/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data: unknown = await response.json().catch(() => null);
      const turn = consumeTurn(response, data, "Start over");
      if (turn) resetComposer();
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      busyRef.current = false;
      settlePhase();
    }
  }, [cancelActiveCapture, consumeTurn, resetComposer, sessionId, settlePhase]);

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

  const finishUtterance = useCallback(async () => {
    busyRef.current = true;
    const blob = await stopRecorderAndGetBlob();
    resetVad();
    if (!blob || blob.size === 0) {
      busyRef.current = false;
      settlePhase();
      return;
    }
    const type = blob.type || "audio/webm";
    const extension = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
    await sendAudio(blob, `order.${extension}`);
  }, [resetVad, sendAudio, settlePhase, stopRecorderAndGetBlob]);

  /**
   * Hands-free voice activity loop. It watches the microphone level, starts a clip at the first loud
   * frame, and sends the clip after VOICE_SILENCE_MS of quiet.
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
      if (recorderRef.current) cancelActiveCapture();
      vad.aboveSince = null;
      vad.loudMs = 0;
      vad.speechDetected = false;
      return;
    }

    analyser.getFloatTimeDomainData(buffer);
    let sum = 0;
    for (let index = 0; index < buffer.length; index += 1) {
      const value = buffer[index] ?? 0;
      sum += value * value;
    }
    const rms = Math.sqrt(sum / buffer.length);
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
    if (voiceOnRef.current || !sessionId) return;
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
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const context = new AudioCtx();
      if (context.state === "suspended") await context.resume().catch(() => undefined);
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      source.connect(analyser);
      streamRef.current = stream;
      audioContextRef.current = context;
      analyserRef.current = analyser;
      sampleBufferRef.current = new Float32Array(analyser.fftSize);
      vadRef.current = { ...EMPTY_VAD };
      voiceOnRef.current = true;
      setVoiceOn(true);
      setPhase("listening");
      rafRef.current = window.requestAnimationFrame(() => vadTickRef.current());
    } catch {
      stopStream(streamRef.current);
      streamRef.current = null;
      void audioContextRef.current?.close().catch(() => undefined);
      audioContextRef.current = null;
      analyserRef.current = null;
      voiceOnRef.current = false;
      setVoiceOn(false);
      setError("Microphone access was blocked. Allow the microphone in your browser or type your order.");
    }
  }, [sessionId]);

  const stopVoice = useCallback(() => {
    voiceOnRef.current = false;
    setVoiceOn(false);
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    cancelActiveCapture();
    stopStream(streamRef.current);
    streamRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    analyserRef.current = null;
    if (context) void context.close().catch(() => undefined);
    setPhase((current) => (current === "listening" || current === "hearing" ? "ready" : current));
  }, [cancelActiveCapture]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/session", { method: "POST" });
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          if (!cancelled) {
            setError(readApiError(data));
            setPhase("error");
          }
          return;
        }
        if (cancelled) return;
        const session = data as SessionJson;
        setSessionId(session.sessionId);
        setCart(session.cart);
        busyRef.current = false;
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
  }, []);

  useEffect(() => {
    const node = logRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages]);

  useEffect(() => {
    textRef.current = text;
  }, [text]);

  useEffect(() => {
    vadTickRef.current = vadTick;
  }, [vadTick]);

  useEffect(() => {
    return () => {
      voiceOnRef.current = false;
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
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

  const locked =
    phase === "starting" || phase === "thinking" || phase === "transcribing" || phase === "error";

  // The order pad applies on its own after a short pause. Enter applies a pending change at once.
  useEffect(() => {
    if (!sessionId || locked) return;
    const trimmed = text.trim();
    if (trimmed === lastComposedRef.current) return;
    const timer = window.setTimeout(() => {
      void composeOrder(trimmed);
    }, AUTO_COMPOSE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text, locked, sessionId, composeOrder]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || text.trim().length === 0) return;
    void composeOrder(text);
  }

  /** Quick-add chips append their phrase to the same order pad and apply it at once. */
  function appendSample(sample: string) {
    if (locked) return;
    const base = textRef.current.trim();
    const next = base.length === 0 ? sample : `${base}, ${sample}`;
    if (next.length > MAX_ORDER_TEXT_LENGTH) return;
    textRef.current = next;
    setText(next);
    void composeOrder(next);
  }

  const updating = phase === "transcribing" || phase === "thinking";
  const canConfirm = !locked && cart.lines.length > 0;
  const canClear = !locked && cart.lines.length > 0;
  const speechFailed = lastTurn?.warnings.includes("text_to_speech_failed") ?? false;
  const listeningActive = phase === "listening" || phase === "hearing";

  const providerBadges: Array<{ label: string; on: boolean }> = [
    { label: `Voice input: ${providers.speechInput ? "on" : "off"}`, on: providers.speechInput },
    { label: `Spoken replies: ${providers.speechOutput ? "on" : "off"}`, on: providers.speechOutput },
    { label: `Intent router: ${providers.decision === "jev" ? "Jev" : "local rules"}`, on: providers.decision === "jev" },
    { label: `Order parser: ${providers.parser === "llm" ? "LLM" : "local parser"}`, on: providers.parser === "llm" },
  ];

  const samples = SAMPLE_PHRASES[menu.id] ?? menu.items.slice(0, 4).map((item) => item.name);
  const placeholder = SAMPLE_PLACEHOLDERS[menu.id] ?? `Type your order, like: ${menu.items[0]?.name ?? "a coffee"}`;
  const groupById = new Map(menu.optionGroups.map((group) => [group.id, group]));
  const categories: Array<{ name: string; items: MenuItem[] }> = [];
  for (const item of menu.items) {
    const existing = categories.find((category) => category.name === item.category);
    if (existing) existing.items.push(item);
    else categories.push({ name: item.category, items: [item] });
  }
  const allCategoriesOpen = menu.items.length <= 30;
  const customisationsFor = (item: MenuItem): Array<{ group: OptionGroup; options: MenuOption[] }> =>
    item.optionGroupIds
      .map((groupId) => groupById.get(groupId))
      .filter((group): group is OptionGroup => group !== undefined)
      .map((group) => ({ group, options: group.options.filter((option) => option.available) }))
      .filter((entry) => entry.options.length > 0);

  return (
    <div className="min-h-dvh">
      <header className="border-b border-stone-300/60 dark:border-stone-800">
        <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-4 px-4 py-6 sm:px-6">
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-amber-800 uppercase dark:text-amber-300">
              voice-kiosk demo
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">{menu.name}</h1>
          </div>
          <ul aria-label="Active providers" className="flex flex-wrap gap-2">
            {providerBadges.map((badge) => (
              <li
                key={badge.label}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  badge.on
                    ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                    : "border-stone-300 bg-stone-100 text-stone-600 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-400"
                }`}
              >
                {badge.label}
              </li>
            ))}
          </ul>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start lg:py-8">
        <div className="flex min-w-0 flex-col gap-5">
          <section aria-labelledby="order-heading" className={`${CARD} p-5 sm:p-6`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="order-heading" className="text-lg font-semibold">
                Your order
              </h2>
              <div className="flex items-center gap-2">
                {updating ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full bg-amber-600 motion-safe:animate-pulse dark:bg-amber-300"
                    />
                    Updating order…
                  </span>
                ) : null}
                <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-600 tabular-nums dark:bg-stone-800 dark:text-stone-300">
                  {cart.itemCount} {cart.itemCount === 1 ? "item" : "items"}
                </span>
              </div>
            </div>

            {placedOrder ? (
              <div
                role="status"
                className="mt-4 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
              >
                <p className="font-semibold">Order placed</p>
                <p className="mt-0.5">
                  Number <span className="font-mono">{placedOrder.externalId}</span> · Total{" "}
                  <span className="font-semibold">{formatMoney(placedOrder.totalMinor, placedOrder.currency)}</span>
                </p>
              </div>
            ) : null}

            {cart.lines.length === 0 ? (
              <p className="mt-4 rounded-2xl border border-dashed border-stone-300 px-4 py-5 text-center text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400">
                Your order is empty. Speak or type to add something.
              </p>
            ) : (
              <ul
                aria-label="Order lines"
                tabIndex={0}
                className="mt-3 max-h-72 divide-y divide-stone-200 overflow-y-auto pr-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 dark:divide-stone-800 dark:focus-visible:outline-amber-300"
              >
                {cart.lines.map((line) => (
                  <li key={line.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        <span className="mr-1.5 inline-flex min-w-6 justify-center rounded-full bg-amber-900/10 px-1.5 py-0.5 text-xs font-semibold text-amber-900 tabular-nums dark:bg-amber-300/15 dark:text-amber-200">
                          {line.quantity}×
                        </span>
                        {line.name}
                      </p>
                      <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                        {line.options.length > 0 ? line.options.map((option) => option.name).join(" · ") : "No options"}
                      </p>
                      {line.quantity > 1 ? (
                        <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                          {formatMoney(line.unitPriceMinor, cart.currency)} each
                        </p>
                      ) : null}
                    </div>
                    <p className="shrink-0 text-sm font-semibold tabular-nums">
                      {formatMoney(line.lineTotalMinor, cart.currency)}
                    </p>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-3 flex items-baseline justify-between border-t border-stone-200 pt-4 dark:border-stone-800">
              <p className="text-sm font-medium text-stone-600 dark:text-stone-300">Subtotal</p>
              <p className="text-2xl font-semibold tracking-tight tabular-nums">
                {formatMoney(cart.subtotalMinor, cart.currency)}
              </p>
            </div>

            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <button type="button" onClick={() => void confirmOrder()} disabled={!canConfirm} className={`${CONFIRM_BUTTON} flex-1`}>
                Confirm order
              </button>
              <button type="button" onClick={() => void cancelOrder()} disabled={!canClear} className={SECONDARY_BUTTON}>
                Start over
              </button>
            </div>
            <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
              Orders go to an in-memory POS stub in this demo. No payment is taken.
            </p>
          </section>

          <section aria-labelledby="talk-heading" className={`${CARD} flex flex-col p-5 sm:p-6`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="talk-heading" className="text-lg font-semibold">
                Talk to the kiosk
              </h2>
              <span
                role="status"
                className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${
                  listeningActive
                    ? "bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-200"
                    : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300"
                }`}
              >
                {listeningActive ? (
                  <span
                    aria-hidden="true"
                    className="mr-1.5 inline-block h-2 w-2 rounded-full bg-red-600 motion-safe:animate-pulse dark:bg-red-400"
                  />
                ) : null}
                {phaseText(phase)}
              </span>
            </div>

            {providers.speechInput ? (
              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-stone-200 bg-stone-50/70 px-3 py-3 dark:border-stone-800 dark:bg-stone-950/40">
                {voiceOn ? (
                  <button
                    key="pause-listening"
                    type="button"
                    onClick={stopVoice}
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-red-700 px-5 py-3 text-sm font-semibold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 motion-safe:transition-colors dark:bg-red-400 dark:text-stone-950 dark:hover:bg-red-300 dark:focus-visible:outline-red-300"
                  >
                    <StopIcon />
                    Pause listening
                  </button>
                ) : (
                  <button
                    key="start-voice"
                    type="button"
                    onClick={() => void startVoice()}
                    disabled={phase === "starting" || phase === "error" || !sessionId}
                    className={SECONDARY_BUTTON}
                  >
                    <MicIcon />
                    Start voice ordering
                  </button>
                )}
                <p className="min-w-0 flex-1 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
                  {voiceHint(voiceOn, phase)}
                </p>
              </div>
            ) : null}

            <div
              ref={logRef}
              role="log"
              aria-live="polite"
              aria-label="Conversation"
              tabIndex={0}
              className="mt-4 flex max-h-[22rem] min-h-[13rem] flex-col gap-3 overflow-y-auto rounded-2xl bg-stone-100/70 p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 dark:bg-stone-950/60 dark:focus-visible:outline-amber-300"
            >
              <ol className="flex flex-col gap-3">
                {messages.map((message) => (
                  <li
                    key={message.id}
                    className={message.from === "guest" ? "ml-auto max-w-[85%] text-right" : "mr-auto max-w-[92%]"}
                  >
                    <span className="sr-only">{message.from === "guest" ? "Guest:" : "Kiosk:"}</span>
                    <p
                      className={
                        message.from === "guest"
                          ? "rounded-2xl rounded-br-sm bg-amber-900 px-4 py-2.5 text-sm text-amber-50 dark:bg-amber-300 dark:text-stone-950"
                          : "rounded-2xl rounded-bl-sm border border-stone-200 bg-white px-4 py-2.5 text-sm text-stone-800 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
                      }
                    >
                      {message.text}
                    </p>
                    {message.meta ? (
                      <p className="mt-1 text-[11px] font-medium tracking-wide text-stone-500 uppercase dark:text-stone-400">
                        {message.meta}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </div>

            {error ? (
              <div
                role="alert"
                className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
              >
                <span>{error}</span>
                {phase === "error" && !sessionId ? (
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="rounded-full border border-red-400 px-3 py-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 dark:border-red-700"
                  >
                    Reload
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="mt-4 flex items-baseline justify-between gap-2">
              <label
                htmlFor="order-text"
                className="text-xs font-semibold tracking-wide text-stone-500 uppercase dark:text-stone-400"
              >
                Order pad
              </label>
              <span className="text-[11px] text-stone-500 dark:text-stone-400">Applies when you pause</span>
            </div>
            <form onSubmit={handleSubmit} className="mt-1.5">
              <input
                id="order-text"
                name="order-text"
                type="text"
                value={text}
                onChange={(event) => setText(event.target.value)}
                readOnly={locked}
                autoComplete="off"
                maxLength={MAX_ORDER_TEXT_LENGTH}
                placeholder={placeholder}
                aria-busy={locked}
                aria-describedby="order-pad-hint"
                className="w-full min-w-0 rounded-2xl border border-stone-300 bg-white px-4 py-3 text-base text-stone-900 placeholder:text-stone-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 read-only:opacity-60 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100 dark:placeholder:text-stone-400 dark:focus-visible:outline-amber-300"
              />
            </form>
            <p id="order-pad-hint" className="mt-2 text-xs leading-relaxed text-stone-500 dark:text-stone-400">
              Your whole order lives here: edit it to add, change, or remove items. The order above updates when you
              pause typing, or at once with Enter.
              {providers.speechInput ? " Voice adds what you say to this pad." : ""}
            </p>
            {!providers.speechInput ? (
              <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                Voice input is off. Add <code className="font-mono text-stone-700 dark:text-stone-300">SARVAM_API_KEY</code>{" "}
                to <code className="font-mono text-stone-700 dark:text-stone-300">apps/demo/.env.local</code> and restart to
                turn on hands-free voice.
              </p>
            ) : null}

            <div className="mt-4 border-t border-stone-200 pt-4 dark:border-stone-800">
              <p id="samples-heading" className="text-xs font-semibold tracking-wide text-stone-500 uppercase dark:text-stone-400">
                Quick add
              </p>
              <ul aria-labelledby="samples-heading" className="mt-2 flex flex-wrap gap-2">
                {samples.map((sample) => (
                  <li key={sample}>
                    <button type="button" disabled={locked} onClick={() => appendSample(sample)} className={CHIP_BUTTON}>
                      {sample}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {lastTurn ? (
              <div className="mt-4 border-t border-stone-200 pt-4 dark:border-stone-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold tracking-wide text-stone-500 uppercase dark:text-stone-400">
                    Last turn
                  </p>
                  {lastTurn.replyAudio ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (!lastTurn.replyAudio) return;
                        audioPlayingRef.current = true;
                        playAudio(lastTurn.replyAudio, () => {
                          audioPlayingRef.current = false;
                        });
                      }}
                      className="rounded-full border border-stone-300 px-3 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800 dark:focus-visible:outline-amber-300"
                    >
                      Play reply
                    </button>
                  ) : null}
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-stone-600 sm:grid-cols-3 dark:text-stone-400">
                  <div className="flex justify-between gap-2 sm:block">
                    <dt className="text-stone-500 dark:text-stone-500">Total</dt>
                    <dd className="font-medium text-stone-800 tabular-nums dark:text-stone-200">
                      {Math.round(lastTurn.timingsMs.total)} ms
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 sm:block">
                    <dt className="text-stone-500 dark:text-stone-500">Speech to text</dt>
                    <dd className="font-medium text-stone-800 tabular-nums dark:text-stone-200">
                      {Math.round(lastTurn.timingsMs.speechToText)} ms
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 sm:block">
                    <dt className="text-stone-500 dark:text-stone-500">Intent</dt>
                    <dd className="font-medium text-stone-800 tabular-nums dark:text-stone-200">
                      {Math.round(lastTurn.timingsMs.decision)} ms
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 sm:block">
                    <dt className="text-stone-500 dark:text-stone-500">Order parse</dt>
                    <dd className="font-medium text-stone-800 tabular-nums dark:text-stone-200">
                      {Math.round(lastTurn.timingsMs.parse)} ms
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 sm:block">
                    <dt className="text-stone-500 dark:text-stone-500">Spoken reply</dt>
                    <dd className="font-medium text-stone-800 tabular-nums dark:text-stone-200">
                      {Math.round(lastTurn.timingsMs.textToSpeech)} ms
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 sm:block">
                    <dt className="text-stone-500 dark:text-stone-500">Tokens in / out</dt>
                    <dd className="font-medium text-stone-800 tabular-nums dark:text-stone-200">
                      {lastTurn.usage.inputTokens} / {lastTurn.usage.outputTokens}
                    </dd>
                  </div>
                </dl>
                <p className="mt-2 text-[11px] text-stone-500 dark:text-stone-400">
                  Intent: {lastTurn.intent}. Status: {lastTurn.status}.
                  {speechFailed ? " Spoken reply was not available. The text reply is shown." : ""}
                </p>
              </div>
            ) : null}
          </section>
        </div>

        <section aria-labelledby="menu-heading" className={`${CARD} min-w-0 p-5 sm:p-6`}>
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="menu-heading" className="text-lg font-semibold">
              Menu
            </h2>
            <span className="text-xs font-medium text-stone-500 tabular-nums dark:text-stone-400">
              {menu.items.length} items
            </span>
          </div>
          {menu.source ? (
            <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
              Menu data: {menu.source.provider}
              {menu.source.outlet ? `, ${menu.source.outlet}` : ""} · fetched {menu.source.fetchedAt}. Prices and
              availability can change.
            </p>
          ) : null}
          <div className="mt-3 space-y-2">
            {categories.map((category, index) => (
              <MenuCategory
                key={category.name}
                name={category.name}
                count={category.items.length}
                defaultOpen={allCategoriesOpen || index === 0}
              >
                <ul className="divide-y divide-stone-200 dark:divide-stone-800">
                  {category.items.map((item) => (
                    <li key={item.id} className="py-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">
                            {item.name}
                            {!item.available ? (
                              <span className="ml-2 rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-stone-600 uppercase dark:bg-stone-800 dark:text-stone-300">
                                Sold out
                              </span>
                            ) : null}
                          </p>
                          {item.description ? (
                            <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{item.description}</p>
                          ) : null}
                        </div>
                        <p className="shrink-0 text-sm font-medium tabular-nums">
                          {formatMoney(item.priceMinor, menu.currency)}
                        </p>
                      </div>
                      {customisationsFor(item).map(({ group, options }) => (
                        <p
                          key={group.id}
                          className="mt-1 text-[11px] leading-relaxed text-stone-500 dark:text-stone-400"
                        >
                          <span className="font-medium text-stone-600 dark:text-stone-300">
                            {group.name}
                            {group.min >= 1 ? " (required)" : ""}:
                          </span>{" "}
                          {options.map((option) => formatOptionChoice(option, menu.currency)).join(" · ")}
                        </p>
                      ))}
                    </li>
                  ))}
                </ul>
              </MenuCategory>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
