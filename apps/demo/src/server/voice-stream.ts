import type { IncomingMessage } from "node:http";
import { SarvamRealtimeSpeechToText, type VoiceStreamTransport } from "@thela/adapters";
import type { RawData, WebSocket } from "ws";

const WS_CONNECTING = 0;
const WS_OPEN = 1;

/** Build the realtime speech adapter from the same SARVAM_API_KEY that enables voice input. */
export function createRealtimeSpeechToTextFromEnv(
  env: Record<string, string | undefined> = process.env,
): SarvamRealtimeSpeechToText | undefined {
  const apiKey = env.SARVAM_API_KEY?.trim();
  if (!apiKey) return undefined;
  return new SarvamRealtimeSpeechToText({
    apiKey,
    ...(env.SARVAM_STT_MODEL ? { model: env.SARVAM_STT_MODEL } : {}),
    ...(env.SARVAM_STT_LANGUAGE ? { languageCode: env.SARVAM_STT_LANGUAGE } : {}),
  });
}

function rawDataToBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) {
    const total = data.reduce((sum, part) => sum + part.byteLength, 0);
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const part of data) {
      merged.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), offset);
      offset += part.byteLength;
    }
    return merged;
  }
  if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
}

/** Adapt a `ws` WebSocket (local server or Vercel upgradeWebSocket) to the relay seam. */
export function webSocketTransport(ws: WebSocket): VoiceStreamTransport {
  return {
    isOpen: () => ws.readyState === WS_OPEN,
    send(payload: string): void {
      if (ws.readyState === WS_OPEN) ws.send(payload);
    },
    close(code: number, reason: string): void {
      if (ws.readyState !== WS_OPEN && ws.readyState !== WS_CONNECTING) return;
      try {
        ws.close(code, reason);
      } catch {
        // The socket closed between the state check and close.
      }
    },
    onMessage(handler: (data: Uint8Array, isBinary: boolean) => void): void {
      ws.on("message", (data, isBinary) => handler(rawDataToBytes(data), isBinary));
    },
    onClose(handler: () => void): void {
      ws.on("close", () => handler());
      ws.on("error", () => handler());
    },
  };
}

/** Build a Fetch Request for quota checks from the local Node upgrade request. */
export function incomingMessageToRequest(req: IncomingMessage): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(name, value);
    else if (Array.isArray(value)) headers.set(name, value.join(", "));
  }
  const host = headers.get("host") ?? "localhost";
  return new Request(`http://${host}${req.url ?? "/api/voice/stream"}`, { headers });
}
