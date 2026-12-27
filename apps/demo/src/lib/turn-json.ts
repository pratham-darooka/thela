import type {
  CartView,
  ClarificationReason,
  Intent,
  Menu,
  TokenUsage,
  TurnResult,
  TurnStatus,
  TurnTimings,
} from "@thela/core";
import type { MenuSummary } from "./types";

export type TurnClarificationJson = {
  reason: ClarificationReason;
  sourceText?: string;
  candidates: Array<{ id: string; label: string; phrase: string }>;
  partial?: boolean;
};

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
  clarification?: TurnClarificationJson;
  timingsMs: TurnTimings;
  usage: TokenUsage;
  warnings: string[];
};

export type SessionJson = {
  sessionId: string;
  menuId: string;
  cart: CartView;
  menu?: Menu;
};

export type MenuImportJson = {
  menu: Menu;
  menus: MenuSummary[];
  persisted: boolean;
  attempts: number;
  usage: TokenUsage;
};

export type ApiErrorInfo = {
  code: string | null;
  message: string;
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
  if (result.clarification) json.clarification = result.clarification;
  return json;
}

/** Read the error code and user-safe message from an API error body. */
export function readApiErrorInfo(data: unknown): ApiErrorInfo {
  if (typeof data === "object" && data !== null && "error" in data) {
    const error = (data as { error: unknown }).error;
    if (typeof error === "object" && error !== null) {
      const code = "code" in error && typeof (error as { code: unknown }).code === "string" ? (error as { code: string }).code : null;
      const message = "message" in error && typeof (error as { message: unknown }).message === "string" ? (error as { message: string }).message : "";
      if (message.length > 0) return { code, message };
    }
  }
  return { code: null, message: "Something went wrong. Please try again." };
}

/** Read a user-safe message from an API error body. */
export function readApiError(data: unknown): string {
  return readApiErrorInfo(data).message;
}
