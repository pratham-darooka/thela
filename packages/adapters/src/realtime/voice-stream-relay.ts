import type {
  RealtimeTranscriptEvent,
  RealtimeTranscriptionSession,
  StreamingSpeechToText,
} from "@thela/core";
import { errorMessage, isRecord } from "../internal/http";

export const VOICE_STREAM_MAX_CHUNK_BYTES = 16_000;
export const VOICE_STREAM_MAX_PENDING_CHUNKS = 24;
export const VOICE_STREAM_MAX_PENDING_BYTES = 64_000;
export const VOICE_STREAM_MAX_KEYTERMS = 50;
export const VOICE_STREAM_MAX_KEYTERM_LENGTH = 64;

export const DEFAULT_VOICE_STREAM_TIMEOUTS = {
  /** Time allowed for the upstream provider socket to open. */
  openMs: 8_000,
  /** Close a stream that receives no audio while open. */
  idleMs: 20_000,
  /** Time allowed for the provider to finalize after a stop or session end. */
  drainMs: 2_500,
  /** Maximum audio time for one utterance before the relay asks the provider to finalize. */
  maxUtteranceMs: 30_000,
} as const;

export type VoiceStreamTimeouts = {
  openMs: number;
  idleMs: number;
  drainMs: number;
  maxUtteranceMs: number;
};

/**
 * Small socket seam shared by the local `ws` server and Vercel's `upgradeWebSocket`.
 * The relay never touches provider keys; it receives an already configured STT adapter.
 */
export type VoiceStreamTransport = {
  isOpen(): boolean;
  send(payload: string): void;
  close(code: number, reason: string): void;
  onMessage(handler: (data: Uint8Array, isBinary: boolean) => void): void;
  onClose(handler: () => void): void;
};

export type VoiceStreamServerMessage =
  | { type: "ready" }
  | { type: "partial"; text: string }
  | { type: "final"; text: string }
  | { type: "error"; code: string; message: string; fatal: boolean; retryAfterSeconds?: number };

export type VoiceStreamRefusal = {
  code: string;
  message: string;
  fatal: true;
  retryAfterSeconds?: number;
};

export type AttachVoiceStreamOptions = {
  transport: VoiceStreamTransport;
  stt: StreamingSpeechToText;
  keyterms?: readonly string[];
  languageCode?: string;
  prompt?: string;
  timeouts?: Partial<VoiceStreamTimeouts>;
  /** Server-side log sink. Messages never contains provider keys. */
  log?: (message: string) => void;
};

/** Keep only valid, distinct menu keyterms for the Sarvam connection query. */
export function cleanVoiceStreamKeyterms(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const term = entry.replace(/\s+/g, " ").trim();
    if (term.length === 0 || term.length > VOICE_STREAM_MAX_KEYTERM_LENGTH) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(term);
    if (cleaned.length >= VOICE_STREAM_MAX_KEYTERMS) break;
  }
  return cleaned;
}

