import type { Menu, MenuItem, OptionGroup } from "./menu";
import { findOption, groupsForItem } from "./cart";

export const MAX_QUANTITY = 20;
export const MAX_NOTE_LENGTH = 120;

export type OrderLine = {
  id: string;
  itemId: string;
  quantity: number;
  optionIds: string[];
  /** Optional kitchen note such as "extra spicy" or "less oil". */
  note?: string;
};

export type OrderDraft = {
  lines: OrderLine[];
  nextLineNumber: number;
  /** Line the guest most recently added, changed, or referenced. */
  focusLineId?: string;
};

export function emptyDraft(): OrderDraft {
  return { lines: [], nextLineNumber: 1 };
}

function draftWith(draft: OrderDraft, lines: OrderLine[], focusLineId?: string): OrderDraft {
  const next: OrderDraft = { lines, nextLineNumber: draft.nextLineNumber };
  if (focusLineId !== undefined) next.focusLineId = focusLineId;
  return next;
}

/** True when two drafts show the same lines in the same order with the same values. Focus is ignored. */
export function sameDraftLines(left: OrderDraft, right: OrderDraft): boolean {
  if (left.lines.length !== right.lines.length) return false;
  return left.lines.every((line, index) => {
    const other = right.lines[index];
    if (!other) return false;
    return (
      line.id === other.id &&
      line.itemId === other.itemId &&
      line.quantity === other.quantity &&
      (line.note ?? "") === (other.note ?? "") &&
      line.optionIds.length === other.optionIds.length &&
      line.optionIds.every((optionId, optionIndex) => optionId === other.optionIds[optionIndex])
    );
  });
}

export const ORDINAL_WORDS = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
  "eleventh",
  "twelfth",
  "thirteenth",
  "fourteenth",
  "fifteenth",
  "sixteenth",
  "seventeenth",
  "eighteenth",
  "nineteenth",
  "twentieth",
] as const;

/** English ordinal word for a 1-based position, up to twenty. */
export function ordinalWord(position: number): string | undefined {
  return ORDINAL_WORDS[position - 1];
}

export type PendingChoiceOptionLike = {
  lineId: string;
  label: string;
  phrase: string;
};

function normalizeChoiceText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}'\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function ordinalValue(token: string): number | undefined {
  const lower = token.toLowerCase();
  const wordIndex = ORDINAL_WORDS.indexOf(lower as (typeof ORDINAL_WORDS)[number]);
  if (wordIndex >= 0) return wordIndex + 1;
  const numeric = lower.match(/^(\d+)(?:st|nd|rd|th)?$/);
  if (numeric?.[1]) {
    const value = Number(numeric[1]);
    return Number.isInteger(value) && value >= 1 ? value : undefined;
  }
  return undefined;
}

/**
 * Match a short answer to a pending line choice. Accepts the candidate phrase, the
 * candidate label, or an ordinal answer such as "the first one", "second", or "item 2".
 */
export function matchPendingChoice<T extends PendingChoiceOptionLike>(
  choices: readonly T[],
  transcript: string,
): T | undefined {
  let text = normalizeChoiceText(transcript).replace(/\s+(?:please|thanks|thank you)$/u, "").trim();
  if (text.length === 0) return undefined;
  for (const choice of choices) {
    if (normalizeChoiceText(choice.phrase) === text) return choice;
    if (normalizeChoiceText(choice.label) === text) return choice;
  }

  text = text.replace(/^(?:the|number|option|item|line|choice)\s+/u, "");
  const patterns = [
    /^([a-z]+|\d+(?:st|nd|rd|th)?)\s+(?:one|item|line|option|choice|drink)(?:\s+(.*))?$/u,
    /^([a-z]+|\d+(?:st|nd|rd|th)?)(?:\s+(.*))?$/u,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    const value = ordinalValue(match[1] ?? "");
    if (value === undefined) continue;
    const choice = choices[value - 1];
    if (!choice) return undefined;
    const remainder = (match[2] ?? "").trim();
    if (remainder === "") return choice;
    const labelTokens = new Set(normalizeChoiceText(choice.label).split(" "));
    const remainderTokens = remainder.split(" ").filter((token) => token.length > 0);
    return remainderTokens.every((token) => labelTokens.has(token)) ? choice : undefined;
  }
  return undefined;
}

