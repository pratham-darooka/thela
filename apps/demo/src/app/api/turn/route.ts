import { NextResponse } from "next/server";
import { serializeTurn } from "@/lib/turn-json";
import { badRequest, mapError, readJsonObject, readSessionId } from "@/server/http";
import { getRuntime } from "@/server/runtime";
import { consumeVoiceQuota } from "@/server/voice-rate-limit";

const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const MAX_TEXT_CHARS = 1000;

function formatWait(seconds: number): string {
  if (seconds >= 3600) {
    const hours = Math.ceil(seconds / 3600);
    return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  }
  if (seconds >= 60) {
    const minutes = Math.ceil(seconds / 60);
    return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  }
  return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const runtime = await getRuntime();
    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.toLowerCase().startsWith("multipart/form-data")) {
      const quota = await consumeVoiceQuota(request);
      if (!quota.allowed) {
        return NextResponse.json(
          {
            error: {
              code: "VOICE_RATE_LIMITED",
              message: `Voice demo limit reached. Type your order, or try again in ${formatWait(quota.retryAfterSeconds)}.`,
            },
          },
          {
            status: 429,
            headers: {
              "Retry-After": String(quota.retryAfterSeconds),
              "RateLimit-Limit": String(quota.limit),
              "RateLimit-Remaining": "0",
              "RateLimit-Reset": String(quota.retryAfterSeconds),
              "Cache-Control": "no-store",
            },
          },
        );
      }
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        return badRequest("The audio upload could not be read. Please record again.", "INVALID_FORM");
      }
      const sessionId = form.get("sessionId");
      if (typeof sessionId !== "string" || sessionId.length === 0) {
        return badRequest("The session id is missing.", "SESSION_REQUIRED");
      }
      const audio = form.get("audio");
      if (!(audio instanceof File)) {
        return badRequest("No audio was sent. Please record again.", "AUDIO_REQUIRED");
      }
      if (audio.size === 0) {
        return badRequest("The recording is empty. Please record again.", "AUDIO_EMPTY");
      }
      if (audio.size > MAX_AUDIO_BYTES) {
        return badRequest("That recording is too long. Keep it under 30 seconds.", "AUDIO_TOO_LARGE");
      }
      const result = await runtime.session.submitAudio(sessionId, {
        bytes: new Uint8Array(await audio.arrayBuffer()),
        mimeType: audio.type || "audio/webm",
        fileName: audio.name || "clip.webm",
      });
      return NextResponse.json(serializeTurn(result));
    }

    const body = await readJsonObject(request);
    if (!body) return badRequest("Send a JSON body with sessionId and text.");
    const sessionId = readSessionId(body);
    if (!sessionId) return badRequest("The session id is missing.", "SESSION_REQUIRED");
    if (typeof body.text !== "string") return badRequest("The text field must be a string.", "TEXT_REQUIRED");
    if (body.text.length > MAX_TEXT_CHARS) {
      return badRequest("That message is too long. Keep it under 1000 characters.", "TEXT_TOO_LONG");
    }
    const result = await runtime.session.submitText(sessionId, body.text);
    return NextResponse.json(serializeTurn(result));
  } catch (error) {
    return mapError(error);
  }
}
