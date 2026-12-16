import type {
  LanguageModel,
  Menu,
  MenuItem,
  OptionGroup,
  OrderDraft,
  OrderLine,
  OrderPatch,
  PatchOperation,
  ProposePatchInput,
  ProposedPatch,
} from "@thela/core";
import { ModelOutputError, applyPatch, emptyDraft } from "@thela/core";

type AliasMatch = { id: string; start: number; end: number; length: number };
type Candidate = { id: string; phrases: string[] };

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  couple: 2,
};

const NUMBER_PATTERN = new RegExp(
  `\\b(\\d+|${Object.keys(NUMBER_WORDS).join("|")})\\b`,
  "g",
);

const REMOVE_START = /^(please\s+)?(remove|delete|cancel|take off|take away|drop|hold|minus)\b/;
const REMOVE_INLINE = /\b(without|no|hold the|no more)\s+/;
const ANOTHER_PATTERN = /\b(another|one more|more of the|again|second)\b/;
const QUANTITY_CHANGE_PATTERN = /\b(make|set|change|update|put|reduce)\b/;
const ADD_HINT_PATTERN = /\b(i'?d like|i would like|i want|i'?ll|can i|give me|get me|add|order|take|have)\b/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z0-9'\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function aliasesFor(name: string, aliases: string[] | undefined): string[] {
  const all = new Set<string>();
  for (const entry of [name, ...(aliases ?? [])]) {
    const normalized = normalize(entry);
    if (normalized.length > 0) all.add(normalized);
  }
  return [...all];
}

/**
 * Find non-overlapping alias matches. Longer aliases win over shorter ones.
 * Matches that overlap an excluded span (for example, a matched item name) are ignored.
 */
function findMatches(text: string, candidates: Candidate[], exclude: AliasMatch[] = []): AliasMatch[] {
  const raw: AliasMatch[] = [];
  for (const candidate of candidates) {
    for (const phrase of candidate.phrases) {
      const pattern = new RegExp(`\\b${escapeRegExp(phrase)}(?:s|es)?\\b`, "g");
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        if (exclude.some((other) => start < other.end && other.start < end)) continue;
        raw.push({ id: candidate.id, start, end, length: match[0].length });
      }
    }
  }
  raw.sort((left, right) => right.length - left.length || left.start - right.start);
  const accepted: AliasMatch[] = [];
  for (const match of raw) {
    if (accepted.some((other) => match.start < other.end && other.start < match.end)) continue;
    accepted.push(match);
  }
  accepted.sort((left, right) => left.start - right.start);
  const unique: AliasMatch[] = [];
  for (const match of accepted) {
    if (!unique.some((other) => other.id === match.id)) unique.push(match);
  }
  return unique;
}

function findNumber(text: string): number | undefined {
  NUMBER_PATTERN.lastIndex = 0;
  let found: number | undefined;
  let match: RegExpExecArray | null;
  while ((match = NUMBER_PATTERN.exec(text)) !== null) {
    const token = match[1];
    if (token === undefined) continue;
    const value = /^\d+$/.test(token) ? Number(token) : NUMBER_WORDS[token];
    if (value !== undefined) found = value;
  }
  return found;
}

function maskText(text: string, matches: AliasMatch[]): string {
  let result = text;
  for (const match of matches) {
    result = result.slice(0, match.start) + " ".repeat(match.end - match.start) + result.slice(match.end);
  }
  return result;
}

function groupsOf(menu: Menu, item: MenuItem): OptionGroup[] {
  return item.optionGroupIds
    .map((groupId) => menu.optionGroups.find((group) => group.id === groupId))
    .filter((group): group is OptionGroup => group !== undefined);
}

function itemOfLine(menu: Menu, line: OrderLine): MenuItem | undefined {
  return menu.items.find((item) => item.id === line.itemId);
}

function lastLine(lines: OrderLine[], predicate: (line: OrderLine) => boolean): OrderLine | undefined {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (line && predicate(line)) return line;
  }
  return undefined;
}

function itemCandidates(menu: Menu): Candidate[] {
  return menu.items.map((item) => ({ id: item.id, phrases: aliasesFor(item.name, item.aliases) }));
}

