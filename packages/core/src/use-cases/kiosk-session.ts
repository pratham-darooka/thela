import { buildCartView } from "../domain/cart";
import { formatMoney } from "../domain/money";
import type { Menu } from "../domain/menu";
import {
  applyPatch,
  emptyDraft,
  matchPendingChoice,
  sameDraftLines,
  type OrderDraft,
  type OrderPatch,
  type PatchError,
  type PatchErrorCode,
} from "../domain/order";
import { AdapterNotConfiguredError, ModelOutputError, SessionNotFoundError } from "../ports/errors";
import {
  isIntent,
  MAX_ORDER_TEXT_LENGTH,
  MAX_TEXT_LENGTH,
  type AudioInput,
  type Intent,
  type KioskSession,
  type SessionSnapshot,
  type TokenUsage,
  type TurnPreview,
  type TurnResult,
  type TurnStatus,
} from "../ports/inbound";
import type {
  ClarificationCandidate,
  ClarificationReason,
  DecisionModel,
  DecisionQuestion,
  LanguageModel,
  MenuCatalog,
  OrderSink,
  PatchMode,
  PendingChoice,
  ProposedClarification,
  ProposedPatch,
  SessionStore,
  SpeechToText,
  StoredSession,
  TextToSpeech,
} from "../ports/outbound";

export type KioskSessionDeps = {
  menus: MenuCatalog;
  store: SessionStore;
  decision: DecisionModel;
  language: LanguageModel;
  orders: OrderSink;
  speechToText?: SpeechToText;
  textToSpeech?: TextToSpeech;
};

export const INTENT_QUESTION: DecisionQuestion = {
  instructions: "Which action does the guest ask the ordering kiosk to do?",
  options: {
    ADD_ITEM: "The guest asks to add a drink or food item to the order.",
    MODIFY_ITEM: "The guest changes an item already in the order, such as its size, milk, extras, or quantity.",
    REMOVE_ITEM: "The guest removes an item or an option from the order.",
    CONFIRM_ORDER: "The guest confirms the order or says they are done ordering.",
    CANCEL_ORDER: "The guest cancels the order or asks to start over.",
    OTHER: "The guest asks a question, makes small talk, or says something unrelated to ordering.",
  },
};

const EMPTY_INPUT_REPLY = "I did not catch that. Please tell me what you would like to order.";
const CONFIRM_EMPTY_REPLY = "Your order is empty. Please add an item first.";
const EMPTY_AFTER_CHANGE_REPLY = "Your order is empty. Tell me what you would like to order.";
const OTHER_REPLY = "I can add, change, or remove items. Tell me what you would like to order.";
const PARSE_RETRY_REPLY = "Sorry, I did not catch that. Can you say it again?";
const COMPOSE_RETRY_REPLY = "I could not read that as an order yet. Check the menu or rephrase it.";
const COMPOSE_TOO_LONG_REPLY = `That order text is too long. Keep it under ${MAX_ORDER_TEXT_LENGTH} characters.`;
const CANCEL_REPLY = "Order cleared. What would you like to order?";

function noChangeReply(subtotalMinor: number, currency: string): string {
  return `No change. Your total is ${formatMoney(subtotalMinor, currency)}.`;
}

const PATCH_ERROR_REPLIES: Record<PatchErrorCode, string> = {
  UNKNOWN_ITEM: "Sorry, I could not find that item on the menu.",
  ITEM_UNAVAILABLE: "Sorry, that item is not available right now.",
  UNKNOWN_OPTION: "Sorry, that option is not on the menu.",
  OPTION_UNAVAILABLE: "Sorry, that option is not available right now.",
  INVALID_OPTIONS: "Sorry, that choice does not fit this item. Please check the options on screen.",
  UNKNOWN_LINE: "I could not find that item in your order.",
  INVALID_QUANTITY: "Please choose a quantity from 1 to 20.",
  INVALID_NOTE: "That kitchen note is too long. Keep it short.",
  EMPTY_PATCH: PARSE_RETRY_REPLY,
};

