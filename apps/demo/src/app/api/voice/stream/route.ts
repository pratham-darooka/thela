import { attachVoiceStream, parseVoiceStreamKeyterms, refuseVoiceStream } from "@thela/adapters";
import { upgradeWebSocket } from "@vercel/functions";
import { connection } from "next/server";
import { jsonError, mapError } from "@/server/http";
import { getRuntime } from "@/server/runtime";
import { consumeVoiceQuota, voiceRateLimitMessage } from "@/server/voice-rate-limit";
import { webSocketTransport } from "@/server/voice-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Live speech-to-text relay on Vercel. `upgradeWebSocket` only runs on Vercel; local `npm run dev`
 * and `npm run start` upgrade this same path in `apps/demo/server.ts`.
 */
export async function GET(request: Request): Promise<Response> {
  try {
    await connection();
    if (process.env.VERCEL !== "1") {
      return jsonError(426, "UPGRADE_REQUIRED", "Open this route with a WebSocket upgrade.");
    }
    const runtime = await getRuntime();
    const stt = runtime.realtimeSpeechToText;
    if (!runtime.providers.streamingSpeechInput || !stt) {
      return jsonError(503, "VOICE_NOT_CONFIGURED", "Live voice input is not configured. Please type your order.");
    }
    const keyterms = parseVoiceStreamKeyterms(new URL(request.url).searchParams.get("keyterms"));
    const quota = await consumeVoiceQuota(request);
    try {
      return await upgradeWebSocket(
        (ws) => {
          const transport = webSocketTransport(ws);
          if (!quota.allowed) {
            refuseVoiceStream(transport, {
              code: "VOICE_RATE_LIMITED",
              message: voiceRateLimitMessage(quota.retryAfterSeconds),
              fatal: true,
              retryAfterSeconds: quota.retryAfterSeconds,
            });
            return;
          }
          attachVoiceStream({ transport, stt, keyterms });
        },
        { maxPayload: 64 * 1024 },
      );
    } catch (error) {
      // A plain HTTP GET has no upgrade context. Tell the caller how to use this route.
      if (error instanceof Error && error.message.includes("upgradeWebSocket is not available")) {
        return jsonError(426, "UPGRADE_REQUIRED", "Open this route with a WebSocket upgrade.");
      }
      throw error;
    }
  } catch (error) {
    return mapError(error);
  }
}
