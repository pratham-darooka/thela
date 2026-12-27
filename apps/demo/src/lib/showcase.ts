import { applyPatch, buildCartView, emptyDraft, formatMoney, type Menu, type OrderDraft } from "@thela/core";

export type ShowcaseReceipt = {
  menuName: string;
  lines: Array<{
    id: string;
    quantity: number;
    name: string;
    options: string[];
    note: string | null;
    unitText: string | null;
    lineTotalText: string;
  }>;
  itemCount: number;
  subtotalText: string;
  totalText: string;
};

/**
 * Build the sample order shown on the printed slip in the landing scene.
 * It uses the real seed menu and core validation when the Sadak Chaap menu is active,
 * and falls back to the first available items for any other menu.
 */
export function buildShowcaseReceipt(menu: Menu): ShowcaseReceipt {
  let draft: OrderDraft = emptyDraft();

  const add = (itemId: string, quantity: number, optionIds: string[]): boolean => {
    const applied = applyPatch(menu, draft, { operations: [{ op: "addLine", itemId, quantity, optionIds }] });
    if (!applied.ok) return false;
    draft = applied.draft;
    return true;
  };

  const primary = menu.items.find((item) => item.id === "afghani-chaap-bestseller" && item.available);
  const roll = menu.items.find((item) => item.id === "chaap-tikka-roll" && item.available);
  const signatureWorked =
    primary !== undefined &&
    roll !== undefined &&
    add(primary.id, 2, [
      "afghani-chaap-bestseller--quantity--full-12pcs",
      "afghani-chaap-bestseller--beverages--sweet-lassi-300-ml",
    ]) &&
    add(roll.id, 1, ["chaap-tikka-roll--choice-of-roll--roomali"]);

  if (!signatureWorked) {
    draft = emptyDraft();
    const available = menu.items.filter((item) => item.available).slice(0, 2);
    available.forEach((item, index) => {
      add(item.id, index === 0 ? 2 : 1, []);
    });
  }

  const cart = buildCartView(menu, draft);
  return {
    menuName: menu.name,
    lines: cart.lines.map((line) => ({
      id: line.id,
      quantity: line.quantity,
      name: line.name,
      options: line.options.map((option) => option.name),
      note: line.note ?? null,
      unitText: line.quantity > 1 ? formatMoney(line.unitPriceMinor, cart.currency) : null,
      lineTotalText: formatMoney(line.lineTotalMinor, cart.currency),
    })),
    itemCount: cart.itemCount,
    subtotalText: formatMoney(cart.subtotalMinor, cart.currency),
    totalText: formatMoney(cart.subtotalMinor, cart.currency),
  };
}