export type PatchOperation =
  | { op: "addLine"; itemId: string; quantity: number; optionIds: string[]; note?: string }
  | { op: "setOptions"; lineId: string; groupId: string; optionIds: string[] }
  | { op: "setQuantity"; lineId: string; quantity: number }
  | { op: "setNote"; lineId: string; note: string }
  | { op: "removeLine"; lineId: string };

export type OrderPatch = {
  operations: PatchOperation[];
};

export type PatchErrorCode =
  | "UNKNOWN_ITEM"
  | "ITEM_UNAVAILABLE"
  | "UNKNOWN_OPTION"
  | "OPTION_UNAVAILABLE"
  | "INVALID_OPTIONS"
  | "UNKNOWN_LINE"
  | "INVALID_QUANTITY"
  | "INVALID_NOTE"
  | "EMPTY_PATCH";

export type PatchError = {
  code: PatchErrorCode;
  message: string;
};

export type ApplyResult = { ok: true; draft: OrderDraft } | { ok: false; error: PatchError };

function fail(code: PatchErrorCode, message: string): ApplyResult {
  return { ok: false, error: { code, message } };
}

function normalizeOptionIds(item: MenuItem, groups: OptionGroup[], selected: Set<string>): string[] {
  const ordered: string[] = [];
  for (const group of groups) {
    for (const option of group.options) {
      if (selected.has(option.id)) ordered.push(option.id);
    }
  }
  return ordered;
}

function validQuantity(quantity: number): boolean {
  return Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_QUANTITY;
}

type NoteResult = { ok: true; note: string } | { ok: false; error: PatchError };

/** Notes are single-line kitchen instructions. Empty input clears the note. */
function cleanNote(raw: string | undefined): NoteResult {
  if (raw === undefined) return { ok: true, note: "" };
  if (typeof raw !== "string") {
    return { ok: false, error: { code: "INVALID_NOTE", message: "Note must be text" } };
  }
  // Control characters become spaces so a note can never break the printed slip layout.
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length > MAX_NOTE_LENGTH) {
    return { ok: false, error: { code: "INVALID_NOTE", message: `Note must be at most ${MAX_NOTE_LENGTH} characters` } };
  }
  return { ok: true, note: cleaned };
}

