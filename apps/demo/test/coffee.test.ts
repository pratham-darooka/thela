import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applyPatch, buildCartView, emptyDraft, parseMenu, type Menu } from "@thela/core";
import { RuleBasedLanguageModel } from "@thela/adapters";
import {
  COFFEE_FOLLOW_UPS,
  COFFEE_STARTERS,
  buildCoffeePhrase,
  groupsForItem,
  initialSelections,
  selectionsAreValid,
  selectionTotalMinor,
} from "../src/lib/coffee";

const menuPath = fileURLToPath(new URL("../../../examples/menus/thela-coffee.json", import.meta.url));
const menu: Menu = parseMenu(JSON.parse(readFileSync(menuPath, "utf8")) as unknown);
const parser = new RuleBasedLanguageModel();

async function parsePhrase(phrase: string) {
  const proposed = await parser.proposePatch({ transcript: phrase, menu, draft: emptyDraft(), mode: "compose" });
  const applied = applyPatch(menu, emptyDraft(), proposed.patch);
  if (!applied.ok) throw new Error(`phrase failed for "${phrase}": ${applied.error.code}`);
  return { cart: buildCartView(menu, applied.draft), draft: applied.draft, clarification: proposed.clarification };
}

describe("Thela Coffee menu", () => {
  it("has five drinks with aliases, prices, and customisations", () => {
    expect(menu.id).toBe("thela-coffee");
    expect(menu.items.map((item) => item.name)).toEqual([
      "Espresso",
      "Flat White",
      "Cappuccino",
      "Caffè Mocha",
      "Cold Brew",
    ]);
    for (const item of menu.items) {
      expect(item.priceMinor).toBeGreaterThan(0);
      expect(groupsForItem(menu, item).length).toBeGreaterThanOrEqual(1);
    }
    const espresso = menu.items.find((item) => item.id === "espresso");
    if (!espresso) throw new Error("missing espresso");
    const espressoOptions = groupsForItem(menu, espresso).flatMap((group) => group.options.map((option) => option.name));
    expect(espressoOptions).not.toContain("Extra Shot");
  });

  for (const item of menu.items) {
    it(`round-trips the default ${item.name} from a menu phrase`, async () => {
      const groups = groupsForItem(menu, item);
      const selections = initialSelections(groups);
      expect(selectionsAreValid(groups, selections)).toBe(true);
      const phrase = buildCoffeePhrase(item, groups, selections, 1);
      expect(phrase).toBe(item.name);
      const { cart } = await parsePhrase(phrase);
      expect(cart.lines).toHaveLength(1);
      expect(cart.lines[0]?.itemId).toBe(item.id);
      expect(cart.lines[0]?.quantity).toBe(1);
      expect(cart.subtotalMinor).toBe(selectionTotalMinor(item, groups, selections, 1));
    });

    it(`round-trips every ${item.name} option from a menu phrase`, async () => {
      const groups = groupsForItem(menu, item);
      const selections = initialSelections(groups);
      const expectedOptions: string[] = [];
      for (const group of groups) {
        const nonDefault = group.options.filter((option) => option.available && option.id !== group.defaultOptionId);
        const picked = group.max === 1 ? nonDefault.slice(-1) : nonDefault.slice(0, group.max);
        selections[group.id] = picked.map((option) => option.id);
        expectedOptions.push(...selections[group.id] ?? []);
      }
      const phrase = buildCoffeePhrase(item, groups, selections, 2);
      expect(phrase.startsWith(`2 ${item.name} with `)).toBe(true);
      const { cart, draft, clarification } = await parsePhrase(phrase);
      expect(clarification).toBeUndefined();
      expect(cart.lines).toHaveLength(1);
      expect(cart.lines[0]?.itemId).toBe(item.id);
      expect(cart.lines[0]?.quantity).toBe(2);
      expect([...(draft.lines[0]?.optionIds ?? [])].sort()).toEqual([...expectedOptions].sort());
      expect(cart.subtotalMinor).toBe(selectionTotalMinor(item, groups, selections, 2));
    });
  }

  it("builds a readable phrase and leaves defaults out", () => {
    const flatWhite = menu.items.find((item) => item.id === "flat-white");
    if (!flatWhite) throw new Error("missing flat white");
    const groups = groupsForItem(menu, flatWhite);
    const selections = initialSelections(groups);
    selections["milk-hot"] = ["milk-oat"];
    selections["sweetness"] = ["sweet-light"];
    selections["milk-extras"] = ["extra-milk-shot"];
    expect(selectionsAreValid(groups, selections)).toBe(true);
    expect(buildCoffeePhrase(flatWhite, groups, selections, 2)).toBe(
      "2 Flat White with Oat Milk, Light Sugar, Extra Shot",
    );
    expect(selectionTotalMinor(flatWhite, groups, selections, 2)).toBe((26000 + 5000 + 5000) * 2);
  });

  it("handles natural no-sugar and no-ice phrases as choices instead of removals", async () => {
    const noIce = await parsePhrase("Cold Brew with No Ice");
    expect(noIce.cart.lines[0]?.options.map((option) => option.name)).toContain("No Ice");

    const noSugar = await parsePhrase("Flat White with no sugar");
    expect(noSugar.cart.lines).toHaveLength(1);
    expect(noSugar.cart.lines[0]?.itemId).toBe("flat-white");
    expect(noSugar.cart.lines[0]?.options.map((option) => option.name)).toContain("No Sugar");

    const changed = await parsePhrase("flat white with regular sugar, make it no sugar");
    expect(changed.cart.lines[0]?.options.map((option) => option.name)).toContain("No Sugar");

    const coldNoMilk = await parsePhrase("cold brew, no milk");
    expect(coldNoMilk.cart.lines[0]?.options.map((option) => option.name)).toContain("No Milk");

    const noIceToRegular = await parsePhrase("cold brew with regular ice");
    expect(noIceToRegular.cart.lines[0]?.options.map((option) => option.name)).toContain("Regular Ice");
  });

  it("offers quick phrases that parse to the expected coffee", async () => {
    for (const phrase of [...COFFEE_STARTERS, ...COFFEE_FOLLOW_UPS.slice(1)]) {
      const { cart, clarification } = await parsePhrase(phrase);
      expect(clarification).toBeUndefined();
      expect(cart.lines.length).toBeGreaterThan(0);
    }
    const oat = await parsePhrase(COFFEE_STARTERS[0]);
    expect(oat.cart.lines[0]?.itemId).toBe("flat-white");
    expect(oat.cart.lines[0]?.quantity).toBe(2);
    expect(oat.cart.lines[0]?.options.map((option) => option.name)).toContain("Oat Milk");

    const cold = await parsePhrase(COFFEE_STARTERS[1]);
    expect(cold.cart.lines[0]?.options.map((option) => option.name)).toContain("Less Ice");

    const cappuccino = await parsePhrase(COFFEE_STARTERS[2]);
    expect(cappuccino.cart.lines[0]?.itemId).toBe("cappuccino");
    expect(cappuccino.cart.lines[0]?.options.map((option) => option.name)).toContain("Extra Shot");
  });
});