function optionCandidates(groups: OptionGroup[]): Candidate[] {
  return groups.flatMap((group) =>
    group.options.map((option) => ({ id: option.id, phrases: aliasesFor(option.name, option.aliases) })),
  );
}

/**
 * Resolve option phrases only against the groups of one item.
 * Real menus repeat names such as "Full", "Roomali", or "Sweet Lassi" on many items,
 * and each item owns its own option ids.
 */
function optionMatchesForItem(
  menu: Menu,
  item: MenuItem,
  text: string,
  exclude: AliasMatch[] = [],
): AliasMatch[] {
  return findMatches(text, optionCandidates(groupsOf(menu, item)), exclude);
}

function optionMatchesForLine(menu: Menu, line: OrderLine, text: string, exclude: AliasMatch[] = []): AliasMatch[] {
  const item = itemOfLine(menu, line);
  if (!item) return [];
  return optionMatchesForItem(menu, item, text, exclude);
}

type Parsed = {
  text: string;
  itemMatches: AliasMatch[];
  quantity: number | undefined;
};

function analyze(menu: Menu, text: string): Parsed {
  const itemMatches = findMatches(text, itemCandidates(menu));
  // Option phrases only matter here to keep numbers inside option names, such as "300 ml", out of quantity detection.
  const optionSpans = findMatches(text, optionCandidates(menu.optionGroups), itemMatches);
  const masked = maskText(text, [...itemMatches, ...optionSpans]);
  return { text, itemMatches, quantity: findNumber(masked) };
}

function buildOptionOps(
  menu: Menu,
  line: OrderLine,
  optionIds: string[],
  mode: "set" | "add" | "remove",
): PatchOperation[] {
  const item = itemOfLine(menu, line);
  if (!item) throw new ModelOutputError("rule-based-parser", `line refers to missing item "${line.itemId}"`);
  const groups = groupsOf(menu, item);
  const grouped = new Map<string, { group: OptionGroup; optionIds: string[] }>();
  for (const optionId of optionIds) {
    for (const group of groups) {
      if (group.options.some((option) => option.id === optionId)) {
        const entry = grouped.get(group.id) ?? { group, optionIds: [] };
        entry.optionIds.push(optionId);
        grouped.set(group.id, entry);
        break;
      }
    }
  }

  const operations: PatchOperation[] = [];
  for (const { group, optionIds: chosen } of grouped.values()) {
    const groupOptionIds = new Set(group.options.map((option) => option.id));
    const existing = line.optionIds.filter((optionId) => groupOptionIds.has(optionId));
    let next: string[];
    if (mode === "set") {
      next = chosen;
    } else if (mode === "remove") {
      next = existing.filter((optionId) => !chosen.includes(optionId));
      if (next.length === 0 && group.defaultOptionId) next = [group.defaultOptionId];
    } else {
      next = group.max === 1 ? chosen : [...new Set([...existing, ...chosen])];
    }
    operations.push({ op: "setOptions", lineId: line.id, groupId: group.id, optionIds: next });
  }
  return operations;
}

function handleRemove(menu: Menu, draft: OrderDraft, parsed: Parsed): OrderPatch {
  if (draft.lines.length === 0) throw new ModelOutputError("rule-based-parser", "nothing to remove");
  const itemMatch = parsed.itemMatches[0];

  if (itemMatch) {
    const line = lastLine(draft.lines, (candidate) => candidate.itemId === itemMatch.id);
    if (line) {
      const optionIds = optionMatchesForLine(menu, line, parsed.text, [itemMatch]).map((match) => match.id);
      if (optionIds.length > 0) return { operations: buildOptionOps(menu, line, optionIds, "remove") };
      return { operations: [{ op: "removeLine", lineId: line.id }] };
    }
  }

  // The words may name an add-on that shares its name with a standalone item, such as "Sweet Lassi".
  const target = findOptionTarget(menu, draft, parsed.text);
  if (target) return { operations: buildOptionOps(menu, target.line, target.optionIds, "remove") };

  if (itemMatch) throw new ModelOutputError("rule-based-parser", "item is not in the order");

  // Destructive waiter phrases that do not repeat the item name: "remove it", "cancel that", "remove everything".
  if (/\b(everything|all|the whole order|the order)\b/.test(parsed.text)) {
    return { operations: draft.lines.map((line) => ({ op: "removeLine" as const, lineId: line.id })) };
  }
  if (/\b(it|that|this|last|last one|last item)\b/.test(parsed.text)) {
    const last = draft.lines[draft.lines.length - 1];
    if (last) return { operations: [{ op: "removeLine", lineId: last.id }] };
  }
  throw new ModelOutputError("rule-based-parser", "could not find what to remove");
}

