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
};

export function emptyDraft(): OrderDraft {
  return { lines: [], nextLineNumber: 1 };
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
    return { ok: true, draft: { ...draft, lines } };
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
    draft: { lines: [...draft.lines, line], nextLineNumber: draft.nextLineNumber + 1 },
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
  return { ok: true, draft: { ...draft, lines } };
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
  return { ok: true, draft: { ...draft, lines } };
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
  return { ok: true, draft: { ...draft, lines } };
}

function applyRemoveLine(draft: OrderDraft, op: { lineId: string }): ApplyResult {
  const exists = draft.lines.some((candidate) => candidate.id === op.lineId);
  if (!exists) return fail("UNKNOWN_LINE", `Order line "${op.lineId}" does not exist`);
  return { ok: true, draft: { ...draft, lines: draft.lines.filter((candidate) => candidate.id !== op.lineId) } };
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
