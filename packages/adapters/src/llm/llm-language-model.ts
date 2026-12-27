import type {
  ClarificationCandidate,
  ClarificationReason,
  LanguageModel,
  Menu,
  MenuItem,
  OrderDraft,
  OrderPatch,
  ProposedClarification,
  ProposePatchInput,
  ProposedPatch,
} from "@thela/core";
import { ModelOutputError } from "@thela/core";
import { isRecord, type FetchLike } from "../internal/http";
import {
  extractJsonObject,
  requestChatCompletionJson,
  type ChatMessage,
} from "../internal/openai-chat";

export type LlmLanguageModelConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

/** Menus above this size send a shortlist instead of every item on every request. */
const FULL_MENU_ITEM_LIMIT = 120;
const SHORTLIST_SIZE = 70;
const MAX_CANDIDATES = 6;

const CLARIFICATION_REASONS: readonly ClarificationReason[] = [
  "AMBIGUOUS_ITEM",
  "UNKNOWN_ITEM",
  "AMBIGUOUS_OPTION",
  "INVALID_OPTIONS",
  "PARTIAL_ORDER",
  "OTHER",
];

function promptTokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((token) => token.length > 1);
}

/** Cheap edit distance for shortlist scoring. It only needs to separate near matches. */
function editDistance(left: string, right: string): number {
  const rows = left.length;
  const cols = right.length;
  if (rows === 0) return cols;
  if (cols === 0) return rows;
  let previous = Array.from({ length: cols + 1 }, (_, index) => index);
  for (let i = 1; i <= rows; i += 1) {
    const current = new Array<number>(cols + 1);
    current[0] = i;
    for (let j = 1; j <= cols; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      current[j] = Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, (previous[j - 1] ?? 0) + cost);
    }
    previous = current;
  }
  return previous[cols] ?? 0;
}

function tokenSimilarity(left: string, right: string): number {
  if (left === right) return 3;
  if (left.length >= 3 && (right.startsWith(left) || left.startsWith(right))) return 2;
  if (left.length >= 4 && right.length >= 4 && Math.abs(left.length - right.length) <= 1 && editDistance(left, right) <= 1) {
    return 1.5;
  }
  return 0;
}

/**
 * Describe the menu for the model. Small menus go in full. Large menus send the best
 * matching dishes, every dish already on the draft, and their option groups so the
 * prompt stays small without hiding the dish the guest named.
 */
function describeMenuForPrompt(menu: Menu, transcript: string, draft: OrderDraft): unknown {
  const shortlist = menu.items.length > FULL_MENU_ITEM_LIMIT;
  let items: MenuItem[] = menu.items;

  if (shortlist) {
    const query = promptTokens(transcript);
    const draftItemIds = new Set(draft.lines.map((line) => line.itemId));
    const scored = menu.items.map((item, index) => {
      const words = promptTokens([item.name, ...(item.aliases ?? [])].join(" "));
      let score = draftItemIds.has(item.id) ? 100 : 0;
      for (const token of query) {
        let best = 0;
        for (const word of words) best = Math.max(best, tokenSimilarity(token, word));
        score += best;
      }
      return { item, score, index };
    });
    scored.sort((left, right) => right.score - left.score || left.index - right.index);
    const picked = new Map<string, MenuItem>();
    for (const entry of scored) {
      if (picked.size >= SHORTLIST_SIZE) break;
      picked.set(entry.item.id, entry.item);
    }
    items = menu.items.filter((item) => picked.has(item.id));
  }

  const includedGroups = new Set(items.flatMap((item) => item.optionGroupIds));
  return {
    currency: menu.currency,
    menuItems: menu.items.length,
    ...(shortlist ? { shortlisted: true } : {}),
    items: items.map((item) => ({
      id: item.id,
      name: item.name,
      aliases: item.aliases ?? [],
      available: item.available,
      optionGroupIds: item.optionGroupIds,
    })),
    optionGroups: menu.optionGroups
      .filter((group) => !shortlist || includedGroups.has(group.id))
      .map((group) => ({
        id: group.id,
        name: group.name,
        min: group.min,
        max: group.max,
        defaultOptionId: group.defaultOptionId ?? null,
        options: group.options.map((option) => ({
          id: option.id,
          name: option.name,
          aliases: option.aliases ?? [],
          available: option.available,
        })),
      })),
  };
}

