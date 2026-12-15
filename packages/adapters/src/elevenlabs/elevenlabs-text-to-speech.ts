import type { SpeechOutput, TextToSpeech } from "@voice-kiosk/core";
import { ProviderError } from "@voice-kiosk/core";
import { errorMessage, providerMessage, type FetchLike } from "../internal/http";

export type ElevenLabsTextToSpeechConfig = {
  apiKey: string;
  voiceId: string;
  modelId?: string;
  outputFormat?: string;
  baseUrl?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

function mimeTypeFor(format: string): string {
  if (format.startsWith("mp3")) return "audio/mpeg";
  if (format.startsWith("opus")) return "audio/ogg";
  if (format.startsWith("wav") || format.startsWith("pcm")) return "audio/wav";
  return "application/octet-stream";
}

/**
 * ElevenLabs text-to-speech over `POST /v1/text-to-speech/{voice_id}`.
 * Docs: https://elevenlabs.io/docs/api-reference/text-to-speech/convert
 */
export class ElevenLabsTextToSpeech implements TextToSpeech {
  private readonly apiKey: string;
  private readonly voiceId: string;
  private readonly modelId: string;
  private readonly outputFormat: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(config: ElevenLabsTextToSpeechConfig) {
    this.apiKey = config.apiKey;
    this.voiceId = config.voiceId;
    this.modelId = config.modelId ?? "eleven_multilingual_v2";
    this.outputFormat = config.outputFormat ?? "mp3_44100_128";
    this.baseUrl = (config.baseUrl ?? "https://api.elevenlabs.io").replace(/\/+$/, "");
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 20_000;
  }

  async synthesize(text: string): Promise<SpeechOutput> {
    const url = `${this.baseUrl}/v1/text-to-speech/${encodeURIComponent(this.voiceId)}?output_format=${encodeURIComponent(this.outputFormat)}`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        headers: { "xi-api-key": this.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ text, model_id: this.modelId }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new ProviderError("elevenlabs", `request failed: ${errorMessage(error)}`);
    }

    if (!response.ok) {
      const raw = await response.text();
      throw new ProviderError("elevenlabs", `HTTP ${response.status}: ${providerMessage(raw)}`, response.status);
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0) throw new ProviderError("elevenlabs", "response has no audio");
    return { bytes, mimeType: mimeTypeFor(this.outputFormat) };
  }
}