function handleQuantityChange(menu: Menu, draft: OrderDraft, parsed: Parsed): OrderPatch {
  if (draft.lines.length === 0) throw new ModelOutputError("rule-based-parser", "order is empty");
  if (parsed.quantity === undefined) throw new ModelOutputError("rule-based-parser", "no quantity found");
  const itemMatch = parsed.itemMatches[0];
  const line = itemMatch
    ? lastLine(draft.lines, (candidate) => candidate.itemId === itemMatch.id)
    : draft.lines[draft.lines.length - 1];
  if (!line) throw new ModelOutputError("rule-based-parser", "no matching order line");
  return { operations: [{ op: "setQuantity", lineId: line.id, quantity: parsed.quantity }] };
}

function handleAnother(menu: Menu, draft: OrderDraft, parsed: Parsed): OrderPatch {
  const itemMatch = parsed.itemMatches[0];
  const quantity = parsed.text.match(/\b(two|three|four|five|six|seven|eight|nine|ten|2|3|4|5)\b more\b/);
  const count = quantity?.[1] ? (findNumber(quantity[1]) ?? 1) : 1;

  if (parsed.itemMatches.length > 1) {
    throw new ModelOutputError("rule-based-parser", "only one item at a time is supported");
  }

  if (itemMatch) {
    const existing = lastLine(draft.lines, (line) => line.itemId === itemMatch.id);
    if (existing) {
      return {
        operations: [{ op: "addLine", itemId: existing.itemId, quantity: 1, optionIds: [...existing.optionIds] }],
      };
    }
    const item = menu.items.find((candidate) => candidate.id === itemMatch.id);
    if (!item) throw new ModelOutputError("rule-based-parser", "item is not on the menu");
    const optionIds = optionMatchesForItem(menu, item, parsed.text, [itemMatch]).map((match) => match.id);
    return { operations: [{ op: "addLine", itemId: item.id, quantity: 1, optionIds }] };
  }

  const previous = draft.lines[draft.lines.length - 1];
  if (!previous) throw new ModelOutputError("rule-based-parser", "order is empty");
  return {
    operations: [{ op: "addLine", itemId: previous.itemId, quantity: count, optionIds: [...previous.optionIds] }],
  };
}

function handleItemAdd(menu: Menu, draft: OrderDraft, parsed: Parsed, itemMatch: AliasMatch | undefined): OrderPatch {
  if (!itemMatch) throw new ModelOutputError("rule-based-parser", "no item found");
  const item = menu.items.find((candidate) => candidate.id === itemMatch.id);
  if (!item) throw new ModelOutputError("rule-based-parser", "item is not on the menu");

  const explicit = new Set(optionMatchesForItem(menu, item, parsed.text, [itemMatch]).map((match) => match.id));
  const related = lastLine(draft.lines, (line) => line.itemId === item.id);

  // Explicitly named options replace their group. Unnamed groups reuse the last line of the same item.
  const optionIds: string[] = [];
  for (const group of groupsOf(menu, item)) {
    const chosen = group.options.filter((option) => explicit.has(option.id));
    if (chosen.length > 0) {
      optionIds.push(...chosen.map((option) => option.id));
      continue;
    }
    if (related) {
      const groupIds = new Set(group.options.map((option) => option.id));
      optionIds.push(...related.optionIds.filter((groupId) => groupIds.has(groupId)));
    }
  }

  const quantity = parsed.quantity ?? 1;
  return { operations: [{ op: "addLine", itemId: item.id, quantity, optionIds }] };
}