const SYSTEM_PROMPT = [
  "You are the order taker for a restaurant kiosk. You convert a guest's message into a JSON order patch.",
  "Return only one JSON object. Do not add prose or code fences.",
  'The object has shape {"operations":[...]} with an optional "clarification" field.',
  "Operations:",
  '{"op":"addLine","itemId":string,"quantity":integer,"optionIds":string[],"note":string?}',
  '{"op":"setOptions","lineId":string,"groupId":string,"optionIds":string[]}',
  '{"op":"setQuantity","lineId":string,"quantity":integer}',
  '{"op":"setNote","lineId":string,"note":string}',
  '{"op":"removeLine","lineId":string}',
  "Input JSON fields:",
  '- mode "utterance": transcript is one spoken or typed message and draft is the open order. Apply the message to the draft.',
  '- mode "compose": transcript is the complete order pad text and draft is empty. Return the operations that build the whole order in the order the guest named the items.',
  "- menu: items with ids, names, aliases, availability, and option groups with min, max, default option, and available options. A shortlisted menu still uses real ids.",
  "- feedback: when present, your previous patch was rejected. Read it and return a corrected patch.",
  "Rules:",
  "- Use only ids from the menu and the current draft. Never invent ids, items, or options.",
  "- Never include prices or totals. The server calculates all prices.",
  "- addLine creates a line. Omit optional or defaulted options and the server fills defaults. Include every option the guest names, even when it differs from the default.",
  "- Identical addLine calls merge on the server. Different kitchen notes stay on separate lines.",
  "- setOptions replaces the selections in one option group. Use it for size, milk, extras, and removals. To remove one option, send the remaining selections of that group, or [] when the group allows zero.",
  "- Modify the line the guest most likely means. A bare modification applies to the most recent matching line.",
  "- Kitchen notes: use note on addLine, or setNote, for a free-text kitchen instruction that is not a menu option, such as extra spicy, less oil, no onion, or jain. Keep a note under 80 characters. Never put something in a note when the menu has it as an option. Send setNote with an empty string to clear a note.",
  '- Hinglish and mixed languages: "ek" or "do" before an item is a quantity of one or two. Dish names may stay in English while the rest of the sentence is Hindi.',
  "- Multi-item requests: return one addLine per distinct item in the order the guest named them.",
  "- Empty operations with no clarification means the request cannot be expressed as an order change.",
  "Clarifications:",
  "- When the whole request is unclear, return operations [] plus a clarification. When part of the request is clear and part is not, return the operations for the clear part AND a clarification for the rest. The server applies the clear part first.",
  "- Never guess between real alternatives. When a short name fits two or more dishes or options, ask. Example: a lassi when both Mango Lassi and Sweet Lassi exist asks which one.",
  '- clarification shape: {"message":string,"reason":"AMBIGUOUS_ITEM"|"UNKNOWN_ITEM"|"AMBIGUOUS_OPTION"|"INVALID_OPTIONS"|"PARTIAL_ORDER"|"OTHER","sourceText":string,"candidates":[{"id":string,"label":string,"phrase":string}]}',
  "- message is one short spoken sentence for the guest. When operations are also present, start with what you did, such as \"Added 2 Afghani Chaap. Which lassi did you mean?\". Ask one question only.",
  '- sourceText is the unclear words from the guest, copied as close as possible, such as "lassi" or "coke".',
  "- candidates holds up to 4 best matches. Use the real item id (or option id) as id, the menu name as label, and the menu name as phrase. For an unknown item with no close match, omit candidates.",
  "- reason: AMBIGUOUS_ITEM for several fitting dishes, AMBIGUOUS_OPTION for several fitting options, UNKNOWN_ITEM when nothing fits, INVALID_OPTIONS for a rule conflict, PARTIAL_ORDER for a follow-up question, OTHER otherwise.",
  "Examples (placeholders in angle brackets):",
  '- "a large <latte>" when the menu has a Large option: {"operations":[{"op":"addLine","itemId":"<latte-id>","quantity":1,"optionIds":["<large-option-id>"]}]}',
  '- "do <chaap> aur ek <lassi>" when both dishes exist: {"operations":[{"op":"addLine","itemId":"<chaap-id>","quantity":2,"optionIds":[]},{"op":"addLine","itemId":"<lassi-id>","quantity":1,"optionIds":[]}]}',
  '- "<paneer dish> extra spicy, less oil on the <rice dish>": {"operations":[{"op":"addLine","itemId":"<paneer-id>","quantity":1,"optionIds":[],"note":"extra spicy"},{"op":"addLine","itemId":"<rice-id>","quantity":1,"optionIds":[],"note":"less oil"}]}',
  '- "2 <chaap> and a <cola>" when two cola dishes fit <cola>: {"operations":[{"op":"addLine","itemId":"<chaap-id>","quantity":2,"optionIds":[]}],"clarification":{"message":"Added 2 <chaap>. Which cola did you mean?","reason":"AMBIGUOUS_ITEM","sourceText":"<cola>","candidates":[{"id":"<cola-1-id>","label":"<Cola 1>","phrase":"<Cola 1>"},{"id":"<cola-2-id>","label":"<Cola 2>","phrase":"<Cola 2>"}]}}',
  '- "remove one <chaap>" on a line with quantity 3: {"operations":[{"op":"setQuantity","lineId":"line-1","quantity":2}]}',
].join("\n");

