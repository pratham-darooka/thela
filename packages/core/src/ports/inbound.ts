import type { CartView } from "../domain/cart";
import type { ClarificationReason, ClarificationCandidate } from "./outbound";

export const MAX_TEXT_LENGTH = 500;
/** Upper bound for the order pad text that /api/compose accepts. */
export const MAX_ORDER_TEXT_LENGTH = 2000;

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

export type TurnStatus = "applied" | "unchanged" | "clarified" | "confirmed" | "cancelled" | "other";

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
  /** Structured clarification details. `replyText` carries the question to show the guest. */
  clarification?: {
    reason: ClarificationReason;
    sourceText?: string;
    candidates: ClarificationCandidate[];
    /** True when the clear part of the request was applied and a question remains. */
    partial?: boolean;
  };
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

/** A dry-run parse of a spoken phrase. It never changes the stored draft. */
export type TurnPreview = {
  sessionId: string;
  transcript: string;
  /** True when the phrase would change the draft. Confirm and cancel never preview as applied. */
  applied: boolean;
  cart: CartView;
};

/** Inbound port. Driving adapters (web routes, evals) call these methods. */
export interface KioskSession {
  start(menuId: string): Promise<SessionSnapshot>;
  submitText(sessionId: string, text: string): Promise<TurnResult>;
  submitAudio(sessionId: string, audio: AudioInput): Promise<TurnResult>;
  /**
   * Parse a partial spoken phrase against the current draft without persisting it, placing an
   * order, or speaking a reply. The final transcript always goes through submitText.
   */
  previewText(sessionId: string, text: string): Promise<TurnPreview>;
  /**
   * Read the full order text as one complete order and replace the draft with it.
   * An empty text clears the draft. It skips the intent router because the text is always an order.
   */
  composeText(sessionId: string, text: string): Promise<TurnResult>;
  confirm(sessionId: string): Promise<TurnResult>;
  cancel(sessionId: string): Promise<TurnResult>;
}
