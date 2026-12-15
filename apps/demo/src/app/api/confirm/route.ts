import { NextResponse } from "next/server";
import { serializeTurn } from "@/lib/turn-json";
import { badRequest, mapError, readJsonObject, readSessionId } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const runtime = await getRuntime();
    const body = await readJsonObject(request);
    if (!body) return badRequest("Send a JSON body with sessionId.");
    const sessionId = readSessionId(body);
    if (!sessionId) return badRequest("The session id is missing.", "SESSION_REQUIRED");
    const result = await runtime.session.confirm(sessionId);
    return NextResponse.json(serializeTurn(result));
  } catch (error) {
    return mapError(error);
  }
}