function parsePatch(raw: Record<string, unknown>): OrderPatch {
  if (!Array.isArray(raw.operations)) {
    throw new ModelOutputError("llm", "patch must have an operations array");
  }
  const operations: OrderPatch["operations"] = [];
  for (const [index, rawOp] of raw.operations.entries()) {
    if (!isRecord(rawOp) || typeof rawOp.op !== "string") {
      throw new ModelOutputError("llm", `operation ${index} has no op name`);
    }
    switch (rawOp.op) {
      case "addLine": {
        if (
          typeof rawOp.itemId !== "string" ||
          typeof rawOp.quantity !== "number" ||
          !Array.isArray(rawOp.optionIds) ||
          !rawOp.optionIds.every((entry) => typeof entry === "string") ||
          (rawOp.note !== undefined && typeof rawOp.note !== "string")
        ) {
          throw new ModelOutputError("llm", `operation ${index} is not a valid addLine`);
        }
        operations.push({
          op: "addLine",
          itemId: rawOp.itemId,
          quantity: rawOp.quantity,
          optionIds: rawOp.optionIds,
          ...(typeof rawOp.note === "string" && rawOp.note.trim() !== "" ? { note: rawOp.note } : {}),
        });
        break;
      }
      case "setOptions": {
        if (
          typeof rawOp.lineId !== "string" ||
          typeof rawOp.groupId !== "string" ||
          !Array.isArray(rawOp.optionIds) ||
          !rawOp.optionIds.every((entry) => typeof entry === "string")
        ) {
          throw new ModelOutputError("llm", `operation ${index} is not a valid setOptions`);
        }
        operations.push({ op: "setOptions", lineId: rawOp.lineId, groupId: rawOp.groupId, optionIds: rawOp.optionIds });
        break;
      }
      case "setQuantity": {
        if (typeof rawOp.lineId !== "string" || typeof rawOp.quantity !== "number") {
          throw new ModelOutputError("llm", `operation ${index} is not a valid setQuantity`);
        }
        operations.push({ op: "setQuantity", lineId: rawOp.lineId, quantity: rawOp.quantity });
        break;
      }
      case "setNote": {
        if (typeof rawOp.lineId !== "string" || typeof rawOp.note !== "string") {
          throw new ModelOutputError("llm", `operation ${index} is not a valid setNote`);
        }
        operations.push({ op: "setNote", lineId: rawOp.lineId, note: rawOp.note });
        break;
      }
      case "removeLine": {
        if (typeof rawOp.lineId !== "string") {
          throw new ModelOutputError("llm", `operation ${index} is not a valid removeLine`);
        }
        operations.push({ op: "removeLine", lineId: rawOp.lineId });
        break;
      }
      default:
        throw new ModelOutputError("llm", `operation ${index} has unknown op "${rawOp.op}"`);
    }
  }
  return { operations };
}

