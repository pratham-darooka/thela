import type {
  RealtimeTranscriptEvent,
  RealtimeTranscriptionRequest,
  RealtimeTranscriptionSession,
  StreamingSpeechToText,
} from "@thela/core";
import { ProviderError } from "@thela/core";
import { SarvamAIClient } from "sarvamai";
import { errorMessage, isRecord } from "../internal/http";

/**
 * Language codes accepted by Sarvam Realtime Streaming (`GET /speech-to-text-realtime/ws`).
 * Odia is `or-IN` here. The legacy endpoints use `od-IN` instead.
 * Docs: https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/realtime-streaming
 */
export const SARVAM_REALTIME_LANGUAGE_CODES = [
  "auto",
  "en-IN",
  "hi-IN",
  "bn-IN",
  "kn-IN",
  "ml-IN",
  "mr-IN",
  "or-IN",
  "pa-IN",
  "ta-IN",
  "te-IN",
  "gu-IN",
  "as-IN",
  "ur-IN",
  "ne-IN",
  "kok-IN",
  "ks-IN",
  "sd-IN",
  "sa-IN",
  "sat-IN",
  "mni-IN",
  "brx-IN",
  "mai-IN",
  "doi-IN",
] as const;

export type SarvamRealtimeLanguageCode = (typeof SARVAM_REALTIME_LANGUAGE_CODES)[number];
export type SarvamRealtimeModel = "saaras:v4" | "saaras:v3-realtime";

export const MAX_SARVAM_KEYTERMS = 50;
export const MAX_SARVAM_KEYTERM_LENGTH = 64;
/** `stream_type=fast` rejects audio frames above 16,000 bytes. */
export const MAX_SARVAM_AUDIO_CHUNK_BYTES = 16_000;

/** Connection arguments passed to the official SDK. Look up every field in the API reference. */
export type SarvamRealtimeConnectArgs = {
  language_code: SarvamRealtimeLanguageCode;
  model: SarvamRealtimeModel;
  stream_type: "fast" | "balanced";
  mode: "transcribe";
  encoding: "linear16";
  sample_rate: "16000";
  endpointing: "vad";
  threshold: string;
  prefix_padding_ms: string;
  silence_duration_ms: string;
  min_speech_duration_ms: string;
  keyterms?: string;
  prompt?: string;
  "Api-Subscription-Key": string;
  reconnectAttempts: 0;
  connectionTimeoutInSeconds: number;
  shouldReconnect: () => false;
};

export type SarvamRealtimeCloseEvent = {
  code?: number;
  reason?: unknown;
};

/** The subset of the official SDK socket that this adapter uses. */
export type SarvamRealtimeSocket = {
  on(event: "open", handler: () => void): void;
  on(event: "message", handler: (message: unknown) => void): void;
  on(event: "close", handler: (event: SarvamRealtimeCloseEvent) => void): void;
  on(event: "error", handler: (error: Error) => void): void;
  waitForOpen(): Promise<unknown>;
  sendRealtimeAudioInput(message: { event: "audio_input"; audio: string }): void;
  sendRealtimeEnd(message: { event: "end" }): void;
  close(): void;
};

export type SarvamRealtimeClientFactory = (apiKey: string) => {
  connect(args: SarvamRealtimeConnectArgs): Promise<SarvamRealtimeSocket>;
};

export type SarvamRealtimeSpeechToTextConfig = {
  apiKey: string;
  model?: string;
  languageCode?: string;
  streamType?: "fast" | "balanced";
  silenceDurationMs?: number;
  threshold?: number;
  minSpeechDurationMs?: number;
  prefixPaddingMs?: number;
  connectionTimeoutMs?: number;
  /** Test seam. Production uses the official `sarvamai` SDK client. */
  clientFactory?: SarvamRealtimeClientFactory;
};

const defaultClientFactory: SarvamRealtimeClientFactory = (apiKey) => {
  const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });
  return {
    connect: (args) =>
      client.speechToTextRealtimeStreaming.connect(
        args as unknown as Parameters<typeof client.speechToTextRealtimeStreaming.connect>[0],
      ) as unknown as Promise<SarvamRealtimeSocket>,
  };
};

function isRealtimeModel(value: string): value is SarvamRealtimeModel {
  return value === "saaras:v4" || value === "saaras:v3-realtime";
}

