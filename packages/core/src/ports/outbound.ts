import type { CartLineView } from "../domain/cart";
import type { Menu } from "../domain/menu";
import type { MenuImportImage as MenuImageInput } from "../domain/menu-import";
import type { OrderDraft, OrderPatch } from "../domain/order";
import type { AudioInput, Intent, TokenUsage } from "./inbound";

export type TranscriptResult = {
  text: string;
  languageCode: string | null;
};

/** Outbound port. Turns recorded audio into text. */
export interface SpeechToText {
  transcribe(audio: AudioInput): Promise<TranscriptResult>;
}

export type RealtimeTranscriptEvent =
  | { type: "partial"; utteranceIndex: number; text: string; languageCode: string | null }
  | { type: "final"; utteranceIndex: number; text: string; languageCode: string | null }
  | { type: "speech_start"; utteranceIndex: number }
  | { type: "speech_end"; utteranceIndex: number }
  | {
      type: "error";
      code: string;
      /** User-safe summary. Provider details stay in `detail` for the server log. */
      message: string;
      fatal: boolean;
      detail?: string;
    }
  | { type: "closed"; code: number | null; reason: string | null };

export type RealtimeTranscriptionRequest = {
  /** BCP-47 code or "auto". The adapter falls back to its configured default when omitted. */
  languageCode?: string;
  keyterms?: string[];
  prompt?: string;
};

/** One live utterance. Audio is raw 16 kHz mono linear16 PCM. */
export interface RealtimeTranscriptionSession {
  sendAudio(chunk: Uint8Array): void;
  /** Ask the provider to finalize buffered audio. Keep reading until the final or session end. */
  end(): void;
  close(): void;
}

/** Outbound port. Opens a streaming speech-to-text session with partial transcripts. */
export interface StreamingSpeechToText {
  open(
    request: RealtimeTranscriptionRequest,
    onEvent: (event: RealtimeTranscriptEvent) => void,
  ): Promise<RealtimeTranscriptionSession>;
}

export type DecisionQuestion = {
  instructions: string;
  /** Option id mapped to a short description. */
  options: Record<string, string>;
};

export type DecisionAnswer = {
  choice: string;
  confidence: number;
  probabilities: Record<string, number>;
  usage: TokenUsage;
};

/** Outbound port. Picks one option from a fixed set for a piece of text. */
export interface DecisionModel {
  choose(state: string, question: DecisionQuestion): Promise<DecisionAnswer>;
}

export type PatchMode = "utterance" | "compose";

export type ProposePatchInput = {
  transcript: string;
  menu: Menu;
  draft: OrderDraft;
  /**
   * "utterance" (default) maps one spoken phrase to a patch on the current draft.
   * "compose" maps a complete order text to a patch on an empty draft.
   */
  mode?: PatchMode;
  /** Why the previous attempt was rejected. The model uses it to return a corrected patch. */
  feedback?: string;
  /**
   * A question about which order line the guest means. Passed only when the current
   * transcript answers that question, so the parser can apply the earlier request to the choice.
   */
  pendingChoice?: PendingChoice;
};

export type PendingChoiceOption = {
  /** Id of an existing line in the draft. */
  lineId: string;
  /** Short label shown on the choice chip. */
  label: string;
  /** Complete instruction that selects this line. */
  phrase: string;
};

export type PendingChoice = {
  /** The instruction that needs a line choice, such as "remove the flat white". */
  transcript: string;
  /** Intent of the pending instruction. */
  intent: Intent;
  choices: PendingChoiceOption[];
};

export type ClarificationReason =
  | "AMBIGUOUS_ITEM"
  | "AMBIGUOUS_LINE"
  | "UNKNOWN_ITEM"
  | "AMBIGUOUS_OPTION"
  | "INVALID_OPTIONS"
  | "PARTIAL_ORDER"
  | "OTHER";

export type ClarificationCandidate = {
  /** Stable id for keys and analytics. */
  id: string;
  /** Short label shown on the chip. */
  label: string;
  /** Text that resolves the question when the guest taps it. */
  phrase: string;
};

export type ProposedClarification = {
  message: string;
  reason?: ClarificationReason;
  /** The unclear part of the input. Compose can replace it in the pad. */
  sourceText?: string;
  candidates?: ClarificationCandidate[];
};

export type ProposedPatch = {
  patch: OrderPatch;
  usage: TokenUsage;
  /**
   * Optional question for the guest. If patch also has operations, those clear operations
   * are applied first and the question covers the rest of the request.
   */
  clarification?: ProposedClarification;
};

/** Outbound port. Maps natural language to a typed order patch. It never returns prices. */
export interface LanguageModel {
  proposePatch(input: ProposePatchInput): Promise<ProposedPatch>;
}

export type SpeechOutput = {
  bytes: Uint8Array;
  mimeType: string;
};

/** Outbound port. Turns reply text into speech. */
export interface TextToSpeech {
  synthesize(text: string): Promise<SpeechOutput>;
}

/** Outbound port. Loads and validates a menu. */
export interface MenuCatalog {
  get(menuId: string): Promise<Menu>;
}

export type MenuDraftHint = {
  name?: string;
  currency?: string;
  notes?: string;
};

export type MenuDrafterInput = {
  text?: string;
  images?: MenuImageInput[];
  hint?: MenuDraftHint;
  /** Validation feedback from the previous attempt. The drafter returns a corrected draft. */
  feedback?: string;
};

export type MenuDraftProposal = {
  draft: unknown;
  usage: TokenUsage;
};

/** Outbound port. Reads raw menu content (text or images) into an unvalidated menu draft. */
export interface MenuDrafter {
  draftMenu(input: MenuDrafterInput): Promise<MenuDraftProposal>;
}

export type OrderToPlace = {
  menuId: string;
  lines: CartLineView[];
  subtotalMinor: number;
  currency: string;
};

export type PlacedOrder = {
  externalId: string;
};

/** Outbound port. Sends a confirmed order to a POS or another order system. */
export interface OrderSink {
  place(order: OrderToPlace): Promise<PlacedOrder>;
}

export type StoredSession = {
  id: string;
  menuId: string;
  draft: OrderDraft;
  /** Open question about which line the guest means. Only an utterance answer resolves it. */
  pendingChoice?: PendingChoice;
};

/** Outbound port. Stores the draft order for each session. */
export interface SessionStore {
  load(id: string): Promise<StoredSession | undefined>;
  save(session: StoredSession): Promise<void>;
}