function parseCandidates(raw: unknown): ClarificationCandidate[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new ModelOutputError("llm", "clarification candidates must be an array");
  const candidates: ClarificationCandidate[] = [];
  for (const [index, entry] of raw.entries()) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      typeof entry.label !== "string" ||
      typeof entry.phrase !== "string" ||
      entry.id.trim() === "" ||
      entry.label.trim() === "" ||
      entry.phrase.trim() === ""
    ) {
      throw new ModelOutputError("llm", `clarification candidate ${index} must have id, label, and phrase`);
    }
    candidates.push({ id: entry.id, label: entry.label, phrase: entry.phrase });
  }
  return candidates.slice(0, MAX_CANDIDATES);
}

function parseClarification(raw: unknown): ProposedClarification | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (!isRecord(raw) || typeof raw.message !== "string" || raw.message.trim() === "") {
    throw new ModelOutputError("llm", "clarification must have a message");
  }
  const rawReason = raw.reason;
  if (rawReason !== undefined && (typeof rawReason !== "string" || !CLARIFICATION_REASONS.includes(rawReason as ClarificationReason))) {
    throw new ModelOutputError("llm", `clarification reason "${String(rawReason)}" is not supported`);
  }
  if (raw.sourceText !== undefined && typeof raw.sourceText !== "string") {
    throw new ModelOutputError("llm", "clarification sourceText must be a string");
  }
  const candidates = parseCandidates(raw.candidates);
  return {
    message: raw.message,
    ...(rawReason !== undefined ? { reason: rawReason as ClarificationReason } : {}),
    ...(typeof raw.sourceText === "string" && raw.sourceText.trim() !== "" ? { sourceText: raw.sourceText } : {}),
    ...(candidates.length > 0 ? { candidates } : {}),
  };
}

function parseProposal(raw: unknown): { patch: OrderPatch; clarification?: ProposedClarification } {
  if (!isRecord(raw)) throw new ModelOutputError("llm", "reply must be a JSON object");
  const patch = parsePatch(raw);
  const clarification = parseClarification(raw.clarification);
  return { patch, ...(clarification ? { clarification } : {}) };
}

function addUsage(left: { inputTokens: number; outputTokens: number }, right: { inputTokens: number; outputTokens: number }) {
  return { inputTokens: left.inputTokens + right.inputTokens, outputTokens: left.outputTokens + right.outputTokens };
}

/**
 * Generic OpenAI-compatible chat completions adapter.
 * It sends one system prompt and one JSON user message, validates the reply, and gives
 * the model one correction round when the output shape is malformed.
 */
export class LlmLanguageModel implements LanguageModel {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(config: LlmLanguageModelConfig) {
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.model = config.model;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 20_000;
  }

  async proposePatch(input: ProposePatchInput): Promise<ProposedPatch> {
    const userPayload = {
      mode: input.mode ?? "utterance",
      transcript: input.transcript,
      menu: describeMenuForPrompt(input.menu, input.transcript, input.draft),
      draft: input.draft,
      ...(input.feedback ? { feedback: input.feedback } : {}),
    };
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: JSON.stringify(userPayload) },
    ];

    let usage = { inputTokens: 0, outputTokens: 0 };
    let lastError: ModelOutputError | undefined;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const reply = await requestChatCompletionJson({
        apiKey: this.apiKey,
        baseUrl: this.baseUrl,
        model: this.model,
        messages,
        fetchImpl: this.fetchImpl,
        timeoutMs: this.timeoutMs,
      });
      usage = addUsage(usage, reply.usage);
      try {
        const proposal = parseProposal(extractJsonObject(reply.content));
        return { ...proposal, usage };
      } catch (error) {
        if (!(error instanceof ModelOutputError)) throw error;
        lastError = error;
        if (attempt === 0) {
          messages.push({ role: "assistant", content: reply.content });
          messages.push({
            role: "user",
            content: `Your previous reply was rejected: ${error.message}. Return only one JSON object with the required shape. Use only ids from the menu and the current draft.`,
          });
        }
      }
    }

    throw lastError ?? new ModelOutputError("llm", "reply could not be parsed");
  }
}
