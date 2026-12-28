import type { Menu, MenuItem, OptionGroup } from "@thela/core";

export type OptionSelections = Record<string, string[]>;

export const COFFEE_STARTERS = [
  "Two flat whites with oat milk",
  "A cold brew with less ice",
  "A cappuccino with an extra shot",
] as const;

export const COFFEE_FOLLOW_UPS = [
  "Make it two",
  "Add a mocha with white chocolate",
  "A flat white with oat milk and light sugar",
] as const;

export const COFFEE_PLACEHOLDER = "A flat white with oat milk, and a cold brew.";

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
