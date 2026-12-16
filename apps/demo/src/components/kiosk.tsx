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
import { AppShell } from "@astryxdesign/core/AppShell";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Selector } from "@astryxdesign/core/Selector";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { MAX_ORDER_TEXT_LENGTH, type CartView, type Menu } from "@thela/core";
import {
  readApiError,
  type MenuImportJson,
  type SessionJson,
  type TurnAudioJson,
  type TurnJson,
} from "@/lib/turn-json";
import type { MenuSummary, ProviderStatus } from "@/lib/types";
import { ThelaMark } from "./brand";
import { BookOpenIcon, GithubIcon, PencilIcon, SparklesIcon } from "./icons";
import { ImportMenuDialog } from "./import-menu-dialog";
import { MenuDrawer } from "./menu-drawer";
import { OrderPreview, type PlacedOrder } from "./order-preview";

type Phase = "starting" | "ready" | "listening" | "hearing" | "transcribing" | "confirming" | "error";
type TurnSource = "voice" | "compose" | "confirm" | "cancel";

type Prompt = {
  kind: "clarified" | "info";
  message: string;
  heard?: string;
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

export function Kiosk({
  initialMenu,
  initialMenus,
  providers,
}: {
  initialMenu: Menu;
  initialMenus: MenuSummary[];
  providers: ProviderStatus;
}) {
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
        clearClarifyTimer();
        if (source === "compose" && turn.status === "clarified" && !explicit) {
          const clarifiedText = turn.transcript.trim();
          clarifyTimerRef.current = window.setTimeout(() => {
            clarifyTimerRef.current = null;
            if (textRef.current.trim() !== clarifiedText) return;
            setPrompt({ kind, message: turn.replyText });
            setNotice(null);
            setAnnouncement(turn.replyText);
          }, CLARIFY_SETTLE_MS);
        } else {
          setPrompt({ kind, message: turn.replyText, ...(heard !== "" ? { heard } : {}) });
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
      if (turn.status !== "applied") return;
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
    const next = Math.min(Math.max(node.scrollHeight, 72), 200);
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

  /** Put a heard voice phrase into the pad so the guest can edit it by hand. */
  function putHeardInPad(heard: string): void {
    const phrase = heard.trim().replace(/[.!?]+$/g, "").trim();
    if (phrase === "") return;
    appendPhrase(phrase);
    textareaRef.current?.focus();
  }

  function handleSelectMenu(value: string | null): void {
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
  const showPreview = cart.lines.length > 0 || placedOrder !== null;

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

  const selectorOptions = menus.map((item) => ({
    value: item.id,
    label: item.name,
    description: `${item.itemCount} items · ${item.builtIn ? "sample menu" : "imported menu"}`,
  }));

  const providerItems: Array<{ label: string; on: boolean }> = [
    { label: providers.speechInput ? "Voice on" : "Voice off", on: providers.speechInput },
    { label: providers.speechOutput ? "Spoken replies" : "Text replies", on: providers.speechOutput },
    { label: providers.decision === "jev" ? "Jev router" : "Local router", on: providers.decision === "jev" },
    { label: providers.parser === "llm" ? "LLM parser" : "Local parser", on: providers.parser === "llm" },
  ];

  return (
    <AppShell height="auto" contentPadding={0}>
      <div className="relative flex min-h-dvh flex-col overflow-x-clip">
        <header className="sticky top-0 z-30 border-b border-[var(--color-line-bold)] bg-[var(--color-background-body)]">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-6 sm:px-6">
            <Link
              href="/"
              aria-label="Thela home"
              className="flex shrink-0 items-center gap-2.5 rounded-[4px] py-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-accent)]"
            >
              <ThelaMark size={32} />
              <span className="font-heading text-xl font-bold tracking-[-0.045em] text-[var(--color-text-primary)]">
                Thela
              </span>
              <span className="hidden border-l border-[var(--color-border-emphasized)] ps-3 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--color-text-secondary)] lg:inline">
                Voice ordering
              </span>
            </Link>

            <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              <div className="w-[142px] min-w-0 sm:w-[220px]">
                <Selector
                  label="Restaurant menu"
                  isLabelHidden
                  options={selectorOptions}
                  value={menu.id}
                  onChange={handleSelectMenu}
                  size="sm"
                  variant="secondary"
                  isDisabled={locked || applying}
                />
              </div>
              <div className="hidden items-center gap-2 sm:flex">
                <Button
                  label="Browse menu"
                  variant="secondary"
                  size="sm"
                  icon={<Icon icon={BookOpenIcon} />}
                  onClick={() => setMenuOpen(true)}
                  isDisabled={phase === "starting" || phase === "error"}
                />
                <Button
                  label="Import menu"
                  variant="primary"
                  size="sm"
                  icon={<Icon icon={SparklesIcon} />}
                  onClick={() => setImportOpen(true)}
                  isDisabled={locked}
                />
              </div>
              <div className="flex items-center gap-1 sm:hidden">
                <IconButton
                  label="Browse menu"
                  icon={<Icon icon={BookOpenIcon} />}
                  variant="secondary"
                  size="sm"
                  onClick={() => setMenuOpen(true)}
                  isDisabled={phase === "starting" || phase === "error"}
                />
                <IconButton
                  label="Import menu"
                  icon={<Icon icon={SparklesIcon} />}
                  variant="primary"
                  size="sm"
                  onClick={() => setImportOpen(true)}
                  isDisabled={locked}
                />
              </div>
            </div>
          </div>
        </header>

        <div
          aria-hidden="true"
          className="thela-grid-lines pointer-events-none absolute inset-x-0 top-16 hidden h-[640px] sm:block"
        />

        <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pb-14 sm:px-6">
          <section
            aria-label="Order pad and suggestions"
            className="mx-auto flex w-full max-w-2xl flex-col items-center pt-12 text-center sm:pt-20"
          >
            <div className="thela-fade thela-delay-1 inline-flex max-w-full items-center gap-2.5 rounded-[4px] border border-[var(--color-line-bold)] bg-[var(--color-background-surface)] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--color-text-primary)] sm:text-[11px]">
              <span aria-hidden="true" className="inline-block h-2 w-2 shrink-0 bg-[var(--color-brand-sun)]" />
              <span className="shrink-0">Voice ordering</span>
              <span aria-hidden="true" className="text-[var(--color-border-emphasized)]">
                /
              </span>
              <span className="truncate">{menu.name}</span>
            </div>

            <Heading
              level={1}
              type="display-2"
              className="thela-rise thela-delay-1 mt-6 text-balance tracking-[-0.05em]"
            >
              What can I get you?
            </Heading>
            <Text
              as="p"
              display="block"
              type="large"
              color="secondary"
              className="thela-rise thela-delay-2 mt-3 max-w-xl text-balance"
            >
              Type your whole order or tap the mic. The order and the bill update as you type.
            </Text>

            <div className="thela-rise thela-delay-2 relative mt-9 w-full">
              <form onSubmit={handleSubmit} className="relative" aria-label="Order pad">
                <TextArea
                  ref={textareaRef}
                  id="order-text"
                  label="Order pad"
                  isLabelHidden
                  value={text}
                  onChange={handleTextChange}
                  onKeyDown={handlePadKeyDown}
                  placeholder={placeholder}
                  rows={1}
                  size="lg"
                  isDisabled={phase === "starting" || phase === "error" || phase === "confirming"}
                  hasSpellCheck
                  autoCapitalize="sentences"
                  htmlMaxLength={MAX_ORDER_TEXT_LENGTH}
                  aria-describedby="order-pad-status"
                  containerClassName="w-full"
                  controlClassName="[&_textarea]:!min-h-[72px] [&_textarea]:!resize-none [&_textarea]:!py-[23px] [&_textarea]:!ps-6 [&_textarea]:!pe-[4.75rem] [&_textarea]:!text-[17px] [&_textarea]:!leading-[1.45] [&_textarea]:!font-medium [&_textarea::placeholder]:!text-[var(--color-text-secondary)] [&_textarea::placeholder]:!opacity-65 !rounded-[14px] !border-[1.5px] !border-[var(--color-line-bold)] !bg-[var(--color-background-surface)] !shadow-none focus-within:!border-[var(--color-accent)] focus-within:!ring-[3px] focus-within:!ring-[var(--color-accent-muted)]"
                />
                <div className="absolute right-3.5 bottom-3.5">
                  <IconButton
                    label={voiceOn ? "Pause listening" : "Start voice ordering"}
                    icon={<Icon icon={voiceOn ? "stop" : "microphone"} />}
                    variant={providers.speechInput ? "primary" : "secondary"}
                    size="md"
                    isDisabled={!providers.speechInput || locked}
                    tooltip={
                      !providers.speechInput
                        ? "Voice input needs SARVAM_API_KEY"
                        : voiceOn
                          ? "Pause listening"
                          : "Start voice ordering"
                    }
                    onClick={() => {
                      if (voiceOn) stopVoice();
                      else void startVoice();
                    }}
                    className="!h-11 !w-11 !rounded-[10px]"
                  />
                </div>
              </form>
            </div>

            <div
              id="order-pad-status"
              className="mt-4 flex min-h-6 w-full flex-wrap items-center justify-center gap-x-2.5 gap-y-1 px-2"
            >
              {listeningActive ? (
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className="thela-ping absolute inline-flex h-full w-full bg-[var(--color-accent)]" />
                  <span className="relative inline-flex h-2 w-2 bg-[var(--color-accent)]" />
                </span>
              ) : null}
              {updating ? <Spinner size="sm" aria-label="Updating order" /> : null}
              {phase === "error" ? <Icon icon="error" color="error" size="sm" /> : null}
              {notice && !error && phase !== "error" ? (
                <span aria-hidden="true" className="inline-block h-2 w-2 shrink-0 bg-[var(--color-brand-sun)]" />
              ) : null}
              <Text
                as="p"
                size="xsm"
                color={updating || listeningActive ? "accent" : "secondary"}
                className={`font-mono text-[11px]! font-semibold uppercase tracking-[0.13em] ${
                  error ? "sr-only" : phase === "error" ? "text-[var(--color-text-error)]!" : ""
                }`}
              >
                {statusText}
              </Text>
              {phase === "error" ? (
                <Button
                  label="Reload"
                  variant="secondary"
                  size="sm"
                  onClick={() => window.location.reload()}
                />
              ) : null}
            </div>

            {error && phase !== "error" ? (
              <div
                role="alert"
                className="mt-3 flex w-full items-start gap-2.5 rounded-[10px] border border-[var(--color-border-error)] bg-[var(--color-error-muted)] px-4 py-3 text-left"
              >
                <Icon icon="error" color="error" size="sm" />
                <Text
                  as="p"
                  display="block"
                  size="sm"
                  className="flex-1 leading-relaxed text-[var(--color-text-error)]"
                >
                  {error}
                </Text>
              </div>
            ) : null}

            {prompt ? (
              <div
                role="group"
                aria-label="Kiosk message"
                className="thela-rise mt-3 flex w-full flex-col gap-3 rounded-[10px] border border-[var(--color-line-bold)] bg-[var(--color-background-surface)] p-4 text-left shadow-none sm:flex-row sm:items-start"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] bg-[var(--color-accent-muted)] text-[var(--color-icon-accent)]">
                  <Icon icon="info" size="sm" />
                </span>
                <div className="min-w-0 flex-1">
                  {prompt.heard ? (
                    <Text
                      as="p"
                      display="block"
                      size="xsm"
                      color="secondary"
                      className="mb-1.5 font-mono text-[11px]! uppercase tracking-[0.1em]"
                    >
                      Heard: “{prompt.heard}”
                    </Text>
                  ) : null}
                  <Text as="p" display="block" size="sm" weight="medium" className="leading-relaxed">
                    {prompt.message}
                  </Text>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {prompt.heard ? (
                      <Button
                        label="Put in the order pad"
                        variant="secondary"
                        size="sm"
                        icon={<Icon icon={PencilIcon} />}
                        onClick={() => putHeardInPad(prompt.heard ?? "")}
                      />
                    ) : null}
                    <Button
                      label="Browse menu"
                      variant="ghost"
                      size="sm"
                      icon={<Icon icon={BookOpenIcon} />}
                      onClick={() => setMenuOpen(true)}
                    />
                  </div>
                </div>
                <IconButton
                  label="Dismiss message"
                  icon={<Icon icon="close" />}
                  variant="ghost"
                  size="sm"
                  onClick={() => setPrompt(null)}
                />
              </div>
            ) : null}

            <div className="thela-fade thela-delay-3 mt-8 flex w-full flex-col items-center gap-3">
              <Text
                as="p"
                display="block"
                size="xsm"
                color="secondary"
                className="font-mono text-[10px]! font-semibold uppercase tracking-[0.18em]"
              >
                {cart.lines.length > 0 ? "Quick add" : "Try an order"}
              </Text>
              <div className="flex flex-wrap justify-center gap-2">
                {chips.map((sample) => (
                  <Button
                    key={sample}
                    label={sample}
                    variant="secondary"
                    size="sm"
                    onClick={() => appendPhrase(sample)}
                    isDisabled={locked}
                    className="!rounded-[6px] !bg-[var(--color-background-surface)]"
                  />
                ))}
              </div>
            </div>
          </section>

          {showPreview ? (
            <div className="mt-10 sm:mt-14">
              <OrderPreview
                cart={cart}
                placedOrder={placedOrder}
                menuName={menu.name}
                canConfirm={canConfirm}
                canClear={canClear}
                onConfirm={() => void confirmOrder()}
                onClear={() => void cancelOrder()}
              />
            </div>
          ) : null}
        </main>

        <footer className="relative z-10 border-t border-[var(--color-line-bold)]">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-5 text-center sm:flex-row sm:px-6 sm:text-left">
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
              <Text
                size="xsm"
                color="secondary"
                className="font-mono text-[10px]! font-medium uppercase tracking-[0.14em]"
              >
                Thela · open-source voice ordering
              </Text>
              <a
                href={REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-secondary)] underline-offset-4 hover:text-[var(--color-text-primary)] hover:underline"
              >
                <Icon icon={GithubIcon} size="xsm" />
                GitHub
              </a>
              <Text
                size="xsm"
                color="secondary"
                className="font-mono text-[10px]! font-medium uppercase tracking-[0.14em]"
              >
                MIT
              </Text>
            </div>
            <ul aria-label="Active providers" className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
              {providerItems.map((item) => (
                <li key={item.label} className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`inline-block h-1.5 w-1.5 ${
                      item.on ? "bg-[var(--color-success)]" : "bg-[var(--color-border-emphasized)]"
                    }`}
                  />
                  <Text
                    size="xsm"
                    color="secondary"
                    className="font-mono text-[10px]! font-medium uppercase tracking-[0.14em]"
                  >
                    {item.label}
                  </Text>
                </li>
              ))}
            </ul>
          </div>
        </footer>

        <MenuDrawer menu={menu} isOpen={menuOpen} onOpenChange={setMenuOpen} onPickItem={handlePickItem} />

        <ImportMenuDialog
          isOpen={importOpen}
          onOpenChange={setImportOpen}
          canUseAi={providers.menuImport}
          onImported={handleImported}
        />

        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
      </div>
    </AppShell>
  );
}