function isRealtimeLanguage(value: string): value is SarvamRealtimeLanguageCode {
  return (SARVAM_REALTIME_LANGUAGE_CODES as readonly string[]).includes(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function redact(text: string, secret: string): string {
  if (secret.length === 0) return text;
  return text.split(secret).join("[redacted]");
}

function friendlyRealtimeError(code: string): string {
  switch (code) {
    case "invalid_subscription_key":
      return "Live transcription is not configured correctly.";
    case "invalid_request":
    case "invalid_model":
      return "Live transcription is not available right now.";
    case "inactivity_timeout":
      return "Live transcription timed out.";
    case "chunk_too_large":
      return "The audio chunk was too large.";
    default:
      return "Live transcription stopped unexpectedly.";
  }
}

/** Keep only valid, distinct keyterms. Sarvam accepts up to 50 terms of at most 64 characters. */
export function cleanSarvamKeyterms(terms: readonly string[] | undefined): string[] {
  if (!terms) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of terms) {
    if (typeof raw !== "string") continue;
    const term = raw.replace(/\s+/g, " ").trim();
    if (term.length === 0 || term.length > MAX_SARVAM_KEYTERM_LENGTH) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(term);
    if (cleaned.length >= MAX_SARVAM_KEYTERMS) break;
  }
  return cleaned;
}

function closeReasonText(reason: unknown): string {
  if (typeof reason === "string") return reason;
  if (reason instanceof Uint8Array) return Buffer.from(reason).toString("utf8");
  return "";
}

/**
 * Sarvam Realtime Streaming speech-to-text with partial transcripts.
 * Uses the official `sarvamai` SDK. One instance opens one utterance-level WebSocket per call.
 */
export class SarvamRealtimeSpeechToText implements StreamingSpeechToText {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly languageCode: string;
  private readonly streamType: "fast" | "balanced";
  private readonly silenceDurationMs: number;
  private readonly threshold: number;
  private readonly minSpeechDurationMs: number;
  private readonly prefixPaddingMs: number;
  private readonly connectionTimeoutMs: number;
  private readonly clientFactory: SarvamRealtimeClientFactory;

  constructor(config: SarvamRealtimeSpeechToTextConfig) {
    if (config.apiKey.trim().length === 0) {
      throw new ProviderError("sarvam", "realtime speech to text needs an API key");
    }
    this.apiKey = config.apiKey;
    this.model = config.model ?? "saaras:v4";
    this.languageCode = config.languageCode ?? "auto";
    this.streamType = config.streamType ?? "fast";
    this.silenceDurationMs = Math.max(0, Math.round(config.silenceDurationMs ?? 800));
    this.threshold = clamp(config.threshold ?? 0.3, 0, 1);
    this.minSpeechDurationMs = Math.max(0, Math.round(config.minSpeechDurationMs ?? 200));
    this.prefixPaddingMs = Math.max(0, Math.round(config.prefixPaddingMs ?? 300));
    this.connectionTimeoutMs = Math.max(1_000, Math.round(config.connectionTimeoutMs ?? 6_000));
    this.clientFactory = config.clientFactory ?? defaultClientFactory;
  }

  async open(
    request: RealtimeTranscriptionRequest,
    onEvent: (event: RealtimeTranscriptEvent) => void,
  ): Promise<RealtimeTranscriptionSession> {
    const model = this.model;
    if (!isRealtimeModel(model)) {
      throw new ProviderError(
        "sarvam",
        `realtime streaming needs model saaras:v4 or saaras:v3-realtime, got "${model}"`,
      );
    }
    const languageCode = (request.languageCode ?? this.languageCode).trim() || "auto";
    if (!isRealtimeLanguage(languageCode)) {
      throw new ProviderError("sarvam", `realtime streaming does not support language "${languageCode}"`);
    }

    const keyterms = model === "saaras:v4" ? cleanSarvamKeyterms(request.keyterms) : [];
    const prompt = request.prompt?.trim();
    const args: SarvamRealtimeConnectArgs = {
      language_code: languageCode,
      model,
      stream_type: this.streamType,
      mode: "transcribe",
      encoding: "linear16",
      sample_rate: "16000",
      endpointing: "vad",
      threshold: String(this.threshold),
      prefix_padding_ms: String(this.prefixPaddingMs),
      silence_duration_ms: String(this.silenceDurationMs),
      min_speech_duration_ms: String(this.minSpeechDurationMs),
      ...(keyterms.length > 0 ? { keyterms: JSON.stringify(keyterms) } : {}),
      ...(prompt && prompt.length > 0 ? { prompt: prompt.slice(0, 500) } : {}),
      "Api-Subscription-Key": this.apiKey,
      reconnectAttempts: 0,
      connectionTimeoutInSeconds: Math.max(1, Math.ceil(this.connectionTimeoutMs / 1000)),
      shouldReconnect: () => false,
    };

    let socket: SarvamRealtimeSocket;
    try {
      socket = await this.clientFactory(this.apiKey).connect(args);
    } catch (error) {
      throw new ProviderError("sarvam", `realtime connect failed: ${redact(errorMessage(error), this.apiKey).slice(0, 300)}`);
    }

    let opened = false;
    let closed = false;
    let endSent = false;
    const secret = this.apiKey;

    const emit = (event: RealtimeTranscriptEvent): void => {
      if (opened && !closed) onEvent(event);
    };

    socket.on("message", (message) => {
      if (!opened || closed || !isRecord(message) || typeof message.event !== "string") return;
      const utteranceIndex = typeof message.utterance_idx === "number" ? message.utterance_idx : 0;
      const language = typeof message.language === "string" ? message.language : null;

      switch (message.event) {
        case "transcript.partial":
          if (typeof message.text === "string") {
            emit({ type: "partial", utteranceIndex, text: message.text, languageCode: language });
          }
          break;
        case "transcript.final":
          if (typeof message.text === "string") {
            emit({ type: "final", utteranceIndex, text: message.text, languageCode: language });
          }
          break;
        case "vad.speech_start":
          emit({ type: "speech_start", utteranceIndex });
          break;
        case "vad.speech_end":
          emit({ type: "speech_end", utteranceIndex });
          break;
        case "error": {
          const code = typeof message.code === "string" ? message.code : "sarvam_error";
          const detail = typeof message.message === "string" ? redact(message.message, this.apiKey).slice(0, 300) : undefined;
          emit({
            type: "error",
            code,
            message: friendlyRealtimeError(code),
            fatal: message.is_fatal === true,
            ...(detail ? { detail } : {}),
          });
          break;
        }
        case "session.end":
          if (!closed) {
            closed = true;
            try {
              socket.close();
            } catch {
              // The socket is already closed. Nothing to clean up.
            }
            onEvent({ type: "closed", code: 1000, reason: "session_end" });
          }
          break;
        default:
          break;
      }
    });

    socket.on("close", (event) => {
      if (closed) return;
      closed = true;
      const code = typeof event?.code === "number" ? event.code : null;
      const reason = closeReasonText(event?.reason);
      onEvent({
        type: "closed",
        code,
        reason: reason.length > 0 ? redact(reason, this.apiKey).slice(0, 200) : null,
      });
    });

    socket.on("error", () => {
      // Connection errors reject waitForOpen. After open, ws errors are followed by close.
    });

    try {
      await socket.waitForOpen();
    } catch (error) {
      closed = true;
      try {
        socket.close();
      } catch {
        // The socket never opened. Nothing to close.
      }
      throw new ProviderError(
        "sarvam",
        `realtime connect failed: ${redact(errorMessage(error), this.apiKey).slice(0, 300)}`,
      );
    }
    if (closed) {
      throw new ProviderError("sarvam", "realtime connection closed during setup");
    }
    opened = true;

    return {
      sendAudio(chunk: Uint8Array): void {
        if (closed || endSent) return;
        if (!(chunk instanceof Uint8Array) || chunk.byteLength === 0) return;
        if (chunk.byteLength > MAX_SARVAM_AUDIO_CHUNK_BYTES) {
          throw new ProviderError("sarvam", `audio chunk exceeds ${MAX_SARVAM_AUDIO_CHUNK_BYTES} bytes`);
        }
        const audio = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength).toString("base64");
        try {
          socket.sendRealtimeAudioInput({ event: "audio_input", audio });
        } catch (error) {
          throw new ProviderError(
            "sarvam",
            `realtime send failed: ${redact(errorMessage(error), secret).slice(0, 300)}`,
          );
        }
      },
      end(): void {
        if (closed || endSent) return;
        endSent = true;
        try {
          socket.sendRealtimeEnd({ event: "end" });
        } catch (error) {
          throw new ProviderError(
            "sarvam",
            `realtime end failed: ${redact(errorMessage(error), secret).slice(0, 300)}`,
          );
        }
      },
      close(): void {
        if (closed) return;
        try {
          socket.close();
        } catch {
          closed = true;
        }
      },
    };
  }
}
