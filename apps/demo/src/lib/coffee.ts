import { formatMoney, MAX_QUANTITY, type CartView, type Menu, type MenuItem, type OptionGroup } from "@thela/core";

export type OptionSelections = Record<string, string[]>;

export const COFFEE_STARTERS = [
  "Two flat whites with oat milk",
  "A cold brew with less ice",
  "A cappuccino with an extra shot",
] as const;

/** Follow-up suggestions always add a drink, so a tap never edits the focused line by surprise. */
export const COFFEE_FOLLOW_UPS = [
  "Add a mocha with white chocolate",
  "Add a flat white with oat milk and light sugar",
] as const;

export const COFFEE_PLACEHOLDER = "A flat white with oat milk, and a cold brew.";

const QUANTITY_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
] as const;

function quantityWord(value: number): string {
  return QUANTITY_WORDS[value] ?? String(value);
}

function pluralDrink(name: string, quantity: number): string {
  return quantity === 1 ? name : `${name}s`;
}

function lineSignature(line: CartView["lines"][number]): string {
  return [
    line.id,
    line.itemId,
    line.quantity,
    line.options
      .map((option) => option.id)
      .sort()
      .join("|"),
    line.note ?? "",
  ].join(":");
}

/** True when two carts describe the same lines, options, notes, and total. */
export function cartIsUnchanged(before: CartView, after: CartView): boolean {
  if (before.subtotalMinor !== after.subtotalMinor || before.lines.length !== after.lines.length) return false;
  return before.lines.every((line, index) => {
    const other = after.lines[index];
    return other !== undefined && lineSignature(line) === lineSignature(other);
  });
}

/**
 * One plain message for a suggestion that changes nothing. The focused drink and its
 * quantity tell the guest what is already on the slip.
 */
export function noChangeMessage(cart: CartView): string {
  const focused = cart.lines.find((line) => line.id === cart.focusLineId) ?? cart.lines[cart.lines.length - 1];
  if (!focused) return "No change. The slip is already up to date.";
  const name = pluralDrink(focused.name.toLowerCase(), focused.quantity);
  return `No change. You already have ${quantityWord(focused.quantity)} ${name}.`;
}

/**
 * The visible status and screen-reader message after a suggestion. A no-op names the
 * existing drink. A real change names the new quantity or added drink and the new total.
 */
export function suggestionResultMessage(before: CartView, after: CartView): string {
  if (cartIsUnchanged(before, after)) return noChangeMessage(before);
  const total = formatMoney(after.subtotalMinor, after.currency);
  const beforeById = new Map(before.lines.map((line) => [line.id, line]));
  const changed = after.lines.find((line) => {
    const original = beforeById.get(line.id);
    return original !== undefined && lineSignature(original) !== lineSignature(line);
  });
  if (changed) {
    return `Now ${quantityWord(changed.quantity)} ${pluralDrink(changed.name, changed.quantity)}. Total ${total}.`;
  }
  const added = after.lines.find((line) => !beforeById.has(line.id));
  if (added) {
    return added.quantity === 1
      ? `Added a ${added.name}. Total ${total}.`
      : `Added ${quantityWord(added.quantity)} ${pluralDrink(added.name, added.quantity)}. Total ${total}.`;
  }
  return `Total ${total}.`;
}

/**
 * Suggestions that make a real change for the current cart and focused line.
 * Empty orders get starters. The quantity phrase only goes up: quantity 1 offers two,
 * quantity 2 offers four, quantity 3 offers four, and once the drink is at the maximum
 * quantity the chip is omitted. Follow-ups always start with "Add".
 */
export function coffeeSuggestions(cart: CartView): string[] {
  if (cart.lines.length === 0) return [...COFFEE_STARTERS];
  const focused = cart.lines.find((line) => line.id === cart.focusLineId) ?? cart.lines[cart.lines.length - 1];
  const suggestions: string[] = [];
  if (focused) {
    const quantity = focused.quantity;
    const next = quantity === 1 ? 2 : quantity === 2 ? 4 : quantity < MAX_QUANTITY ? quantity + 1 : undefined;
    const word = next !== undefined && next <= MAX_QUANTITY ? QUANTITY_WORDS[next] : undefined;
    if (word) suggestions.push(`Make it ${word}`);
  }
  suggestions.push(...COFFEE_FOLLOW_UPS);
  return suggestions;
}

/** Format an order id the way the paper slip prints it, such as "#002". */
export function formatOrderNumber(externalId: string): string {
  const digits = externalId.replace(/\D+/g, "");
  return digits === "" ? externalId : `#${digits.padStart(3, "0")}`;
}

/** Option groups for one drink, in menu order. */
export function groupsForItem(menu: Menu, item: MenuItem): OptionGroup[] {
  return item.optionGroupIds
    .map((groupId) => menu.optionGroups.find((group) => group.id === groupId))
    .filter((group): group is OptionGroup => group !== undefined);
}

/** Initial selection: defaults for single-select groups, empty for multi-select groups. */
export function initialSelections(groups: OptionGroup[]): OptionSelections {
  const selections: OptionSelections = {};
  for (const group of groups) {
    if (group.max === 1 && group.defaultOptionId) selections[group.id] = [group.defaultOptionId];
    else selections[group.id] = [];
  }
  return selections;
}

/** Selected options for one group, filtered to available options and kept in menu order. */
export function selectedOptions(group: OptionGroup, selectedIds: readonly string[] | undefined): string[] {
  const chosen = new Set(selectedIds ?? []);
  return group.options.filter((option) => option.available && chosen.has(option.id)).map((option) => option.id);
}

/** True when a group can be submitted with the current selection. */
export function groupIsValid(group: OptionGroup, selectedIds: readonly string[] | undefined): boolean {
  const count = selectedOptions(group, selectedIds).length;
  return count >= group.min && count <= group.max;
}

export function selectionsAreValid(groups: OptionGroup[], selections: OptionSelections): boolean {
  return groups.every((group) => groupIsValid(group, selections[group.id]));
}

/** Total price for a configured drink in integer minor units. Prices never come from the client patch. */
export function selectionTotalMinor(
  item: MenuItem,
  groups: OptionGroup[],
  selections: OptionSelections,
  quantity: number,
): number {
  let unit = item.priceMinor;
  for (const group of groups) {
    const chosen = new Set(selectedOptions(group, selections[group.id]));
    for (const option of group.options) {
      if (chosen.has(option.id)) unit += option.priceDeltaMinor;
    }
  }
  return unit * Math.max(1, quantity);
}

/**
 * Turn a configured drink into a phrase the order pad and local parser understand.
 * Default options are omitted so a plain drink stays a plain sentence.
 */
export function buildCoffeePhrase(
  item: MenuItem,
  groups: OptionGroup[],
  selections: OptionSelections,
  quantity: number,
): string {
  const names: string[] = [];
  for (const group of groups) {
    const chosen = selectedOptions(group, selections[group.id]);
    if (chosen.length === 0) continue;
    if (group.max === 1) {
      const only = chosen[0];
      if (only && only === group.defaultOptionId) continue;
    }
    for (const optionId of chosen) {
      const option = group.options.find((candidate) => candidate.id === optionId);
      if (option) names.push(option.name);
    }
  }
  const prefix = quantity > 1 ? `${quantity} ` : "";
  const withOptions = names.length > 0 ? ` with ${names.join(", ")}` : "";
  return `${prefix}${item.name}${withOptions}`;
}