const ZERO_USAGE: TokenUsage = { inputTokens: 0, outputTokens: 0 };

type PendingTimings = {
  startedAt: number;
  speechToText: number;
  decision: number;
  parse: number;
};

type PendingOrder = {
  externalId: string;
  totalMinor: number;
  currency: string;
};

type FinishInput = {
  session: StoredSession;
  menu: Menu;
  transcript: string;
  intent: Intent;
  status: TurnStatus;
  replyText: string;
  draft: OrderDraft;
  persist: boolean;
  order?: PendingOrder;
  timings: PendingTimings;
  usage: TokenUsage;
  warnings: string[];
  clarification?: TurnResult["clarification"];
  pendingChoice?: PendingChoice;
};

type ProposalOutcome =
  | { kind: "clarify"; proposed: ProposedPatch; clarification: ProposedClarification; usage: TokenUsage }
  | { kind: "applied"; proposed: ProposedPatch; draft: OrderDraft; usage: TokenUsage }
  | { kind: "unchanged"; proposed: ProposedPatch; draft: OrderDraft; usage: TokenUsage }
  | { kind: "error"; error: PatchError; usage: TokenUsage; clarification?: ProposedClarification };

function now(): number {
  return performance.now();
}

function addUsage(left: TokenUsage, right: TokenUsage): TokenUsage {
  return {
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
  };
}

function summarizeApplied(menu: Menu, patch: OrderPatch): string {
  for (const op of patch.operations) {
    if (op.op === "addLine") {
      const item = menu.items.find((candidate) => candidate.id === op.itemId);
      if (item) return `Added ${item.name}.`;
    }
  }
  if (patch.operations.some((op) => op.op === "removeLine")) return "Removed from your order.";
  return "Updated your order.";
}

function toTurnClarification(
  clarification: ProposedClarification,
  partial: boolean,
): NonNullable<TurnResult["clarification"]> {
  const reason: ClarificationReason = clarification.reason ?? "OTHER";
  const candidates: ClarificationCandidate[] = clarification.candidates ?? [];
  return {
    reason,
    ...(clarification.sourceText ? { sourceText: clarification.sourceText } : {}),
    candidates,
    ...(partial ? { partial: true } : {}),
  };
}

function feedbackFor(error: PatchError): string {
  return `The previous patch was rejected with ${error.code}: ${error.message}. Return a corrected patch for the same request. Use only ids from the menu and from the current draft.`;
}

/** Keep a pending line question only when the clarification offers real line choices. */
function pendingFromClarification(
  clarification: ProposedClarification,
  transcript: string,
  intent: Intent,
): PendingChoice | undefined {
  const candidates = clarification.candidates ?? [];
  if (clarification.reason !== "AMBIGUOUS_LINE" || candidates.length === 0) return undefined;
  return {
    transcript: clarification.sourceText ?? transcript,
    intent,
    choices: candidates.map((candidate) => ({
      lineId: candidate.id,
      label: candidate.label,
      phrase: candidate.phrase,
    })),
  };
}

/**
 * Voice ordering use case. It owns the turn logic and the draft order.
 * Every outside service (models, speech, menu, store, POS) arrives through a port.
 */
export class KioskSessionService implements KioskSession {
  private readonly deps: KioskSessionDeps;

  constructor(deps: KioskSessionDeps) {
    this.deps = deps;
  }

  async start(menuId: string): Promise<SessionSnapshot> {
    const menu = await this.deps.menus.get(menuId);
    const session: StoredSession = { id: crypto.randomUUID(), menuId: menu.id, draft: emptyDraft() };
    await this.deps.store.save(session);
    return { sessionId: session.id, menuId: menu.id, cart: buildCartView(menu, session.draft) };
  }

