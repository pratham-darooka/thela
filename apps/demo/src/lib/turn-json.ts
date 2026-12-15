import type { CartView, Intent, TokenUsage, TurnResult, TurnStatus, TurnTimings } from "@voice-kiosk/core";

export type TurnAudioJson = {
  base64: string;
  mimeType: string;
};

export type TurnJson = {
  sessionId: string;
  transcript: string;
  intent: Intent;
  status: TurnStatus;
  cart: CartView;
  replyText: string;
  replyAudio?: TurnAudioJson;
  order?: { externalId: string; totalMinor: number; currency: string };
  timingsMs: TurnTimings;
  usage: TokenUsage;
  warnings: string[];
};

export type SessionJson = {
  sessionId: string;
  menuId: string;
  cart: CartView;
};

export type ApiErrorJson = {
  error: {
    code: string;
    message: string;
  };
};

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Convert audio bytes to base64 so the turn result fits in JSON. */
export function serializeTurn(result: TurnResult): TurnJson {
  const json: TurnJson = {
    sessionId: result.sessionId,
    transcript: result.transcript,
    intent: result.intent,
    status: result.status,
    cart: result.cart,
    replyText: result.replyText,
    timingsMs: result.timingsMs,
    usage: result.usage,
    warnings: result.warnings,
  };
  if (result.replyAudio) {
    json.replyAudio = { base64: encodeBase64(result.replyAudio.bytes), mimeType: result.replyAudio.mimeType };
  }
  if (result.order) json.order = result.order;
  return json;
}

/** Read a user-safe message from an API error body. */
export function readApiError(data: unknown): string {
  if (typeof data === "object" && data !== null && "error" in data) {
    const error = (data as { error: unknown }).error;
    if (typeof error === "object" && error !== null && "message" in error) {
      const message = (error as { message: unknown }).message;
      if (typeof message === "string" && message.length > 0) return message;
    }
  }
  return "Something went wrong. Please try again.";
}
