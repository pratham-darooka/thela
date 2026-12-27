"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import {
  BookOpen,
  Info,
  Mic,
  Moon,
  Pencil,
  Plus,
  ReceiptText,
  Sparkles,
  Square,
  Sun,
  X,
} from "lucide-react";
import { MotionConfig } from "motion/react";
import { formatMoney, MAX_ORDER_TEXT_LENGTH, type CartView, type Menu } from "@thela/core";
import { ThelaMark, ThelaWordmark } from "@/components/brand";
import { CanopyMeter } from "@/components/kiosk/canopy-meter";
import { OrderSlip, type PlacedOrder } from "@/components/kiosk/order-slip";
import { GithubIcon } from "@/components/icons";
import { ImportMenuDialog } from "@/components/import-menu-dialog";
import { MenuDrawer } from "@/components/menu-drawer";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  readApiError,
  type MenuImportJson,
  type SessionJson,
  type TurnAudioJson,
  type TurnClarificationJson,
  type TurnJson,
} from "@/lib/turn-json";
import type { MenuSummary, ProviderStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

type Phase = "starting" | "ready" | "listening" | "hearing" | "transcribing" | "confirming" | "error";
type TurnSource = "voice" | "compose" | "confirm" | "cancel";
type KioskTheme = "night" | "day";

type Prompt = {
  kind: "clarified" | "info";
  message: string;
  heard?: string;
  candidates?: TurnClarificationJson["candidates"];
  sourceText?: string;
  partial?: boolean;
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

const STARTER_PHRASES: Record<string, string[]> = {
  "sadak-chaap": ["2 full afghani chaap with sweet lassi", "full afghani chaap", "sweet lassi"],
  "mocha-house": ["I'd like a large oat milk latte", "brownie", "another latte"],
};

const FOLLOW_UP_PHRASES: Record<string, string[]> = {
  "sadak-chaap": ["Make it two", "Add a chaap tikka roll with roomali", "Remove the sweet lassi"],
  "mocha-house": ["Make it two", "Add an extra shot", "Remove the brownie"],
};

const PLACEHOLDERS: Record<string, string> = {
  "sadak-chaap": "2 full afghani chaap with sweet lassi, and a chaap tikka roll with roomali",
  "mocha-house": "2 large oat milk lattes and a brownie",
};

const REPO_URL = "https://github.com/pratham-darooka/thela";
const THEME_STORAGE_KEY = "thela-kiosk-theme";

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

export type KioskProps = {
  initialMenu: Menu;
  initialMenus: MenuSummary[];
  providers: ProviderStatus;
  /** Embedded kiosk drops the page header, hero, and footer for the landing section. */
  embedded?: boolean;
};

export function Kiosk({ initialMenu, initialMenus, providers, embedded = false }: KioskProps) {
  const [menu, setMenu] = useState<Menu>(initialMenu);
  const [menus, setMenus] = useState<MenuSummary[]>(initialMenus);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("starting");
  const [applying, setApplying] = useState(false);
  const [composeUnresolved, setComposeUnresolved] = useState(false);
  const [lastComposed, setLastComposed] = useState("");
  const [voiceOn, setVoiceOn] = useState(false);
  const [cart, setCart] = useState<CartView>({ lines: [], itemCount: 0, subtotalMinor: 0, currency: initialMenu.currency });
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [placedOrder, setPlacedOrder] = useState<PlacedOrder | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [slipOpen, setSlipOpen] = useState(false);
  const [theme, setTheme] = useState<KioskTheme>("night");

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
  const voiceOnRef = useRef(false);
  const audioPlayingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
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
    setComposed("");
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
            setPrompt({ kind, message: turn.replyText, ...details });
            setNotice(null);
            setAnnouncement(turn.replyText);
          }, CLARIFY_SETTLE_MS);
        } else {
          setPrompt({ kind, message: turn.replyText, ...(heard !== "" ? { heard } : {}), ...details });
          setNotice(null);
          setAnnouncement(turn.replyText);
        }
      } else {
        clearClarifyTimer();
        setPrompt(null);
        setAnnouncement(turn.replyText);
        if (turn.status === "cancelled") setNotice("Order cleared. What would you like to order?");
        else setNotice(null);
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
      const phrase = turn.transcript.trim().replace(/[.!?]+$/g, "").trim();
      if (phrase.length === 0) return;
      const base = textRef.current.trim();
      const next = base.length === 0 ? phrase : `${base}, ${phrase}`;
      if (next.length > MAX_ORDER_TEXT_LENGTH) return;
      // The voice turn already updated the draft, so mark the new pad text as composed.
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
      levelRef.current = 0;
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
    stopStream(streamRef.current);
    streamRef.current = null;
    const context = audioContextRef.current;
    audioContextRef.current = null;
    analyserRef.current = null;
    if (context) void context.close().catch(() => undefined);
    setPhase((current) => (current === "listening" || current === "hearing" ? "ready" : current));
  }, [cancelActiveCapture]);

  useEffect(() => {
    stopVoiceRef.current = stopVoice;
  }, [stopVoice]);

  /**
   * Start a new session for a menu. Used for the first load, the menu switcher,
   * and a freshly imported menu. Any open voice loop stops first.
   */
  const switchMenu = useCallback(
    async (menuId: string, override?: { menu: Menu; menus: MenuSummary[]; persisted: boolean }): Promise<boolean> => {
      if (busyRef.current) return false;
      stopVoice();
      cancelActiveCapture();
      clearLiveTimer();
      clearClarifyTimer();
      pendingComposeRef.current = null;
      pendingComposeExplicitRef.current = false;
      setApplying(false);
      setComposeUnresolved(false);
      busyRef.current = true;
      setPhase("starting");
      setError(null);
      setPrompt(null);
      setNotice(null);
      setPlacedOrder(null);
      setSlipOpen(false);
      setAnnouncement("");
      try {
        const response = await fetch("/api/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ menuId }),
        });
        const data: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          setError(readApiError(data));
          busyRef.current = false;
          setPhase("error");
          return false;
        }
        const session = data as SessionJson;
        const nextMenu = override?.menu ?? session.menu;
        setSessionId(session.sessionId);
        setCart(session.cart);
        if (nextMenu && nextMenu.id === session.menuId) setMenu(nextMenu);
        if (override?.menus) setMenus(override.menus);
        resetComposer();
        busyRef.current = false;
        setPhase("ready");
        if (override) {
          setNotice(
            override.persisted
              ? `${override.menu.name} is ready. Type or say your order.`
              : `${override.menu.name} is ready for this session.`,
          );
        }
        return true;
      } catch {
        setError("Network error. Check your connection and try again.");
        busyRef.current = false;
        setPhase("error");
        return false;
      }
    },
    [cancelActiveCapture, clearClarifyTimer, clearLiveTimer, resetComposer, stopVoice],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/session", { method: "POST" });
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
  }, []);

  useEffect(() => {
    textRef.current = text;
  }, [text]);

  useEffect(() => {
    vadTickRef.current = vadTick;
  }, [vadTick]);

  useEffect(() => {
    if (embedded) return;
    // Read the saved theme after hydration so the first client render matches the server.
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (saved === "day" || saved === "night") setTheme(saved);
      } catch {
        // Storage can be blocked. Night mode stays.
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [embedded]);

  useEffect(() => {
    return () => {
      voiceOnRef.current = false;
      if (liveTimerRef.current !== null) window.clearTimeout(liveTimerRef.current);
      if (clarifyTimerRef.current !== null) window.clearTimeout(clarifyTimerRef.current);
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

  // Grow the order pad with its text, up to a comfortable height, then scroll inside it.
  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    const next = Math.min(Math.max(node.scrollHeight, 118), 220);
    node.style.height = `${next}px`;
  }, [text]);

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
   * Resolve a clarification with a tappable candidate. When the unclear words are in the pad,
   * they are replaced in place. Otherwise the candidate phrase is appended as a new instruction.
   */
  function handleCandidate(candidate: { label: string; phrase: string }): void {
    if (locked) return;
    const phrase = candidate.phrase.trim();
    if (phrase === "") return;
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
    setSlipOpen(false);
    window.setTimeout(() => textareaRef.current?.focus(), 80);
  }

  function toggleTheme(): void {
    setTheme((current) => {
      const next: KioskTheme = current === "night" ? "day" : "night";
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Storage can be blocked. The choice still holds for this visit.
      }
      return next;
    });
  }

  function handleSelectMenu(value: string): void {
    if (!value || value === menu.id || locked || applying) return;
    void switchMenu(value);
  }

  async function handleImported(result: MenuImportJson): Promise<void> {
    const ok = await switchMenu(result.menu.id, {
      menu: result.menu,
      menus: result.menus,
      persisted: result.persisted,
    });
    setImportOpen(false);
    if (ok) {
      setMenuOpen(false);
      window.setTimeout(() => textareaRef.current?.focus(), 140);
    }
  }

  function handlePickItem(itemName: string): void {
    if (locked) return;
    appendPhrase(itemName);
  }

  const updating = applying || phase === "transcribing" || phase === "confirming";
  const listeningActive = phase === "listening" || phase === "hearing";
  const dirty = text.trim() !== lastComposed;
  const canConfirm = !locked && !applying && !composeUnresolved && !prompt && cart.lines.length > 0 && !dirty;
  const canClear = !locked && !applying && cart.lines.length > 0;

  let statusText: string;
  if (phase === "starting") statusText = "Starting the kiosk…";
  else if (phase === "error") statusText = "The kiosk is offline.";
  else if (updating) statusText = "Updating order…";
  else if (phase === "hearing") statusText = "Hearing you — pause when you finish.";
  else if (phase === "listening") statusText = "Listening — speak, then pause.";
  else if (prompt) statusText = "Not applied. Edit the pad or pick from the menu.";
  else if (notice) statusText = notice;
  else if (dirty) statusText = "Applies as you type · Enter to apply now";
  else if (cart.lines.length > 0) statusText = "Order in sync. Edit the pad to change it.";
  else statusText = providers.speechInput ? "Type your order, or tap the mic." : "Type your order. It applies as you go.";

  const starters = STARTER_PHRASES[menu.id] ?? menu.items.filter((item) => item.available).slice(0, 3).map((item) => item.name);
  const followUps = FOLLOW_UP_PHRASES[menu.id] ?? (starters[0] ? ["Make it two", starters[0]] : ["Make it two"]);
  const chips = cart.lines.length > 0 ? followUps.slice(0, 3) : starters.slice(0, 3);
  const placeholder = PLACEHOLDERS[menu.id] ?? `Try "${menu.items[0]?.name ?? "a coffee"}" or describe your whole order`;

  const selectorOptions = menus.map((item) => ({ value: item.id, label: item.name }));

  const providerItems: Array<{ label: string; on: boolean }> = [
    { label: providers.speechInput ? "Voice on" : "Voice off", on: providers.speechInput },
    { label: providers.speechOutput ? "Spoken replies" : "Text replies", on: providers.speechOutput },
    { label: providers.decision === "jev" ? "Jev router" : "Local router", on: providers.decision === "jev" },
    { label: providers.parser === "llm" ? "LLM parser" : "Local parser", on: providers.parser === "llm" },
  ];

  const micTooltip = !providers.speechInput
    ? "Voice input needs SARVAM_API_KEY"
    : voiceOn
      ? "Pause listening"
      : "Start voice ordering";

  const slipProps = {
    cart,
    placedOrder,
    menuName: menu.name,
    canConfirm,
    canClear,
    confirming: phase === "confirming",
    onConfirm: () => void confirmOrder(),
    onClear: () => void cancelOrder(),
    onStartNext: handleStartNext,
  };

  const controls = (
    <div className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto sm:gap-2">
      <Select
        id="menu-select"
        label="Restaurant menu"
        hideLabel
        options={selectorOptions}
        value={menu.id}
        onChange={(event) => handleSelectMenu(event.target.value)}
        disabled={locked || applying}
        className="min-w-0 flex-1 sm:w-[204px] sm:flex-none"
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="hidden sm:inline-flex"
        disabled={phase === "starting" || phase === "error"}
        onClick={() => setMenuOpen(true)}
      >
        <BookOpen aria-hidden="true" className="size-3.5" />
        Browse menu
      </Button>
      <Button
        type="button"
        variant="primary"
        size="sm"
        className="hidden sm:inline-flex"
        disabled={locked}
        onClick={() => setImportOpen(true)}
      >
        <Sparkles aria-hidden="true" className="size-3.5" />
        Import menu
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="iconSm"
        aria-label="Browse menu"
        className="sm:hidden"
        disabled={phase === "starting" || phase === "error"}
        onClick={() => setMenuOpen(true)}
      >
        <BookOpen aria-hidden="true" className="size-4" />
      </Button>
      <Button
        type="button"
        variant="primary"
        size="iconSm"
        aria-label="Import menu"
        className="sm:hidden"
        disabled={locked}
        onClick={() => setImportOpen(true)}
      >
        <Sparkles aria-hidden="true" className="size-4" />
      </Button>
    </div>
  );

  const mobileTotal = placedOrder
    ? { total: formatMoney(placedOrder.totalMinor, placedOrder.currency), label: "Order placed" }
    : {
        total: formatMoney(cart.subtotalMinor, cart.currency),
        label: `${cart.itemCount} ${cart.itemCount === 1 ? "item" : "items"}`,
      };
  const showMobileBar = placedOrder !== null || cart.lines.length > 0;
  // The embedded kiosk sits inside the landing page, so it must not add a second main landmark
  // or a nested complementary landmark. The full-page kiosk keeps the semantic elements.
  const MainElement = embedded ? "div" : "main";
  const SlipElement = embedded ? "div" : "aside";

  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={250}>
        <div
          className={cn(
            "relative flex flex-col overflow-x-clip bg-canvas text-fg",
            embedded
              ? "stage-light rounded-[28px] border border-line shadow-[0_40px_120px_rgba(0,0,0,0.55)]"
              : "min-h-dvh",
            theme === "day" && "kiosk-day",
          )}
        >
          {!embedded ? (
            <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
              <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
                <Link
                  href="/"
                  aria-label="Thela home"
                  className="flex shrink-0 items-center gap-2.5 rounded-full py-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
                >
                  <ThelaMark size={30} />
                  <ThelaWordmark className="text-[19px]" />
                  <span className="hidden border-l border-line pl-3 font-mono text-[9.5px] font-bold tracking-[0.18em] text-fg-subtle uppercase lg:inline">
                    Voice ordering
                  </span>
                </Link>
                {controls}
              </div>
            </header>
          ) : null}

          <MainElement
            className={cn(
              "relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col",
              embedded ? "px-4 py-5 sm:px-6 sm:py-7 lg:px-8 lg:py-8" : "px-4 pb-14 sm:px-6",
            )}
          >
            {embedded ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <p className="eyebrow flex min-w-0 items-center gap-2 text-fg-muted">
                  <span aria-hidden="true" className="live-dot size-1.5 shrink-0 rounded-full bg-marigold" />
                  <span className="truncate">{"// "}Live order pad · {menu.name}</span>
                </p>
                {controls}
              </div>
            ) : (
              <div className="pt-10 sm:pt-14">
                <p className="eyebrow flex items-center gap-2 text-fg-muted">
                  <span aria-hidden="true" className="live-dot size-1.5 rounded-full bg-marigold" />
                  {"// "}Order pad · {menu.name}
                </p>
                <h1 className="display-xl mt-5 text-[clamp(2.5rem,6.4vw,5rem)] text-fg">
                  What can I get you<span className="text-marigold">?</span>
                </h1>
                <p className="mt-4 max-w-[46ch] text-[15px] leading-relaxed text-fg-muted sm:text-base">
                  Type your whole order or tap the mic. The slip and the bill update as you type.
                </p>
              </div>
            )}

            <div
              className={cn(
                "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(336px,376px)] lg:gap-9",
                embedded ? "mt-6" : "mt-8",
              )}
            >
              <section aria-label="Order pad and suggestions" className="min-w-0">
                <form onSubmit={handleSubmit} className="relative" aria-label="Order pad">
                  <label htmlFor="order-text" className="sr-only">
                    Order pad
                  </label>
                  <textarea
                    ref={textareaRef}
                    id="order-text"
                    value={text}
                    onChange={(event) => handleTextChange(event.target.value)}
                    onKeyDown={handlePadKeyDown}
                    placeholder={placeholder}
                    rows={1}
                    disabled={phase === "starting" || phase === "error" || phase === "confirming"}
                    spellCheck={true}
                    autoCapitalize="sentences"
                    maxLength={MAX_ORDER_TEXT_LENGTH}
                    aria-describedby="order-pad-status"
                    className="block min-h-[118px] w-full resize-none rounded-[22px] border border-line-strong bg-surface px-5 pt-5 pr-20 pb-14 text-[17px] leading-[1.45] font-medium text-fg shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] transition-[border-color,box-shadow] duration-200 outline-none placeholder:text-fg-subtle hover:border-fg/35 focus:border-marigold/80 focus:shadow-[0_0_0_4px_rgba(255,180,58,0.14)] disabled:opacity-60 sm:px-6 sm:pt-6 sm:text-[18px]"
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
                              "flex size-12 items-center justify-center rounded-full transition-[background-color,color,transform,opacity] duration-200 ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marigold active:scale-95 disabled:cursor-not-allowed disabled:opacity-45",
                              voiceOn
                                ? "bg-paper text-ink hover:bg-white"
                                : providers.speechInput
                                  ? "bg-marigold text-on-marigold hover:bg-[#ffc35f]"
                                  : "border border-line-strong bg-transparent text-fg-muted",
                            )}
                          >
                            {voiceOn ? (
                              <Square aria-hidden="true" className="size-4 fill-current" />
                            ) : (
                              <Mic aria-hidden="true" className="size-5" />
                            )}
                          </button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top">{micTooltip}</TooltipContent>
                    </Tooltip>
                  </div>
                </form>

                <div
                  id="order-pad-status"
                  className="mt-3.5 flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1.5"
                >
                  {listeningActive && providers.speechInput ? (
                    <CanopyMeter active={listeningActive} levelRef={levelRef} />
                  ) : null}
                  {updating ? (
                    <span
                      aria-hidden="true"
                      className="spin-slow size-3.5 rounded-full border-2 border-marigold/30 border-t-marigold"
                    />
                  ) : null}
                  <p
                    className={cn(
                      "font-mono text-[10.5px] font-bold tracking-[0.14em] uppercase",
                      phase === "error"
                        ? "text-danger"
                        : listeningActive || updating
                          ? "text-accent"
                          : "text-fg-muted",
                    )}
                  >
                    {statusText}
                  </p>
                  {phase === "error" ? (
                    <Button type="button" variant="secondary" size="sm" onClick={() => window.location.reload()}>
                      Reload
                    </Button>
                  ) : null}
                </div>

                {error && phase !== "error" ? (
                  <div
                    role="alert"
                    className="mt-3 flex w-full items-start gap-3 rounded-2xl border border-danger-line bg-danger-bg px-4 py-3 text-left"
                  >
                    <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-danger" />
                    <p className="flex-1 text-[13px] leading-relaxed text-danger">{error}</p>
                  </div>
                ) : null}

                {prompt ? (
                  <div
                    role="group"
                    aria-label="Kiosk message"
                    className="mt-3 flex w-full items-start gap-3 rounded-2xl border border-line bg-surface p-4 text-left"
                  >
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-marigold text-on-marigold">
                      <Info aria-hidden="true" className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      {prompt.heard ? (
                        <p className="font-mono text-[10px] tracking-[0.1em] text-fg-subtle uppercase">
                          Heard: “{prompt.heard}”
                        </p>
                      ) : null}
                      {prompt.partial ? (
                        <p className="mb-1 font-mono text-[10px] font-bold tracking-[0.12em] text-accent uppercase">
                          Clear items applied · one question left
                        </p>
                      ) : null}
                      <p className="mt-0.5 text-[14px] leading-relaxed font-medium text-fg">{prompt.message}</p>
                      {prompt.candidates && prompt.candidates.length > 0 ? (
                        <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Suggested matches">
                          {prompt.candidates.map((candidate) => (
                            <button
                              key={candidate.id}
                              type="button"
                              disabled={locked}
                              onClick={() => handleCandidate(candidate)}
                              className="inline-flex items-center gap-1.5 rounded-full bg-marigold px-3.5 py-2 text-left font-mono text-[10px] leading-tight font-bold tracking-[0.06em] text-on-marigold uppercase transition-colors hover:bg-[#ffc35f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marigold disabled:pointer-events-none disabled:opacity-40"
                            >
                              <Plus aria-hidden="true" className="size-3.5 shrink-0" />
                              {candidate.label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {prompt.heard ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => putHeardInPad(prompt.heard ?? "")}
                          >
                            <Pencil aria-hidden="true" className="size-3.5" />
                            Put in the order pad
                          </Button>
                        ) : null}
                        <Button type="button" variant="ghost" size="sm" onClick={() => setMenuOpen(true)}>
                          <BookOpen aria-hidden="true" className="size-3.5" />
                          Browse menu
                        </Button>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Dismiss message"
                      onClick={() => setPrompt(null)}
                      className="-mt-0.5 -mr-1 flex size-8 shrink-0 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-white/[0.07] hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                    >
                      <X aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                ) : null}

                <div className="mt-7 flex flex-col gap-3">
                  <p className="eyebrow text-fg-subtle">{cart.lines.length > 0 ? "Quick add" : "Try an order"}</p>
                  <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
                    {chips.map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        disabled={locked}
                        onClick={() => appendPhrase(sample)}
                        className="shrink-0 rounded-full border border-line bg-white/[0.03] px-4 py-2 text-[13px] leading-none font-medium text-fg-muted transition-colors hover:border-marigold/70 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:pointer-events-none disabled:opacity-40"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>

                {showMobileBar ? (
                  <div className="sticky bottom-3 z-20 mt-6 lg:hidden">
                    <button
                      type="button"
                      onClick={() => setSlipOpen(true)}
                      className="flex w-full items-center justify-between gap-3 rounded-full border border-ink/10 bg-paper px-5 py-3.5 text-ink shadow-[0_18px_50px_rgba(0,0,0,0.55)] transition-transform duration-200 ease-[var(--ease-out)] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marigold"
                    >
                      <span className="flex items-center gap-2.5 font-mono text-[10.5px] font-bold tracking-[0.12em] uppercase">
                        <ReceiptText aria-hidden="true" className="size-4" />
                        {mobileTotal.label} · View slip
                      </span>
                      <span className="font-mono text-[15px] font-bold tabular-nums">{mobileTotal.total}</span>
                    </button>
                  </div>
                ) : null}
              </section>

              <SlipElement className={cn("hidden lg:sticky lg:block", embedded ? "lg:top-6" : "lg:top-24")}>
                <OrderSlip {...slipProps} />
              </SlipElement>
            </div>
          </MainElement>

          {!embedded ? (
            <footer className="relative z-10 border-t border-line">
              <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-5 text-center sm:flex-row sm:px-6 sm:text-left">
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
                  <span className="font-mono text-[10px] font-bold tracking-[0.14em] text-fg-muted uppercase">
                    Thela · Open-source voice ordering
                  </span>
                  <a
                    href={REPO_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-sm font-mono text-[10px] font-bold tracking-[0.14em] text-fg-muted uppercase underline-offset-4 transition-colors hover:text-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                  >
                    <GithubIcon className="size-3.5" />
                    GitHub
                  </a>
                  <span className="font-mono text-[10px] font-bold tracking-[0.14em] text-fg-muted uppercase">MIT</span>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                  <ul aria-label="Active providers" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
                    {providerItems.map((item) => (
                      <li key={item.label} className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className={cn("inline-block size-1.5 rounded-full", item.on ? "bg-success" : "bg-fg-subtle/60")}
                        />
                        <span className="font-mono text-[10px] font-medium tracking-[0.12em] text-fg-muted uppercase">
                          {item.label}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 font-mono text-[10px] font-bold tracking-[0.12em] text-fg-muted uppercase transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                  >
                    {theme === "night" ? (
                      <Sun aria-hidden="true" className="size-3" />
                    ) : (
                      <Moon aria-hidden="true" className="size-3" />
                    )}
                    {theme === "night" ? "Day mode" : "Night mode"}
                  </button>
                </div>
              </div>
            </footer>
          ) : null}

          <MenuDrawer menu={menu} isOpen={menuOpen} onOpenChange={setMenuOpen} onPickItem={handlePickItem} />

          <ImportMenuDialog
            isOpen={importOpen}
            onOpenChange={setImportOpen}
            canUseAi={providers.menuImport}
            onImported={handleImported}
          />

          <Sheet open={slipOpen} onOpenChange={setSlipOpen}>
            <SheetContent title="Your order slip" className="kiosk-day bg-paper px-4 pt-16 pb-4 sm:max-w-[430px] sm:px-6">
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