  async submitText(sessionId: string, text: string): Promise<TurnResult> {
    const startedAt = now();
    const { session, menu } = await this.load(sessionId);
    const transcript = text.trim();
    if (transcript.length === 0 || transcript.length > MAX_TEXT_LENGTH) {
      return this.finish({
        session,
        menu,
        transcript,
        intent: "OTHER",
        status: "clarified",
        replyText: EMPTY_INPUT_REPLY,
        draft: session.draft,
        persist: false,
        timings: { startedAt, speechToText: 0, decision: 0, parse: 0 },
        usage: ZERO_USAGE,
        warnings: [],
      });
    }
    return this.runTurn({
      session,
      menu,
      transcript,
      timings: { startedAt, speechToText: 0, decision: 0, parse: 0 },
    });
  }

  async submitAudio(sessionId: string, audio: AudioInput): Promise<TurnResult> {
    if (!this.deps.speechToText) throw new AdapterNotConfiguredError("SpeechToText");
    const startedAt = now();
    const { session, menu } = await this.load(sessionId);
    const speechStart = now();
    const transcriptResult = await this.deps.speechToText.transcribe(audio);
    const speechToText = now() - speechStart;
    const transcript = transcriptResult.text.trim();
    const timings = { startedAt, speechToText, decision: 0, parse: 0 };
    if (transcript.length === 0 || transcript.length > MAX_TEXT_LENGTH) {
      return this.finish({
        session,
        menu,
        transcript,
        intent: "OTHER",
        status: "clarified",
        replyText: EMPTY_INPUT_REPLY,
        draft: session.draft,
        persist: false,
        timings,
        usage: ZERO_USAGE,
        warnings: [],
      });
    }
    return this.runTurn({ session, menu, transcript, timings });
  }

  /**
   * Dry-run a partial spoken phrase against the current draft. Nothing is stored, placed, or
   * spoken. Confirm and cancel intents keep the preview unchanged, because placing or clearing
   * an order must only happen on the final transcript.
   */
  async previewText(sessionId: string, text: string): Promise<TurnPreview> {
    const { session, menu } = await this.load(sessionId);
    const transcript = text.trim();
    const unchanged = (): TurnPreview => ({
      sessionId: session.id,
      transcript,
      applied: false,
      cart: buildCartView(menu, session.draft),
    });
    if (transcript.length === 0 || transcript.length > MAX_TEXT_LENGTH) return unchanged();

    const pendingChoice =
      session.pendingChoice && matchPendingChoice(session.pendingChoice.choices, transcript)
        ? session.pendingChoice
        : undefined;
    let intent: Intent;
    if (pendingChoice) {
      intent = pendingChoice.intent;
    } else {
      const answer = await this.deps.decision.choose(transcript, INTENT_QUESTION);
      intent = isIntent(answer.choice) ? answer.choice : "OTHER";
    }
    if (intent !== "ADD_ITEM" && intent !== "MODIFY_ITEM" && intent !== "REMOVE_ITEM") return unchanged();

    let outcome: ProposalOutcome;
    try {
      outcome = await this.proposeOutcome({
        transcript,
        menu,
        draft: session.draft,
        mode: "utterance",
        ...(pendingChoice ? { pendingChoice } : {}),
      });
    } catch (error) {
      if (error instanceof ModelOutputError) return unchanged();
      throw error;
    }
    if (outcome.kind !== "applied") return unchanged();
    return {
      sessionId: session.id,
      transcript,
      applied: true,
      cart: buildCartView(menu, outcome.draft),
    };
  }

