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
} from "@voice-kiosk/core";
import { ModelOutputError } from "@voice-kiosk/core";

type AliasMatch = { id: string; start: number; end: number; length: number };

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

const REMOVE_START = /^(please\s+)?(remove|delete|take off|take away|drop|hold|minus)\b/;
const REMOVE_INLINE = /\b(without|no|hold the|no more)\s+/;
const ANOTHER_PATTERN = /\b(another|one more|more of the|again|second)\b/;
const QUANTITY_CHANGE_PATTERN = /\b(make|set|change|update|put)\b/;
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

/** Find non-overlapping alias matches. Longer aliases win over shorter ones. */
function findMatches(text: string, candidates: Array<{ id: string; phrases: string[] }>): AliasMatch[] {
  const raw: AliasMatch[] = [];
  for (const candidate of candidates) {
    for (const phrase of candidate.phrases) {
      const pattern = new RegExp(`\\b${escapeRegExp(phrase)}(?:s|es)?\\b`, "g");
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        raw.push({ id: candidate.id, start: match.index, end: match.index + match[0].length, length: match[0].length });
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

type Parsed = {
  text: string;
  itemMatches: AliasMatch[];
  optionMatches: AliasMatch[];
  quantity: number | undefined;
};

function analyze(menu: Menu, text: string): Parsed {
  const itemMatches = findMatches(
    text,
    menu.items.map((item) => ({ id: item.id, phrases: aliasesFor(item.name, item.aliases) })),
  );
  const optionMatches = findMatches(
    text,
    menu.optionGroups.flatMap((group) =>
      group.options.map((option) => ({ id: option.id, phrases: aliasesFor(option.name, option.aliases) })),
    ),
  );
  const masked = maskText(text, [...itemMatches, ...optionMatches]);
  return { text, itemMatches, optionMatches, quantity: findNumber(masked) };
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

function lineSupportsAll(menu: Menu, line: OrderLine, optionIds: string[]): boolean {
  const item = itemOfLine(menu, line);
  if (!item) return false;
  const groups = groupsOf(menu, item);
  return optionIds.every((optionId) => groups.some((group) => group.options.some((option) => option.id === optionId)));
}

function handleRemove(menu: Menu, draft: OrderDraft, parsed: Parsed): OrderPatch {
  if (draft.lines.length === 0) throw new ModelOutputError("rule-based-parser", "nothing to remove");
  const { itemMatches, optionMatches } = parsed;
  const itemMatch = itemMatches[0];

  if (itemMatch && optionMatches.length === 0) {
    const line = lastLine(draft.lines, (candidate) => candidate.itemId === itemMatch.id);
    if (!line) throw new ModelOutputError("rule-based-parser", "item is not in the order");
    return { operations: [{ op: "removeLine", lineId: line.id }] };
  }

  if (optionMatches.length > 0) {
    const optionIds = optionMatches.map((match) => match.id);
    const line = lastLine(
      draft.lines,
      (candidate) =>
        lineSupportsAll(menu, candidate, optionIds) && (!itemMatch || candidate.itemId === itemMatch.id),
    );
    if (!line) throw new ModelOutputError("rule-based-parser", "no order line has that option");
    return { operations: buildOptionOps(menu, line, optionIds, "remove") };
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
    return {
      operations: [{ op: "addLine", itemId: itemMatch.id, quantity: 1, optionIds: parsed.optionMatches.map((match) => match.id) }],
    };
  }

  const previous = draft.lines[draft.lines.length - 1];
  if (!previous) throw new ModelOutputError("rule-based-parser", "order is empty");
  return {
    operations: [{ op: "addLine", itemId: previous.itemId, quantity: count, optionIds: [...previous.optionIds] }],
  };
}

function handleItemAdd(menu: Menu, draft: OrderDraft, parsed: Parsed): OrderPatch {
  if (parsed.itemMatches.length !== 1) {
    throw new ModelOutputError("rule-based-parser", "only one item at a time is supported");
  }
  const itemMatch = parsed.itemMatches[0];
  if (!itemMatch) throw new ModelOutputError("rule-based-parser", "no item found");
  const item = menu.items.find((candidate) => candidate.id === itemMatch.id);
  if (!item) throw new ModelOutputError("rule-based-parser", "item is not on the menu");

  const fromAliases = new Set(parsed.optionMatches.map((match) => match.id));
  const fromDraft = new Set<string>();
  const related = lastLine(draft.lines, (line) => line.itemId === item.id);
  if (related) {
    for (const optionId of related.optionIds) fromDraft.add(optionId);
  }

  // Explicitly named options replace their group. Unnamed groups reuse the last line of the same item.
  const groups = groupsOf(menu, item);
  const optionIds: string[] = [];
  for (const group of groups) {
    const explicit = group.options.filter((option) => fromAliases.has(option.id));
    if (explicit.length > 0) {
      optionIds.push(...explicit.map((option) => option.id));
      continue;
    }
    const groupIds = new Set(group.options.map((option) => option.id));
    const inherited = [...fromDraft].filter((optionId) => groupIds.has(optionId));
    optionIds.push(...inherited);
  }

  const quantity = parsed.quantity ?? 1;
  return { operations: [{ op: "addLine", itemId: item.id, quantity, optionIds }] };
}

function handleOptionModify(menu: Menu, draft: OrderDraft, parsed: Parsed): OrderPatch {
  if (draft.lines.length === 0) throw new ModelOutputError("rule-based-parser", "order is empty");
  if (parsed.optionMatches.length === 0) throw new ModelOutputError("rule-based-parser", "no option found");
  const optionIds = parsed.optionMatches.map((match) => match.id);
  const itemMatch = parsed.itemMatches[0];
  const line = lastLine(draft.lines, (candidate) => {
    if (!lineSupportsAll(menu, candidate, optionIds)) return false;
    return itemMatch ? candidate.itemId === itemMatch.id : true;
  });
  if (!line) throw new ModelOutputError("rule-based-parser", "no order line supports that option");
  // Single-select groups replace their choice. Multi-select groups add the new choices.
  return { operations: buildOptionOps(menu, line, optionIds, "add") };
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

  const hasModifierTarget = parsed.itemMatches.length > 0 || parsed.optionMatches.length > 0;
  if (hasModifierTarget && parsed.quantity !== undefined && QUANTITY_CHANGE_PATTERN.test(text)) {
    return handleQuantityChange(menu, draft, parsed);
  }

  if (parsed.itemMatches.length > 1) {
    throw new ModelOutputError("rule-based-parser", "only one item at a time is supported");
  }

  if (parsed.itemMatches.length === 1) {
    const itemMatch = parsed.itemMatches[0];
    const item = itemMatch ? menu.items.find((candidate) => candidate.id === itemMatch.id) : undefined;
    // "Make it a large latte" changes the latte when it is already in the order.
    if (QUANTITY_CHANGE_PATTERN.test(text) && !ADD_HINT_PATTERN.test(text) && item) {
      const line = lastLine(draft.lines, (candidate) => candidate.itemId === item.id);
      if (line) {
        if (parsed.optionMatches.length === 0) throw new ModelOutputError("rule-based-parser", "no option found");
        return { operations: buildOptionOps(menu, line, parsed.optionMatches.map((match) => match.id), "add") };
      }
    }
    const isAdd = ADD_HINT_PATTERN.test(text) || parsed.quantity !== undefined || parsed.optionMatches.length === 0;
    if (isAdd) return handleItemAdd(menu, draft, parsed);
    throw new ModelOutputError("rule-based-parser", "could not understand the request");
  }

  if (parsed.optionMatches.length > 0) {
    return handleOptionModify(menu, draft, parsed);
  }

  if (QUANTITY_CHANGE_PATTERN.test(text) && parsed.quantity !== undefined && draft.lines.length > 0) {
    return handleQuantityChange(menu, draft, parsed);
  }

  throw new ModelOutputError("rule-based-parser", "could not understand the request");
}

/**
 * Zero-dependency order parser for local demos and tests.
 * It matches menu aliases in the transcript and emits a typed patch.
 * It supports single-item add, option changes, quantity changes, line removal, and "another".
 */
export class RuleBasedLanguageModel implements LanguageModel {
  async proposePatch(input: ProposePatchInput): Promise<ProposedPatch> {
    const patch = parseDraft(input.menu, input.draft, input.transcript);
    return { patch, usage: { inputTokens: 0, outputTokens: 0 } };
  }
}