type OptionTarget = { line: OrderLine; optionIds: string[] };

function findOptionTarget(menu: Menu, draft: OrderDraft, text: string, exclude: AliasMatch[] = []): OptionTarget | undefined {
  for (let index = draft.lines.length - 1; index >= 0; index -= 1) {
    const line = draft.lines[index];
    if (!line) continue;
    const optionIds = optionMatchesForLine(menu, line, text, exclude).map((match) => match.id);
    if (optionIds.length > 0) return { line, optionIds };
  }
  return undefined;
}

function parseDraft(menu: Menu, draft: OrderDraft, transcript: string): OrderPatch {
  const text = normalize(transcript);
  if (text.length === 0) throw new ModelOutputError("rule-based-parser", "empty transcript");
  const parsed = analyze(menu, text);

  if (REMOVE_START.test(text) || REMOVE_INLINE.test(text)) {
    return handleRemove(menu, draft, parsed);
  }

  if (ANOTHER_PATTERN.test(text)) {
    return handleAnother(menu, draft, parsed);
  }

  // A phrase after "with" can name an add-on that also exists as a standalone item, such as "Sweet Lassi".
  // Treat it as an add-on when the primary item has a matching option. Otherwise the turn has two items.
  let itemMatches = parsed.itemMatches;
  if (itemMatches.length > 1) {
    const primary = itemMatches[0];
    const primaryItem = primary ? menu.items.find((candidate) => candidate.id === primary.id) : undefined;
    const options = primary && primaryItem ? optionMatchesForItem(menu, primaryItem, text, [primary]) : [];
    const attached = itemMatches.slice(1).every((match) => {
      if (!primary) return false;
      const afterWith = /\bwith\b/.test(text.slice(primary.end, match.start));
      return afterWith && options.some((option) => option.start < match.end && match.start < option.end);
    });
    if (!attached) throw new ModelOutputError("rule-based-parser", "only one item at a time is supported");
    itemMatches = [itemMatches[0]!];
  }

  if (itemMatches.length === 1) {
    const itemMatch = itemMatches[0];
    const item = itemMatch ? menu.items.find((candidate) => candidate.id === itemMatch.id) : undefined;
    if (!item || !itemMatch) throw new ModelOutputError("rule-based-parser", "item is not on the menu");

    if (parsed.quantity !== undefined && QUANTITY_CHANGE_PATTERN.test(text)) {
      return handleQuantityChange(menu, draft, parsed);
    }

    const explicit = optionMatchesForItem(menu, item, text, [itemMatch]);
    // "Make it a large latte" or "make the chaap full" changes the open line when the item is in the order.
    if (QUANTITY_CHANGE_PATTERN.test(text) && !ADD_HINT_PATTERN.test(text)) {
      const line = lastLine(draft.lines, (candidate) => candidate.itemId === item.id);
      if (line) {
        if (explicit.length === 0) throw new ModelOutputError("rule-based-parser", "no option found");
        return { operations: buildOptionOps(menu, line, explicit.map((match) => match.id), "add") };
      }
    }
    // A named item without a change verb is an order to add it. This covers terse phrases like
    // "full afghani chaap" and "large oat milk latte", not only sentences with "I'd like" or "add".
    return handleItemAdd(menu, draft, parsed, itemMatch);
  }

  // No item name. The words may name an option on an open line, or a new quantity.
  const target = findOptionTarget(menu, draft, text);
  if (target) {
    // Single-select groups replace their choice. Multi-select groups add the new choices.
    return { operations: buildOptionOps(menu, target.line, target.optionIds, "add") };
  }

  if (parsed.quantity !== undefined && QUANTITY_CHANGE_PATTERN.test(text) && draft.lines.length > 0) {
    return handleQuantityChange(menu, draft, parsed);
  }

  throw new ModelOutputError("rule-based-parser", "could not understand the request");
}

/** Chunks that start with an action word are new instructions, never add-on continuations. */
const COMMAND_START_PATTERN =
  /^(?:add|remove|delete|cancel|clear|take|drop|hold|minus|without|no|make|set|change|update|reduce|put|another|order|give|get|i'?d|i'?ll|i would|i want|can i|please|actually|wait|scratch that)\b/;