  async composeText(sessionId: string, text: string): Promise<TurnResult> {
    const startedAt = now();
    const { session, menu } = await this.load(sessionId);
    const transcript = text.trim();
    const timings: PendingTimings = { startedAt, speechToText: 0, decision: 0, parse: 0 };

    if (transcript.length > MAX_ORDER_TEXT_LENGTH) {
      return this.finish({
        session,
        menu,
        transcript,
        intent: "OTHER",
        status: "clarified",
        replyText: COMPOSE_TOO_LONG_REPLY,
        draft: session.draft,
        persist: false,
        timings,
        usage: ZERO_USAGE,
        warnings: [],
      });
    }

    if (transcript.length === 0) {
      return this.clearOrder({
        session,
        menu,
        transcript: "",
        intent: "CANCEL_ORDER",
        timings,
        usage: ZERO_USAGE,
        warnings: [],
      });
    }

    const parseStart = now();
    let outcome: ProposalOutcome;
    try {
      outcome = await this.proposeOutcome({ transcript, menu, draft: emptyDraft(), mode: "compose" });
    } catch (error) {
      if (error instanceof ModelOutputError) {
        return this.finish({
          session,
          menu,
          transcript,
          intent: "ADD_ITEM",
          status: "clarified",
          replyText: COMPOSE_RETRY_REPLY,
          draft: session.draft,
          persist: false,
          timings: { ...timings, parse: now() - parseStart },
          usage: ZERO_USAGE,
          warnings: [],
        });
      }
      throw error;
    }
    const parseMs = now() - parseStart;

    if (outcome.kind === "error") {
      const replyText = outcome.error.code === "EMPTY_PATCH" ? COMPOSE_RETRY_REPLY : PATCH_ERROR_REPLIES[outcome.error.code];
      return this.finish({
        session,
        menu,
        transcript,
        intent: "ADD_ITEM",
        status: "clarified",
        replyText,
        draft: session.draft,
        persist: false,
        timings: { ...timings, parse: parseMs },
        usage: outcome.usage,
        warnings: [],
        ...(outcome.clarification
          ? { clarification: toTurnClarification(outcome.clarification, false) }
          : {}),
      });
    }

    if (outcome.kind === "clarify") {
      return this.finish({
        session,
        menu,
        transcript,
        intent: "ADD_ITEM",
        status: "clarified",
        replyText: outcome.clarification.message,
        draft: session.draft,
        persist: false,
        timings: { ...timings, parse: parseMs },
        usage: outcome.usage,
        warnings: [],
        clarification: toTurnClarification(outcome.clarification, false),
      });
    }

    if (outcome.kind === "unchanged") {
      const cart = buildCartView(menu, outcome.draft);
      return this.finish({
        session,
        menu,
        transcript,
        intent: "ADD_ITEM",
        status: "unchanged",
        replyText: noChangeReply(cart.subtotalMinor, cart.currency),
        draft: outcome.draft,
        persist: true,
        timings: { ...timings, parse: parseMs },
        usage: outcome.usage,
        warnings: [],
      });
    }

    const cart = buildCartView(menu, outcome.draft);
    if (outcome.proposed.clarification) {
      return this.finish({
        session,
        menu,
        transcript,
        intent: "ADD_ITEM",
        status: "clarified",
        replyText: outcome.proposed.clarification.message,
        draft: outcome.draft,
        persist: true,
        timings: { ...timings, parse: parseMs },
        usage: outcome.usage,
        warnings: [],
        clarification: toTurnClarification(outcome.proposed.clarification, true),
      });
    }

    // The pad is rebuilt from empty, so compare the result with the draft it replaces.
    if (sameDraftLines(session.draft, outcome.draft)) {
      return this.finish({
        session,
        menu,
        transcript,
        intent: "ADD_ITEM",
        status: "unchanged",
        replyText: noChangeReply(cart.subtotalMinor, cart.currency),
        draft: outcome.draft,
        persist: true,
        timings: { ...timings, parse: parseMs },
        usage: outcome.usage,
        warnings: [],
      });
    }

    return this.finish({
      session,
      menu,
      transcript,
      intent: "ADD_ITEM",
      status: "applied",
      replyText: `Order updated. Your total is ${formatMoney(cart.subtotalMinor, cart.currency)}. Tap Confirm order or say confirm.`,
      draft: outcome.draft,
      persist: true,
      timings: { ...timings, parse: parseMs },
      usage: outcome.usage,
      warnings: [],
    });
  }

