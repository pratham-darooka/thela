import {
  AdapterNotConfiguredError,
  MenuNotFoundError,
  MenuValidationError,
  ModelOutputError,
  ProviderError,
  SessionNotFoundError,
} from "@thela/core";
import { NextResponse } from "next/server";

export function jsonError(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

export function badRequest(message: string, code = "BAD_REQUEST"): NextResponse {
  return jsonError(400, code, message);
}

/** Check an error class by name when a server bundle holds more than one copy of core. */
export function isErrorNamed(error: unknown, name: string): error is Error {
  return error instanceof Error && error.name === name;
}

/** Map an error to a user-safe HTTP response. Details stay in the server log. */
export function mapError(error: unknown): NextResponse {
  if (error instanceof SessionNotFoundError || isErrorNamed(error, "SessionNotFoundError")) {
    return jsonError(404, "SESSION_NOT_FOUND", "Your session expired. Reload the page to start a new order.");
  }
  if (error instanceof AdapterNotConfiguredError || isErrorNamed(error, "AdapterNotConfiguredError")) {
    return jsonError(503, "VOICE_NOT_CONFIGURED", "Voice input is not configured. Please type your order.");
  }
  if (error instanceof ProviderError || isErrorNamed(error, "ProviderError")) {
    const provider = (error as Partial<ProviderError>).provider ?? "unknown";
    console.error(`[thela] provider failure (${provider}): ${error.message}`);
    return jsonError(502, "PROVIDER_UNAVAILABLE", "A speech or model service did not respond. Please try again.");
  }
  if (error instanceof ModelOutputError || isErrorNamed(error, "ModelOutputError")) {
    const provider = (error as Partial<ModelOutputError>).provider ?? "unknown";
    console.error(`[thela] model output failure (${provider}): ${error.message}`);
    return jsonError(502, "MODEL_OUTPUT", "Sorry, I could not read that. Please try again.");
  }
  if (error instanceof MenuNotFoundError || isErrorNamed(error, "MenuNotFoundError")) {
    const menuId = (error as Partial<MenuNotFoundError>).menuId ?? "unknown";
    console.error(`[thela] menu not found: ${menuId}`);
    return jsonError(404, "MENU_NOT_FOUND", "The menu is not available.");
  }
  if (error instanceof MenuValidationError || isErrorNamed(error, "MenuValidationError")) {
    console.error(`[thela] menu validation failure: ${error.message}`);
    return jsonError(500, "MENU_INVALID", "The menu could not be loaded.");
  }
  console.error("[thela] unexpected error", error);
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