/** Lowercase order-pad text and turn list punctuation into "and" connectors. */
function normalizeOrderText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[\n\r,;&+.]/g, " and ")
    .replace(/[^a-z0-9'\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function partMatchesOptionOfChunk(menu: Menu, chunk: string, part: string): boolean {
  const itemMatch = findMatches(chunk, itemCandidates(menu))[0];
  if (!itemMatch) return false;
  const item = menu.items.find((candidate) => candidate.id === itemMatch.id);
  if (!item) return false;
  return optionMatchesForItem(menu, item, part).length > 0;
}

/** Filler words guests type or say when they correct an order. They carry no order meaning alone. */
const FILLER_PREFIX = /^(?:(?:actually|wait|hold on|sorry|ok(?:ay)?|please|scratch that)\b[\s]*)+/;
const FILLER_ONLY = /^(?:no|nope|nah|actually|wait|sorry|ok(?:ay)?|please|scratch that)$/;

function cleanComposerChunk(part: string): string {
  return part
    .replace(FILLER_PREFIX, "")
    .replace(/\bplease$/,"")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Split a full order into single-action chunks. Connectors such as "and", "plus", "then", and commas
 * start a new chunk. A bare phrase after "with" stays an add-on when it names an option of the
 * current item and carries no quantity or command of its own. Correction fillers such as
 * "actually", "wait", and a lone "no" are dropped so "make it one" or "remove it" still reads.
 */
function splitComposerChunks(menu: Menu, text: string): string[] {
  const parts = text
    .split(/\s+(?:and|plus|also|then)\s+/)
    .map((part) => part.replace(/^(?:and|plus|also|then)\s+/, "").trim())
    .filter((part) => part.length > 0);
  const chunks: string[] = [];
  for (const rawPart of parts) {
    if (FILLER_ONLY.test(rawPart)) continue;
    const part = cleanComposerChunk(rawPart);
    if (part.length === 0 || FILLER_ONLY.test(part)) continue;
    const previous = chunks[chunks.length - 1];
    const isAddOn =
      previous !== undefined &&
      /\bwith\b/.test(previous) &&
      !COMMAND_START_PATTERN.test(part) &&
      analyze(menu, part).quantity === undefined &&
      partMatchesOptionOfChunk(menu, previous, part);
    if (isAddOn) chunks[chunks.length - 1] = `${previous} ${part}`;
    else chunks.push(part);
  }
  return chunks;
}

/**
 * Compose a full order text. The text splits into ordered chunks, and each chunk runs the same
 * rules as one utterance against the draft built by the earlier chunks.
 */
function parseComposeOrder(menu: Menu, transcript: string): OrderPatch {
  const text = normalizeOrderText(transcript);
  if (text.length === 0) throw new ModelOutputError("rule-based-parser", "empty order text");
  let draft = emptyDraft();
  const operations: PatchOperation[] = [];
  for (const chunk of splitComposerChunks(menu, text)) {
    const patch = parseDraft(menu, draft, chunk);
    operations.push(...patch.operations);
    const applied = applyPatch(menu, draft, patch);
    // On a menu rule error, return the operations as they are. Core reports the error with a user-safe message.
    if (!applied.ok) break;
    draft = applied.draft;
  }
  return { operations };
}

/**
 * Zero-dependency order parser for local demos and tests.
 * It matches menu aliases in the transcript and emits a typed patch.
 * Utterance mode handles one item at a time. Compose mode reads a full order pad and can hold
 * several items and follow-up phrases such as "make it two".
 * Option phrases resolve against the groups of the item or open line they belong to.
 */
export class RuleBasedLanguageModel implements LanguageModel {
  async proposePatch(input: ProposePatchInput): Promise<ProposedPatch> {
    const patch =
      input.mode === "compose"
        ? parseComposeOrder(input.menu, input.transcript)
        : parseDraft(input.menu, input.draft, input.transcript);
    return { patch, usage: { inputTokens: 0, outputTokens: 0 } };
  }
}