/** Read the JSON-encoded keyterms query parameter. Invalid input becomes an empty list. */
export function parseVoiceStreamKeyterms(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    return cleanVoiceStreamKeyterms(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

/** Accept the browser socket, send one structured error, and close without opening any provider socket. */
export function refuseVoiceStream(transport: VoiceStreamTransport, refusal: VoiceStreamRefusal): void {
  if (!transport.isOpen()) {
    transport.close(1000, refusal.code.toLowerCase());
    return;
  }
  try {
    transport.send(JSON.stringify({ type: "error", ...refusal }));
  } catch {
    // The browser closed before it could read the refusal. Closing below finishes cleanup.
  }
  transport.close(1000, refusal.code.toLowerCase());
}

/**
 * Relay one browser utterance WebSocket to one provider streaming STT session.
 *
 * Browser to relay:
 * - binary frames: raw 16 kHz mono linear16 PCM, at most 16,000 bytes per frame
 * - text `{"type":"stop"}`: finalize buffered audio and wait for the final transcript
 *
 * Relay to browser:
 * - `ready`, `partial`, `final`, `error`. `final` is terminal and the relay closes with code 1000.
 */
export function attachVoiceStream(options: AttachVoiceStreamOptions): void {
  const { transport, stt } = options;
  const timeouts: VoiceStreamTimeouts = { ...DEFAULT_VOICE_STREAM_TIMEOUTS, ...options.timeouts };
  const log = options.log ?? ((message: string) => console.error(`[thela] ${message}`));
  const keyterms = cleanVoiceStreamKeyterms(options.keyterms ?? []);

  let ready = false;
  let finished = false;
  let clientGone = false;
  let cleaned = false;
  let endRequested = false;
  let upstreamEndSent = false;
  let upstream: RealtimeTranscriptionSession | null = null;
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let openTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let drainTimer: ReturnType<typeof setTimeout> | null = null;
  let maxTimer: ReturnType<typeof setTimeout> | null = null;

  function clearTimer(timer: ReturnType<typeof setTimeout> | null): null {
    if (timer !== null) clearTimeout(timer);
    return null;
  }

  function clearAllTimers(): void {
    openTimer = clearTimer(openTimer);
    idleTimer = clearTimer(idleTimer);
    drainTimer = clearTimer(drainTimer);
    maxTimer = clearTimer(maxTimer);
  }

  function safeSend(message: VoiceStreamServerMessage): void {
    if (finished || clientGone || !transport.isOpen()) return;
    try {
      transport.send(JSON.stringify(message));
    } catch (error) {
      log(`voice stream send failed: ${errorMessage(error)}`);
    }
  }

  function cleanup(): void {
    if (cleaned) return;
    cleaned = true;
    clearAllTimers();
    pending = [];
    pendingBytes = 0;
    const session = upstream;
    upstream = null;
    if (session) {
      try {
        session.close();
      } catch (error) {
        log(`voice stream upstream close failed: ${errorMessage(error)}`);
      }
    }
  }

  function finish(code: number, reason: string): void {
    if (finished || clientGone) return;
    finished = true;
    cleanup();
    if (transport.isOpen()) {
      try {
        transport.close(code, reason);
      } catch (error) {
        log(`voice stream close failed: ${errorMessage(error)}`);
      }
    }
  }

  function fail(code: string, message: string, detail: string): void {
    log(`voice stream failed (${code}): ${detail}`);
    safeSend({ type: "error", code, message, fatal: true });
    finish(1011, code.toLowerCase());
  }

  function bumpIdleTimer(): void {
    if (!ready) return;
    idleTimer = clearTimer(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (!finished && !clientGone) {
        log("voice stream idle timeout");
        finish(1008, "idle_timeout");
      }
    }, timeouts.idleMs);
  }

  function sendUpstreamEnd(): void {
    if (upstreamEndSent || finished || clientGone) return;
    const session = upstream;
    if (!session) return;
    upstreamEndSent = true;
    idleTimer = clearTimer(idleTimer);
    try {
      session.end();
    } catch (error) {
      log(`voice stream upstream end failed: ${errorMessage(error)}`);
      finish(1011, "end_failed");
      return;
    }
    if (drainTimer === null) {
      drainTimer = setTimeout(() => {
        drainTimer = null;
        if (!finished && !clientGone) {
          log("voice stream drain timeout");
          finish(1011, "drain_timeout");
        }
      }, timeouts.drainMs);
    }
  }

  function requestEnd(): void {
    if (endRequested || finished || clientGone) return;
    endRequested = true;
    idleTimer = clearTimer(idleTimer);
    if (ready) sendUpstreamEnd();
  }

  function deliverAudio(chunk: Uint8Array): void {
    if (!upstream || finished || clientGone) return;
    try {
      upstream.sendAudio(chunk);
    } catch (error) {
      log(`voice stream audio send failed: ${errorMessage(error)}`);
      finish(1011, "send_failed");
    }
  }

  function forwardAudio(chunk: Uint8Array): void {
    if (endRequested) return;
    deliverAudio(chunk);
  }

  function onUpstreamEvent(event: RealtimeTranscriptEvent): void {
    if (!ready || finished || clientGone) return;
    switch (event.type) {
      case "partial":
        safeSend({ type: "partial", text: event.text });
        break;
      case "final":
        safeSend({ type: "final", text: event.text });
        finish(1000, "final");
        break;
      case "error":
        if (event.fatal) {
          log(`voice stream provider error (${event.code})${event.detail ? `: ${event.detail}` : ""}`);
          safeSend({
            type: "error",
            code: "VOICE_STREAM_UNAVAILABLE",
            message: "Live transcription stopped. Please try again.",
            fatal: true,
          });
          finish(1011, "provider_error");
        } else {
          log(`voice stream provider warning (${event.code})${event.detail ? `: ${event.detail}` : ""}`);
        }
        break;
      case "closed":
        if (!finished && !clientGone) finish(1011, "upstream_closed");
        break;
      default:
        // Speech start and end signals are not needed by the browser, which has its own VAD.
        break;
    }
  }

  function handleClientData(data: Uint8Array, isBinary: boolean): void {
    if (finished || clientGone) return;
    if (!isBinary) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(new TextDecoder().decode(data)) as unknown;
      } catch {
        return;
      }
      if (isRecord(parsed) && parsed.type === "stop") requestEnd();
      return;
    }
    if (endRequested) return;
    if (data.byteLength === 0) return;
    if (data.byteLength % 2 !== 0 || data.byteLength > VOICE_STREAM_MAX_CHUNK_BYTES) {
      safeSend({
        type: "error",
        code: "INVALID_AUDIO_CHUNK",
        message: "An audio chunk was ignored.",
        fatal: false,
      });
      return;
    }
    const chunk = data.slice();
    if (!ready) {
      if (
        pending.length >= VOICE_STREAM_MAX_PENDING_CHUNKS ||
        pendingBytes + chunk.byteLength > VOICE_STREAM_MAX_PENDING_BYTES
      ) {
        fail("VOICE_STREAM_OVERLOADED", "Live transcription could not start in time.", "pending audio buffer overflow");
        return;
      }
      pending.push(chunk);
      pendingBytes += chunk.byteLength;
      return;
    }
    forwardAudio(chunk);
    bumpIdleTimer();
  }

  transport.onMessage((data, isBinary) => handleClientData(data, isBinary));
  transport.onClose(() => {
    if (clientGone) return;
    clientGone = true;
    finished = true;
    cleanup();
  });

  openTimer = setTimeout(() => {
    openTimer = null;
    if (!ready && !finished && !clientGone) {
      fail("VOICE_STREAM_TIMEOUT", "Live transcription took too long to start. Please try again.", "upstream open timeout");
    }
  }, timeouts.openMs);

  void (async () => {
    let session: RealtimeTranscriptionSession;
    try {
      session = await stt.open(
        {
          ...(options.languageCode ? { languageCode: options.languageCode } : {}),
          ...(keyterms.length > 0 ? { keyterms } : {}),
          ...(options.prompt ? { prompt: options.prompt } : {}),
        },
        onUpstreamEvent,
      );
    } catch (error) {
      if (!finished && !clientGone) {
        fail(
          "VOICE_STREAM_UNAVAILABLE",
          "Live transcription is not available. Please try again.",
          `upstream open failed: ${errorMessage(error)}`,
        );
      }
      return;
    }

    if (finished || clientGone) {
      try {
        session.close();
      } catch (error) {
        log(`voice stream late close failed: ${errorMessage(error)}`);
      }
      return;
    }

    upstream = session;
    ready = true;
    openTimer = clearTimer(openTimer);
    safeSend({ type: "ready" });

    const queued = pending;
    pending = [];
    pendingBytes = 0;
    // Queued chunks arrived before the stop signal, so deliver them even when endRequested is set.
    for (const chunk of queued) deliverAudio(chunk);

    if (endRequested) {
      sendUpstreamEnd();
    } else {
      bumpIdleTimer();
      maxTimer = setTimeout(() => {
        maxTimer = null;
        if (!finished && !clientGone) requestEnd();
      }, timeouts.maxUtteranceMs);
    }
  })();
}
