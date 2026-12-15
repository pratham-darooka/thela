import type { CartView } from "../domain/cart";

export const MAX_TEXT_LENGTH = 500;

export const INTENTS = [
  "ADD_ITEM",
  "MODIFY_ITEM",
  "REMOVE_ITEM",
  "CONFIRM_ORDER",
  "CANCEL_ORDER",
  "OTHER",
] as const;

export type Intent = (typeof INTENTS)[number];

export function isIntent(value: string): value is Intent {
  return (INTENTS as readonly string[]).includes(value);
}

export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
};

export type TurnStatus = "applied" | "clarified" | "confirmed" | "cancelled" | "other";

export type TurnTimings = {
  speechToText: number;
  decision: number;
  parse: number;
  textToSpeech: number;
  total: number;
};

export type TurnResult = {
  sessionId: string;
  transcript: string;
  intent: Intent;
  status: TurnStatus;
  cart: CartView;
  replyText: string;
  replyAudio?: { bytes: Uint8Array; mimeType: string };
  order?: { externalId: string; totalMinor: number; currency: string };
  timingsMs: TurnTimings;
  usage: TokenUsage;
  warnings: string[];
};

export type AudioInput = {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
};

export type SessionSnapshot = {
  sessionId: string;
  menuId: string;
  cart: CartView;
};

/** Inbound port. Driving adapters (web routes, evals) call these methods. */
export interface KioskSession {
  start(menuId: string): Promise<SessionSnapshot>;
  submitText(sessionId: string, text: string): Promise<TurnResult>;
  submitAudio(sessionId: string, audio: AudioInput): Promise<TurnResult>;
  confirm(sessionId: string): Promise<TurnResult>;
  cancel(sessionId: string): Promise<TurnResult>;
}