  async confirm(sessionId: string): Promise<TurnResult> {
    const startedAt = now();
    const { session, menu } = await this.load(sessionId);
    const timings: PendingTimings = { startedAt, speechToText: 0, decision: 0, parse: 0 };
    const cart = buildCartView(menu, session.draft);
    if (cart.lines.length === 0) {
      return this.finish({
        session,
        menu,
        transcript: "",
        intent: "CONFIRM_ORDER",
        status: "clarified",
        replyText: CONFIRM_EMPTY_REPLY,
        draft: session.draft,
        persist: false,
        timings,
        usage: ZERO_USAGE,
        warnings: [],
      });
    }
    return this.placeOrder({
      session,
      menu,
      transcript: "",
      intent: "CONFIRM_ORDER",
      timings,
      usage: ZERO_USAGE,
      warnings: [],
    });
  }

  async cancel(sessionId: string): Promise<TurnResult> {
    const startedAt = now();
    const { session, menu } = await this.load(sessionId);
    return this.clearOrder({
      session,
      menu,
      transcript: "",
      intent: "CANCEL_ORDER",
      timings: { startedAt, speechToText: 0, decision: 0, parse: 0 },
      usage: ZERO_USAGE,
      warnings: [],
    });
  }

  private async load(sessionId: string): Promise<{ session: StoredSession; menu: Menu }> {
    const session = await this.deps.store.load(sessionId);
    if (!session) throw new SessionNotFoundError(sessionId);
    const menu = await this.deps.menus.get(session.menuId);
    return { session, menu };
  }

  /**
   * Ask the language model for a patch and apply it. A patch that breaks a menu rule gets one
   * correction round with the rejection reason as feedback. A patch may also carry a
   * clarification, either alone or alongside clear operations that are applied first.
   */
  private async proposeOutcome(input: {
    transcript: string;
    menu: Menu;
    draft: OrderDraft;
    mode: PatchMode;
    pendingChoice?: PendingChoice;
  }): Promise<ProposalOutcome> {
    const { transcript, menu, draft, mode, pendingChoice } = input;
    let usage: TokenUsage = ZERO_USAGE;
    let feedback: string | undefined;
    let pendingClarification: ProposedClarification | undefined;
    let lastError: PatchError | undefined;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const proposed = await this.deps.language.proposePatch({
        transcript,
        menu,
        draft,
        mode,
        ...(feedback ? { feedback } : {}),
        ...(pendingChoice ? { pendingChoice } : {}),
      });
      usage = addUsage(usage, proposed.usage);
      if (proposed.clarification) pendingClarification = proposed.clarification;

      if (proposed.patch.operations.length === 0) {
        if (pendingClarification) {
          return { kind: "clarify", proposed, clarification: pendingClarification, usage };
        }
        return {
          kind: "error",
          error: { code: "EMPTY_PATCH", message: "Patch has no operations" },
          usage,
        };
      }

      const applied = applyPatch(menu, draft, proposed.patch);
      if (applied.ok) {
        const unchanged = !pendingClarification && sameDraftLines(draft, applied.draft);
        return {
          kind: unchanged ? "unchanged" : "applied",
          proposed: {
            patch: proposed.patch,
            usage,
            ...(pendingClarification ? { clarification: pendingClarification } : {}),
          },
          draft: applied.draft,
          usage,
        };
      }
      lastError = applied.error;
      feedback = feedbackFor(applied.error);
    }

