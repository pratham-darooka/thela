import { MAX_TEXT_LENGTH } from "@thela/core";
import { NextResponse } from "next/server";
import { badRequest, mapError, readJsonObject, readSessionId } from "@/server/http";
import { getRuntime } from "@/server/runtime";

/**
 * Dry-run a partial voice transcript against the current draft.
 * It never saves the draft, places an order, or speaks a reply. The final transcript always
 * goes through /api/turn, which is the only authoritative voice mutation.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const runtime = await getRuntime();
    const body = await readJsonObject(request);
    if (!body) return badRequest("Send a JSON body with sessionId and text.");
    const sessionId = readSessionId(body);
    if (!sessionId) return badRequest("The session id is missing.", "SESSION_REQUIRED");
    if (typeof body.text !== "string") return badRequest("The text field must be a string.", "TEXT_REQUIRED");
    if (body.text.length > MAX_TEXT_LENGTH) {
      return badRequest(`Keep voice phrases under ${MAX_TEXT_LENGTH} characters.`, "TEXT_TOO_LONG");
    }
    const result = await runtime.session.previewText(sessionId, body.text);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return mapError(error);
  }
}