function applyAddLine(
  menu: Menu,
  draft: OrderDraft,
  op: { itemId: string; quantity: number; optionIds: string[]; note?: string },
): ApplyResult {
  const item = menu.items.find((candidate) => candidate.id === op.itemId);
  if (!item) return fail("UNKNOWN_ITEM", `Unknown menu item "${op.itemId}"`);
  if (!item.available) return fail("ITEM_UNAVAILABLE", `Menu item "${item.id}" is not available`);
  if (!validQuantity(op.quantity)) {
    return fail("INVALID_QUANTITY", `Quantity must be a whole number from 1 to ${MAX_QUANTITY}`);
  }
  const noteResult = cleanNote(op.note);
  if (!noteResult.ok) return { ok: false, error: noteResult.error };
  const note = noteResult.note;

  const groups = groupsForItem(menu, item);
  const itemGroupIds = new Set(groups.map((group) => group.id));
  const requested = new Set<string>();

  for (const optionId of op.optionIds) {
    if (requested.has(optionId)) return fail("INVALID_OPTIONS", `Option "${optionId}" is listed more than once`);
    const found = findOption(menu, optionId);
    if (!found) return fail("UNKNOWN_OPTION", `Unknown option "${optionId}"`);
    if (!itemGroupIds.has(found.group.id)) {
      return fail("INVALID_OPTIONS", `Option "${optionId}" is not valid for item "${item.id}"`);
    }
    if (!found.option.available) return fail("OPTION_UNAVAILABLE", `Option "${optionId}" is not available`);
    requested.add(optionId);
  }

  const selected = new Set<string>();
  for (const group of groups) {
    const chosen = group.options.filter((option) => requested.has(option.id));
    let count = chosen.length;
    if (count === 0 && group.defaultOptionId) {
      const fallback = group.options.find((option) => option.id === group.defaultOptionId);
      if (!fallback) throw new Error(`Default option "${group.defaultOptionId}" is missing from group "${group.id}"`);
      if (!fallback.available) return fail("OPTION_UNAVAILABLE", `Default option "${fallback.id}" is not available`);
      selected.add(fallback.id);
      count = 1;
    }
    if (count < group.min || count > group.max) {
      return fail(
        "INVALID_OPTIONS",
        `Group "${group.id}" needs between ${group.min} and ${group.max} selections, got ${count}`,
      );
    }
    for (const option of chosen) selected.add(option.id);
  }

  const optionIds = normalizeOptionIds(item, groups, selected);

  // Lines merge only when item, options, and kitchen note all match.
  const existingIndex = draft.lines.findIndex(
    (line) =>
      line.itemId === item.id &&
      (line.note ?? "") === note &&
      line.optionIds.length === optionIds.length &&
      line.optionIds.every((id, index) => id === optionIds[index]),
  );

  if (existingIndex !== -1) {
    const existing = draft.lines[existingIndex];
    if (!existing) throw new Error("Line index does not point to a line");
    const quantity = existing.quantity + op.quantity;
    if (!validQuantity(quantity)) {
      return fail("INVALID_QUANTITY", `Quantity for "${item.id}" would exceed ${MAX_QUANTITY}`);
    }
    const lines = draft.lines.map((line, index) => (index === existingIndex ? { ...line, quantity } : line));
    return { ok: true, draft: draftWith(draft, lines, existing.id) };
  }

  const line: OrderLine = {
    id: `line-${draft.nextLineNumber}`,
    itemId: item.id,
    quantity: op.quantity,
    optionIds,
    ...(note !== "" ? { note } : {}),
  };
  return {
    ok: true,
    draft: { lines: [...draft.lines, line], nextLineNumber: draft.nextLineNumber + 1, focusLineId: line.id },
  };
}

function applySetOptions(
  menu: Menu,
  draft: OrderDraft,
  op: { lineId: string; groupId: string; optionIds: string[] },
): ApplyResult {
  const line = draft.lines.find((candidate) => candidate.id === op.lineId);
  if (!line) return fail("UNKNOWN_LINE", `Order line "${op.lineId}" does not exist`);
  const item = menu.items.find((candidate) => candidate.id === line.itemId);
  if (!item) throw new Error(`Order line "${line.id}" refers to missing item "${line.itemId}"`);
  const groups = groupsForItem(menu, item);
  const group = groups.find((candidate) => candidate.id === op.groupId);
  if (!group) return fail("INVALID_OPTIONS", `Group "${op.groupId}" does not belong to item "${item.id}"`);

  const requested = new Set<string>();
  for (const optionId of op.optionIds) {
    if (requested.has(optionId)) return fail("INVALID_OPTIONS", `Option "${optionId}" is listed more than once`);
    const option = group.options.find((candidate) => candidate.id === optionId);
    if (!option) {
      return fail("INVALID_OPTIONS", `Option "${optionId}" does not belong to group "${group.id}"`);
    }
    if (!option.available) return fail("OPTION_UNAVAILABLE", `Option "${optionId}" is not available`);
    requested.add(optionId);
  }

  const count = requested.size;
  if (count < group.min || count > group.max) {
    return fail(
      "INVALID_OPTIONS",
      `Group "${group.id}" needs between ${group.min} and ${group.max} selections, got ${count}`,
    );
  }

  const groupOptionIds = new Set(group.options.map((option) => option.id));
  const kept = line.optionIds.filter((optionId) => !groupOptionIds.has(optionId));
  const selected = new Set<string>([...kept, ...requested]);
  const optionIds = normalizeOptionIds(item, groups, selected);

  const lines = draft.lines.map((candidate) => (candidate.id === line.id ? { ...candidate, optionIds } : candidate));
  return { ok: true, draft: draftWith(draft, lines, line.id) };
}

