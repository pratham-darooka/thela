import { MAX_ORDER_TEXT_LENGTH } from "@voice-kiosk/core";
import { NextResponse } from "next/server";
import { serializeTurn } from "@/lib/turn-json";
import { badRequest, mapError, readJsonObject, readSessionId } from "@/server/http";
import { getRuntime } from "@/server/runtime";

/**
 * Read the full order pad text as one complete order and replace the draft with it.
 * An empty text clears the draft. Typed and edited pad text uses this route, not the intent router.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const runtime = await getRuntime();
    const body = await readJsonObject(request);
    if (!body) return badRequest("Send a JSON body with sessionId and text.");
    const sessionId = readSessionId(body);
    if (!sessionId) return badRequest("The session id is missing.", "SESSION_REQUIRED");
    if (typeof body.text !== "string") return badRequest("The text field must be a string.", "TEXT_REQUIRED");
    if (body.text.length > MAX_ORDER_TEXT_LENGTH) {
      return badRequest(`That order text is too long. Keep it under ${MAX_ORDER_TEXT_LENGTH} characters.`, "TEXT_TOO_LONG");
    }
    const result = await runtime.session.composeText(sessionId, body.text);
    return NextResponse.json(serializeTurn(result));
  } catch (error) {
    return mapError(error);
  }
}
