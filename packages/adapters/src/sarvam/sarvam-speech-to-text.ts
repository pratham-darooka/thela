import type { AudioInput, SpeechToText, TranscriptResult } from "@voice-kiosk/core";
import { ProviderError } from "@voice-kiosk/core";
import { errorMessage, isRecord, providerMessage, type FetchLike } from "../internal/http";

/** Sarvam rejects MIME parameters such as `;codecs=opus`. Keep only the bare type. */
function normalizeMimeType(mimeType: string): string {
  const bare = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  return bare.length > 0 ? bare : "application/octet-stream";
}

export type SarvamSpeechToTextConfig = {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

/**
 * Sarvam speech-to-text over `POST /speech-to-text`.
 * Docs: https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/rest-api
 */
export class SarvamSpeechToText implements SpeechToText {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(config: SarvamSpeechToTextConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? "saaras:v4";
    this.baseUrl = (config.baseUrl ?? "https://api.sarvam.ai").replace(/\/+$/, "");
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 30_000;
  }

  async transcribe(audio: AudioInput): Promise<TranscriptResult> {
    const bytes = new Uint8Array(audio.bytes.byteLength);
    bytes.set(audio.bytes);
    const form = new FormData();
    form.append("file", new Blob([bytes.buffer], { type: normalizeMimeType(audio.mimeType) }), audio.fileName || "clip.webm");
    form.append("model", this.model);
    form.append("mode", "transcribe");

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/speech-to-text`, {
        method: "POST",
        headers: { "api-subscription-key": this.apiKey },
        body: form,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new ProviderError("sarvam", `request failed: ${errorMessage(error)}`);
    }

    const raw = await response.text();
    if (!response.ok) {
      throw new ProviderError("sarvam", `HTTP ${response.status}: ${providerMessage(raw)}`, response.status);
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new ProviderError("sarvam", "response is not JSON");
    }
    if (!isRecord(body) || typeof body.transcript !== "string") {
      throw new ProviderError("sarvam", "response has no transcript");
    }
    const languageCode = typeof body.language_code === "string" ? body.language_code : null;
    return { text: body.transcript.trim(), languageCode };
  }
}
