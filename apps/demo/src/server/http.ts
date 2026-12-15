import {
  AdapterNotConfiguredError,
  MenuNotFoundError,
  MenuValidationError,
  ModelOutputError,
  ProviderError,
  SessionNotFoundError,
} from "@voice-kiosk/core";
import { NextResponse } from "next/server";

export function jsonError(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

export function badRequest(message: string, code = "BAD_REQUEST"): NextResponse {
  return jsonError(400, code, message);
}

/** Map an error to a user-safe HTTP response. Details stay in the server log. */
export function mapError(error: unknown): NextResponse {
  if (error instanceof SessionNotFoundError) {
    return jsonError(404, "SESSION_NOT_FOUND", "Your session expired. Reload the page to start a new order.");
  }
  if (error instanceof AdapterNotConfiguredError) {
    return jsonError(503, "VOICE_NOT_CONFIGURED", "Voice input is not configured. Please type your order.");
  }
  if (error instanceof ProviderError) {
    console.error(`[voice-kiosk] provider failure (${error.provider}): ${error.message}`);
    return jsonError(502, "PROVIDER_UNAVAILABLE", "A speech or model service did not respond. Please try again.");
  }
  if (error instanceof ModelOutputError) {
    console.error(`[voice-kiosk] model output failure (${error.provider}): ${error.message}`);
    return jsonError(502, "MODEL_OUTPUT", "Sorry, I could not read that. Please try again.");
  }
  if (error instanceof MenuNotFoundError) {
    console.error(`[voice-kiosk] menu not found: ${error.menuId}`);
    return jsonError(404, "MENU_NOT_FOUND", "The menu is not available.");
  }
  if (error instanceof MenuValidationError) {
    console.error(`[voice-kiosk] menu validation failure: ${error.message}`);
    return jsonError(500, "MENU_INVALID", "The menu could not be loaded.");
  }
  console.error("[voice-kiosk] unexpected error", error);
  return jsonError(500, "INTERNAL", "Something went wrong. Please try again.");
}

/** Read a JSON object body. Returns null when the body is not a valid JSON object. */
export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    if (typeof body === "object" && body !== null && !Array.isArray(body)) return body as Record<string, unknown>;
    return null;
  } catch {
    return null;
  }
}

export function readSessionId(body: Record<string, unknown>): string | null {
  return typeof body.sessionId === "string" && body.sessionId.length > 0 && body.sessionId.length <= 100
    ? body.sessionId
    : null;
}