function applySetQuantity(draft: OrderDraft, op: { lineId: string; quantity: number }): ApplyResult {
  const line = draft.lines.find((candidate) => candidate.id === op.lineId);
  if (!line) return fail("UNKNOWN_LINE", `Order line "${op.lineId}" does not exist`);
  if (!validQuantity(op.quantity)) {
    return fail("INVALID_QUANTITY", `Quantity must be a whole number from 1 to ${MAX_QUANTITY}`);
  }
  const lines = draft.lines.map((candidate) =>
    candidate.id === line.id ? { ...candidate, quantity: op.quantity } : candidate,
  );
  return { ok: true, draft: draftWith(draft, lines, line.id) };
}

function applySetNote(draft: OrderDraft, op: { lineId: string; note: string }): ApplyResult {
  const line = draft.lines.find((candidate) => candidate.id === op.lineId);
  if (!line) return fail("UNKNOWN_LINE", `Order line "${op.lineId}" does not exist`);
  const noteResult = cleanNote(op.note);
  if (!noteResult.ok) return { ok: false, error: noteResult.error };
  const note = noteResult.note;
  const lines = draft.lines.map((candidate) => {
    if (candidate.id !== line.id) return candidate;
    const next: OrderLine = {
      id: candidate.id,
      itemId: candidate.itemId,
      quantity: candidate.quantity,
      optionIds: candidate.optionIds,
    };
    if (note !== "") next.note = note;
    return next;
  });
  return { ok: true, draft: draftWith(draft, lines, line.id) };
}

function applyRemoveLine(draft: OrderDraft, op: { lineId: string }): ApplyResult {
  const index = draft.lines.findIndex((candidate) => candidate.id === op.lineId);
  if (index === -1) return fail("UNKNOWN_LINE", `Order line "${op.lineId}" does not exist`);
  const lines = draft.lines.filter((candidate) => candidate.id !== op.lineId);
  // Removing the focused line moves focus to its neighbor. Another line keeps focus.
  let focusLineId = draft.focusLineId;
  if (focusLineId === op.lineId) focusLineId = lines[index - 1]?.id ?? lines[index]?.id;
  if (focusLineId !== undefined && !lines.some((line) => line.id === focusLineId)) focusLineId = undefined;
  return { ok: true, draft: draftWith(draft, lines, focusLineId) };
}

/** Validate every operation against the menu and return the updated draft. The input draft is not changed. */
export function applyPatch(menu: Menu, draft: OrderDraft, patch: OrderPatch): ApplyResult {
  if (patch.operations.length === 0) return fail("EMPTY_PATCH", "Patch has no operations");
  let current = draft;
  for (const op of patch.operations) {
    let result: ApplyResult;
    switch (op.op) {
      case "addLine":
        result = applyAddLine(menu, current, op);
        break;
      case "setOptions":
        result = applySetOptions(menu, current, op);
        break;
      case "setQuantity":
        result = applySetQuantity(current, op);
        break;
      case "setNote":
        result = applySetNote(current, op);
        break;
      case "removeLine":
        result = applyRemoveLine(current, op);
        break;
    }
    if (!result.ok) return result;
    current = result.draft;
  }
  return { ok: true, draft: current };
}
