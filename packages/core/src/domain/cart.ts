import type { Menu, MenuItem, MenuOption, OptionGroup } from "./menu";

export type CartOptionView = {
  id: string;
  name: string;
  groupId: string;
  groupName: string;
  priceDeltaMinor: number;
};

export type CartLineView = {
  id: string;
  itemId: string;
  name: string;
  quantity: number;
  options: CartOptionView[];
  unitPriceMinor: number;
  lineTotalMinor: number;
  /** Optional kitchen note, such as "extra spicy". It never changes the price. */
  note?: string;
};

export type CartView = {
  lines: CartLineView[];
  itemCount: number;
  subtotalMinor: number;
  currency: string;
  /** Line the guest most recently added, changed, or referenced, when one exists. */
  focusLineId?: string;
};

/** Resolve the option groups of an item in menu order. */
export function groupsForItem(menu: Menu, item: MenuItem): OptionGroup[] {
  return item.optionGroupIds.map((groupId) => {
    const group = menu.optionGroups.find((candidate) => candidate.id === groupId);
    if (!group) throw new Error(`Menu item "${item.id}" refers to missing group "${groupId}"`);
    return group;
  });
}

export function findOption(menu: Menu, optionId: string): { group: OptionGroup; option: MenuOption } | undefined {
  for (const group of menu.optionGroups) {
    const option = group.options.find((candidate) => candidate.id === optionId);
    if (option) return { group, option };
  }
  return undefined;
}

export function emptyCart(currency: string): CartView {
  return { lines: [], itemCount: 0, subtotalMinor: 0, currency };
}

export function buildCartView(
  menu: Menu,
  draft: {
    lines: Array<{ id: string; itemId: string; quantity: number; optionIds: string[]; note?: string }>;
    focusLineId?: string;
  },
): CartView {
  let itemCount = 0;
  let subtotalMinor = 0;

  const lines: CartLineView[] = draft.lines.map((line) => {
    const item = menu.items.find((candidate) => candidate.id === line.itemId);
    if (!item) throw new Error(`Order line "${line.id}" refers to missing item "${line.itemId}"`);
    const groups = groupsForItem(menu, item);

    const options: CartOptionView[] = [];
    for (const optionId of line.optionIds) {
      let resolved: CartOptionView | undefined;
      for (const group of groups) {
        const option = group.options.find((candidate) => candidate.id === optionId);
        if (option) {
          resolved = {
            id: option.id,
            name: option.name,
            groupId: group.id,
            groupName: group.name,
            priceDeltaMinor: option.priceDeltaMinor,
          };
          break;
        }
      }
      if (!resolved) throw new Error(`Order line "${line.id}" refers to invalid option "${optionId}"`);
      options.push(resolved);
    }

    const unitPriceMinor = item.priceMinor + options.reduce((sum, option) => sum + option.priceDeltaMinor, 0);
    const lineTotalMinor = unitPriceMinor * line.quantity;
    itemCount += line.quantity;
    subtotalMinor += lineTotalMinor;

    return {
      id: line.id,
      itemId: item.id,
      name: item.name,
      quantity: line.quantity,
      options,
      unitPriceMinor,
      lineTotalMinor,
      ...(line.note ? { note: line.note } : {}),
    };
  });

  const focusLineId =
    draft.focusLineId !== undefined && draft.lines.some((line) => line.id === draft.focusLineId)
      ? draft.focusLineId
      : undefined;
  return {
    lines,
    itemCount,
    subtotalMinor,
    currency: menu.currency,
    ...(focusLineId !== undefined ? { focusLineId } : {}),
  };
}