    const fallbackError = lastError ?? { code: "EMPTY_PATCH" as const, message: "Empty patch" };
    return { kind: "error", error: fallbackError, usage, ...(pendingClarification ? { clarification: pendingClarification } : {}) };
  }

  private async runTurn(input: {
    session: StoredSession;
    menu: Menu;
    transcript: string;
    timings: PendingTimings;
  }): Promise<TurnResult> {
    const { session, menu, transcript } = input;

    // A short answer such as "the first one" resolves the open line question without the router.
    const sessionPending = session.pendingChoice;
    const pendingAnswer = sessionPending ? matchPendingChoice(sessionPending.choices, transcript) : undefined;
    let intent: Intent;
    let usage: TokenUsage;
    let timings: PendingTimings;
    if (sessionPending && pendingAnswer) {
      intent = sessionPending.intent;
      usage = ZERO_USAGE;
      timings = { ...input.timings, decision: 0 };
    } else {
      const decisionStart = now();
      const answer = await this.deps.decision.choose(transcript, INTENT_QUESTION);
      timings = { ...input.timings, decision: now() - decisionStart };
      usage = addUsage(ZERO_USAGE, answer.usage);
      intent = isIntent(answer.choice) ? answer.choice : "OTHER";
    }
    const pendingChoice = sessionPending && pendingAnswer ? sessionPending : undefined;

    if (intent === "CONFIRM_ORDER") {
      const cart = buildCartView(menu, session.draft);
      if (cart.lines.length === 0) {
        return this.finish({
          session,
          menu,
          transcript,
          intent,
          status: "clarified",
          replyText: CONFIRM_EMPTY_REPLY,
          draft: session.draft,
          persist: false,
          timings,
          usage,
          warnings: [],
        });
      }
      return this.placeOrder({ session, menu, transcript, intent, timings, usage, warnings: [] });
    }

    if (intent === "CANCEL_ORDER") {
      return this.clearOrder({ session, menu, transcript, intent, timings, usage, warnings: [] });
    }

    if (intent === "OTHER") {
      return this.finish({
        session,
        menu,
        transcript,
        intent,
        status: "other",
        replyText: OTHER_REPLY,
        draft: session.draft,
        persist: false,
        timings,
        usage,
        warnings: [],
      });
    }

    const parseStart = now();
    let outcome: ProposalOutcome;
    try {
      outcome = await this.proposeOutcome({
        transcript,
        menu,
        draft: session.draft,
        mode: "utterance",
        ...(pendingChoice ? { pendingChoice } : {}),
      });
    } catch (error) {
      if (error instanceof ModelOutputError) {
        return this.finish({
          session,
          menu,
          transcript,
          intent,
          status: "clarified",
          replyText: PARSE_RETRY_REPLY,
          draft: session.draft,
          persist: false,
          timings: { ...timings, parse: now() - parseStart },
          usage,
          warnings: [],
        });
      }
      throw error;
    }
    const parseMs = now() - parseStart;
    const totalUsage = addUsage(usage, outcome.usage);

    if (outcome.kind === "error") {
      return this.finish({
        session,
        menu,
        transcript,
        intent,
        status: "clarified",
        replyText: PATCH_ERROR_REPLIES[outcome.error.code],
        draft: session.draft,
        persist: session.pendingChoice !== undefined,
        timings: { ...timings, parse: parseMs },
        usage: totalUsage,
        warnings: [],
        ...(outcome.clarification
          ? { clarification: toTurnClarification(outcome.clarification, false) }
          : {}),
      });
    }

    if (outcome.kind === "clarify") {
      const pending = pendingFromClarification(
        outcome.clarification,
        pendingChoice?.transcript ?? transcript,
        pendingChoice?.intent ?? intent,
      );
      return this.finish({
        session,
        menu,
        transcript,
        intent,
        status: "clarified",
        replyText: outcome.clarification.message,
        draft: session.draft,
        // Store a line question so a short answer can resolve it, and clear a stale one otherwise.
        persist: pending !== undefined || session.pendingChoice !== undefined,
        timings: { ...timings, parse: parseMs },
        usage: totalUsage,
        warnings: [],
        clarification: toTurnClarification(outcome.clarification, false),
        ...(pending ? { pendingChoice: pending } : {}),
      });
    }

    if (outcome.kind === "unchanged") {
      const unchangedCart = buildCartView(menu, outcome.draft);
      return this.finish({
        session,
        menu,
        transcript,
        intent,
        status: "unchanged",
        replyText: noChangeReply(unchangedCart.subtotalMinor, unchangedCart.currency),
        draft: outcome.draft,
        persist: true,
        timings: { ...timings, parse: parseMs },
        usage: totalUsage,
        warnings: [],
      });
    }

    const cart = buildCartView(menu, outcome.draft);
    if (outcome.proposed.clarification) {
      const pending = pendingFromClarification(
        outcome.proposed.clarification,
        pendingChoice?.transcript ?? transcript,
        pendingChoice?.intent ?? intent,
      );
      return this.finish({
        session,
        menu,
        transcript,
        intent,
        status: "clarified",
        replyText: outcome.proposed.clarification.message,
        draft: outcome.draft,
        persist: true,
        timings: { ...timings, parse: parseMs },
        usage: totalUsage,
        warnings: [],
        clarification: toTurnClarification(outcome.proposed.clarification, true),
        ...(pending ? { pendingChoice: pending } : {}),
      });
    }

    const replyText =
      cart.lines.length === 0
        ? EMPTY_AFTER_CHANGE_REPLY
        : `${summarizeApplied(menu, outcome.proposed.patch)} Your total is ${formatMoney(cart.subtotalMinor, cart.currency)}. Tap Confirm order or say confirm.`;

    return this.finish({
      session,
      menu,
      transcript,
      intent,
      status: "applied",
      replyText,
      draft: outcome.draft,
      persist: true,
      timings: { ...timings, parse: parseMs },
      usage: totalUsage,
      warnings: [],
    });
  }

  private async placeOrder(input: {
    session: StoredSession;
    menu: Menu;
    transcript: string;
    intent: Intent;
    timings: PendingTimings;
    usage: TokenUsage;
    warnings: string[];
  }): Promise<TurnResult> {
    const { session, menu } = input;
    const cart = buildCartView(menu, session.draft);
    const placed = await this.deps.orders.place({
      menuId: menu.id,
      lines: cart.lines,
      subtotalMinor: cart.subtotalMinor,
      currency: cart.currency,
    });
    return this.finish({
      session,
      menu,
      transcript: input.transcript,
      intent: input.intent,
      status: "confirmed",
      replyText: `Order placed. Your order number is ${placed.externalId}.`,
      draft: emptyDraft(),
      persist: true,
      order: { externalId: placed.externalId, totalMinor: cart.subtotalMinor, currency: cart.currency },
      timings: input.timings,
      usage: input.usage,
      warnings: input.warnings,
    });
  }

  private async clearOrder(input: {
    session: StoredSession;
    menu: Menu;
    transcript: string;
    intent: Intent;
    timings: PendingTimings;
    usage: TokenUsage;
    warnings: string[];
  }): Promise<TurnResult> {
    return this.finish({
      session: input.session,
      menu: input.menu,
      transcript: input.transcript,
      intent: input.intent,
      status: "cancelled",
      replyText: CANCEL_REPLY,
      draft: emptyDraft(),
      persist: true,
      timings: input.timings,
      usage: input.usage,
      warnings: input.warnings,
    });
  }

  private async finish(input: FinishInput): Promise<TurnResult> {
    if (input.persist) {
      const next: StoredSession = { id: input.session.id, menuId: input.session.menuId, draft: input.draft };
      if (input.pendingChoice) next.pendingChoice = input.pendingChoice;
      await this.deps.store.save(next);
    }

    const warnings = [...input.warnings];
    let replyAudio: { bytes: Uint8Array; mimeType: string } | undefined;
    const speechStart = now();
    if (this.deps.textToSpeech) {
      try {
        const speech = await this.deps.textToSpeech.synthesize(input.replyText);
        replyAudio = { bytes: speech.bytes, mimeType: speech.mimeType };
      } catch {
        warnings.push("text_to_speech_failed");
      }
    }
    const finishedAt = now();

    const result: TurnResult = {
      sessionId: input.session.id,
      transcript: input.transcript,
      intent: input.intent,
      status: input.status,
      cart: buildCartView(input.menu, input.draft),
      replyText: input.replyText,
      timingsMs: {
        speechToText: input.timings.speechToText,
        decision: input.timings.decision,
        parse: input.timings.parse,
        textToSpeech: finishedAt - speechStart,
        total: finishedAt - input.timings.startedAt,
      },
      usage: input.usage,
      warnings,
    };
    if (replyAudio) result.replyAudio = replyAudio;
    if (input.order) result.order = input.order;
    if (input.clarification) result.clarification = input.clarification;
    return result;
  }
}
