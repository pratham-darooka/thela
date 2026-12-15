"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  formatMoney,
  type CartView,
  type Menu,
  type MenuItem,
  type MenuOption,
  type OptionGroup,
} from "@voice-kiosk/core";
import { readApiError, type SessionJson, type TurnAudioJson, type TurnJson } from "@/lib/turn-json";
import type { ProviderStatus } from "@/server/runtime";

type Phase = "starting" | "ready" | "listening" | "transcribing" | "thinking" | "error";

type Message = {
  id: number;
  from: "guest" | "kiosk";
  text: string;
  meta?: string;
};

type PlacedOrder = { externalId: string; totalMinor: number; currency: string };

const SAMPLE_UTTERANCES: Record<string, string[]> = {
  "sadak-chaap": [
    "I'd like an afghani chaap",
    "Make it full",
    "Add a chaap tikka roll with roomali",
    "I'll take a sweet lassi",
    "Remove the sweet lassi",
    "That's all",
  ],
  "mocha-house": [
    "I'd like a large oat milk latte",
    "Add an extra shot",
    "Make it two",
    "I'll take a brownie",
    "Remove the brownie",
    "Another latte",
    "That's all",
  ],
};

const SAMPLE_PLACEHOLDERS: Record<string, string> = {
  "sadak-chaap": "Type your order, like: an afghani chaap",
  "mocha-house": "Type your order, like: a large oat milk latte",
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
const PRIMARY_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-full bg-amber-900 px-5 py-3 text-sm font-semibold text-amber-50 hover:bg-amber-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-40 motion-safe:transition-colors dark:bg-amber-300 dark:text-stone-950 dark:hover:bg-amber-200 dark:focus-visible:outline-amber-300";
const SECONDARY_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-full border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-stone-800 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-40 motion-safe:transition-colors dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:bg-stone-800 dark:focus-visible:outline-amber-300";
const CHIP_BUTTON =
  "rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:border-amber-700 hover:text-amber-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-40 motion-safe:transition-colors dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200 dark:hover:border-amber-300 dark:hover:text-amber-200 dark:focus-visible:outline-amber-300";

function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

function playAudio(audio: TurnAudioJson): void {
  try {
    const player = new Audio(`data:${audio.mimeType};base64,${audio.base64}`);
    void player.play().catch(() => undefined);
  } catch {
    // Playback is a progressive enhancement. The reply text is always shown.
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

function phaseText(phase: Phase, seconds: number): string {
  switch (phase) {
    case "starting":
      return "Starting";
    case "ready":
      return "Ready";
    case "listening":
      return `Listening ${seconds}s / 30s`;
    case "transcribing":
      return "Transcribing";
    case "thinking":
      return "Thinking";
    case "error":
      return "Offline";
  }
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
  const [cart, setCart] = useState<CartView>({ lines: [], itemCount: 0, subtotalMinor: 0, currency: menu.currency });
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 0,
      from: "kiosk",
      text: `Hi! Welcome to ${menu.name}. Tell me what you would like to order. You can add, change, or remove items.`,
    },
  ]);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lastTurn, setLastTurn] = useState<TurnJson | null>(null);
  const [placedOrder, setPlacedOrder] = useState<PlacedOrder | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const busyRef = useRef(false);
  const nextIdRef = useRef(1);
  const logRef = useRef<HTMLDivElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const autoStopRef = useRef<number | null>(null);
  const tickRef = useRef<number | null>(null);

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
    return () => {
      if (autoStopRef.current !== null) window.clearTimeout(autoStopRef.current);
      if (tickRef.current !== null) window.clearInterval(tickRef.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }
      stopStream(streamRef.current);
    };
  }, []);

  const consumeTurn = useCallback((response: Response, data: unknown, guestFallback: string) => {
    if (!response.ok) {
      setError(readApiError(data));
      return;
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
    if (turn.replyAudio) playAudio(turn.replyAudio);
  }, []);

  const sendText = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed || !sessionId || busyRef.current) return;
      busyRef.current = true;
      setText("");
      setError(null);
      setPhase("thinking");
      try {
        const response = await fetch("/api/turn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, text: trimmed }),
        });
        const data: unknown = await response.json().catch(() => null);
        consumeTurn(response, data, trimmed);
      } catch {
        setError("Network error. Check your connection and try again.");
      } finally {
        busyRef.current = false;
        setPhase("ready");
      }
    },
    [consumeTurn, sessionId],
  );

  const sendAudio = useCallback(
    async (blob: Blob, fileName: string) => {
      if (!sessionId) {
        busyRef.current = false;
        setPhase("ready");
        return;
      }
      setPhase("transcribing");
      try {
        const form = new FormData();
        form.append("sessionId", sessionId);
        form.append("audio", blob, fileName);
        const response = await fetch("/api/turn", { method: "POST", body: form });
        const data: unknown = await response.json().catch(() => null);
        consumeTurn(response, data, "Voice message");
      } catch {
        setError("Network error. Check your connection and try again.");
      } finally {
        busyRef.current = false;
        setPhase("ready");
      }
    },
    [consumeTurn, sessionId],
  );

  const stopRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
    if (recorder.state !== "inactive") {
      await new Promise<void>((resolve) => {
        const previous = recorder.onstop;
        recorder.onstop = (event) => {
          if (previous) previous.call(recorder, event);
          resolve();
        };
        recorder.stop();
      });
    }
    recorderRef.current = null;
    stopStream(streamRef.current);
    streamRef.current = null;
    setRecording(false);
    const mimeType = recorder.mimeType || "audio/webm";
    const blob = new Blob(chunksRef.current, { type: mimeType });
    chunksRef.current = [];
    if (blob.size === 0) {
      busyRef.current = false;
      setPhase("ready");
      setError("No audio was recorded. Please try again.");
      return;
    }
    const extension = mimeType.includes("mp4") ? "m4a" : mimeType.includes("ogg") ? "ogg" : "webm";
    await sendAudio(blob, `order.${extension}`);
  }, [sendAudio]);

  const startRecording = useCallback(async () => {
    if (!sessionId || busyRef.current) return;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Voice recording is not supported in this browser. Please type your order.");
      return;
    }
    busyRef.current = true;
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      setPhase("listening");
      tickRef.current = window.setInterval(() => setRecordSeconds((seconds) => seconds + 1), 1000);
      autoStopRef.current = window.setTimeout(() => {
        void stopRecording();
      }, 30000);
    } catch {
      stopStream(streamRef.current);
      streamRef.current = null;
      recorderRef.current = null;
      busyRef.current = false;
      setPhase("ready");
      setError("Microphone access was blocked. Allow the microphone in your browser or type your order.");
    }
  }, [sessionId, stopRecording]);

  const confirmOrder = useCallback(async () => {
    if (!sessionId || busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setPhase("thinking");
    try {
      const response = await fetch("/api/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data: unknown = await response.json().catch(() => null);
      consumeTurn(response, data, "Place order");
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      busyRef.current = false;
      setPhase("ready");
    }
  }, [consumeTurn, sessionId]);

  const cancelOrder = useCallback(async () => {
    if (!sessionId || busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setPhase("thinking");
    try {
      const response = await fetch("/api/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data: unknown = await response.json().catch(() => null);
      consumeTurn(response, data, "Start over");
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      busyRef.current = false;
      setPhase("ready");
    }
  }, [consumeTurn, sessionId]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendText(text);
  }

  const locked = phase !== "ready";
  const canPlace = !locked && cart.lines.length > 0;
  const canClear = !locked && cart.lines.length > 0;
  const speechFailed = lastTurn?.warnings.includes("text_to_speech_failed") ?? false;

  const providerBadges: Array<{ label: string; on: boolean }> = [
    { label: `Voice input: ${providers.speechInput ? "on" : "off"}`, on: providers.speechInput },
    { label: `Spoken replies: ${providers.speechOutput ? "on" : "off"}`, on: providers.speechOutput },
    { label: `Intent router: ${providers.decision === "jev" ? "Jev" : "local rules"}`, on: providers.decision === "jev" },
    { label: `Order parser: ${providers.parser === "llm" ? "LLM" : "local parser"}`, on: providers.parser === "llm" },
  ];

  const samples = SAMPLE_UTTERANCES[menu.id] ?? menu.items.slice(0, 4).map((item) => item.name);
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

      <main className="mx-auto grid max-w-6xl gap-5 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:py-8">
        <section aria-labelledby="talk-heading" className={`${CARD} flex flex-col p-5 sm:p-6 lg:self-start`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="talk-heading" className="text-lg font-semibold">
              Talk to the kiosk
            </h2>
            <span
              role="status"
              className="rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-600 dark:bg-stone-800 dark:text-stone-300"
            >
              {phaseText(phase, recordSeconds)}
            </span>
          </div>

          <div
            ref={logRef}
            role="log"
            aria-live="polite"
            aria-label="Conversation"
            tabIndex={0}
            className="mt-4 flex max-h-[24rem] min-h-[15rem] flex-col gap-3 overflow-y-auto rounded-2xl bg-stone-100/70 p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 dark:bg-stone-950/60 dark:focus-visible:outline-amber-300"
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

          <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-2 sm:flex-row">
            <label htmlFor="order-text" className="sr-only">
              Type your order
            </label>
            <input
              id="order-text"
              name="order-text"
              type="text"
              value={text}
              onChange={(event) => setText(event.target.value)}
              readOnly={locked}
              autoComplete="off"
              maxLength={500}
              placeholder={placeholder}
              aria-busy={locked}
              className="min-w-0 flex-1 rounded-2xl border border-stone-300 bg-white px-4 py-3 text-base text-stone-900 placeholder:text-stone-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 read-only:opacity-60 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100 dark:placeholder:text-stone-400 dark:focus-visible:outline-amber-300"
            />
            <button type="submit" disabled={locked || text.trim().length === 0} className={PRIMARY_BUTTON}>
              Send
            </button>
          </form>

          {providers.speechInput ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {recording ? (
                <button
                  type="button"
                  onClick={() => void stopRecording()}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-red-700 px-5 py-3 text-sm font-semibold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 motion-safe:transition-colors dark:bg-red-400 dark:text-stone-950 dark:hover:bg-red-300 dark:focus-visible:outline-red-300"
                >
                  <StopIcon />
                  Stop and send
                </button>
              ) : (
                <button type="button" onClick={() => void startRecording()} disabled={locked} className={SECONDARY_BUTTON}>
                  <MicIcon />
                  Order by voice
                </button>
              )}
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Recordings stop at 30 seconds. The transcript appears in the conversation.
              </p>
            </div>
          ) : (
            <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
              Voice input is off. Add <code className="font-mono text-stone-700 dark:text-stone-300">SARVAM_API_KEY</code>{" "}
              to <code className="font-mono text-stone-700 dark:text-stone-300">apps/demo/.env.local</code> and restart to
              enable the microphone. Text input works now.
            </p>
          )}

          <div className="mt-4 border-t border-stone-200 pt-4 dark:border-stone-800">
            <p id="samples-heading" className="text-xs font-semibold tracking-wide text-stone-500 uppercase dark:text-stone-400">
              Try saying
            </p>
            <ul aria-labelledby="samples-heading" className="mt-2 flex flex-wrap gap-2">
              {samples.map((sample) => (
                <li key={sample}>
                  <button type="button" disabled={locked} onClick={() => void sendText(sample)} className={CHIP_BUTTON}>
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
                      if (lastTurn.replyAudio) playAudio(lastTurn.replyAudio);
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

        <div className="flex flex-col gap-5">
          <section aria-labelledby="order-heading" className={`${CARD} p-5 sm:p-6`}>
            <div className="flex items-center justify-between gap-2">
              <h2 id="order-heading" className="text-lg font-semibold">
                Your order
              </h2>
              <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-600 tabular-nums dark:bg-stone-800 dark:text-stone-300">
                {cart.itemCount} {cart.itemCount === 1 ? "item" : "items"}
              </span>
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
              <p className="mt-4 rounded-2xl border border-dashed border-stone-300 px-4 py-6 text-center text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400">
                Your order is empty. Speak or type something to start.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-stone-200 dark:divide-stone-800">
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

            <div className="mt-4 flex items-baseline justify-between border-t border-stone-200 pt-4 dark:border-stone-800">
              <p className="text-sm font-medium text-stone-600 dark:text-stone-300">Subtotal</p>
              <p className="text-2xl font-semibold tracking-tight tabular-nums">
                {formatMoney(cart.subtotalMinor, cart.currency)}
              </p>
            </div>

            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <button type="button" onClick={() => void confirmOrder()} disabled={!canPlace} className={`${PRIMARY_BUTTON} flex-1`}>
                Place order
              </button>
              <button type="button" onClick={() => void cancelOrder()} disabled={!canClear} className={SECONDARY_BUTTON}>
                Start over
              </button>
            </div>
            <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
              Orders go to an in-memory POS stub in this demo. No payment is taken.
            </p>
          </section>

          <section aria-labelledby="menu-heading" className={`${CARD} p-5 sm:p-6`}>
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
        </div>
      </main>
    </div>
  );
}
