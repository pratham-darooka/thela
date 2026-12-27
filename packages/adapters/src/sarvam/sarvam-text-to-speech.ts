import type { SpeechOutput, TextToSpeech } from "@thela/core";
import { ProviderError } from "@thela/core";
import { errorMessage, isRecord, providerMessage, type FetchLike } from "../internal/http";

export type SarvamTextToSpeechConfig = {
  apiKey: string;
  model?: string;
  speaker?: string;
  languageCode?: string;
  outputCodec?: "wav" | "mp3";
  baseUrl?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

const DEFAULT_MODEL = "bulbul:v4-flash";
const DEFAULT_SPEAKER = "shubh_enhi_ads";
const DEFAULT_V3_SPEAKER = "shubh";
const MAX_TEXT_CHARS = 2500;

function defaultSpeaker(model: string): string {
  return model === "bulbul:v3" ? DEFAULT_V3_SPEAKER : DEFAULT_SPEAKER;
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function mimeTypeFor(codec: "wav" | "mp3"): string {
  return codec === "mp3" ? "audio/mpeg" : "audio/wav";
}

/**
 * Sarvam text-to-speech over `POST /text-to-speech` (Bulbul).
 * Docs: https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/rest-api
 * Speaker names belong to the model. V4 Flash and v3 do not share them.
 */
export class SarvamTextToSpeech implements TextToSpeech {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly speaker: string;
  private readonly languageCode: string;
  private readonly outputCodec: "wav" | "mp3";
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(config: SarvamTextToSpeechConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? DEFAULT_MODEL;
    this.speaker = config.speaker ?? defaultSpeaker(this.model);
    this.languageCode = config.languageCode ?? "en-IN";
    this.outputCodec = config.outputCodec ?? "wav";
    this.baseUrl = (config.baseUrl ?? "https://api.sarvam.ai").replace(/\/+$/, "");
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 20_000;
  }

  async synthesize(text: string): Promise<SpeechOutput> {
    const trimmed = text.trim();
    if (trimmed.length === 0) throw new ProviderError("sarvam", "text is empty");
    if (trimmed.length > MAX_TEXT_CHARS) {
      throw new ProviderError("sarvam", `text exceeds ${MAX_TEXT_CHARS} characters`);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/text-to-speech`, {
        method: "POST",
        headers: { "api-subscription-key": this.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          text: trimmed,
          language_code: this.languageCode,
          model: this.model,
          speaker: this.speaker,
          output_audio_codec: this.outputCodec,
        }),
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
    const first = isRecord(body) && Array.isArray(body.audios) ? body.audios[0] : undefined;
    if (typeof first !== "string" || first.length === 0) {
      throw new ProviderError("sarvam", "response has no audio");
    }

    let bytes: Uint8Array;
    try {
      bytes = decodeBase64(first);
    } catch {
      throw new ProviderError("sarvam", "response audio is not valid base64");
    }
    if (bytes.byteLength === 0) throw new ProviderError("sarvam", "response has no audio");
    return { bytes, mimeType: mimeTypeFor(this.outputCodec) };
  }
}
