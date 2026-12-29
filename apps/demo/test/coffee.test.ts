import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  KioskSessionService,
  applyPatch,
  buildCartView,
  emptyDraft,
  parseMenu,
  type CartView,
  type Menu,
} from "@thela/core";
import {
  InMemoryOrderSink,
  InMemorySessionStore,
  RuleBasedDecisionModel,
  RuleBasedLanguageModel,
} from "@thela/adapters";
import {
  COFFEE_FOLLOW_UPS,
  COFFEE_STARTERS,
  buildCoffeePhrase,
  coffeeSuggestions,
  formatOrderNumber,
  groupsForItem,
  initialSelections,
  noChangeMessage,
  selectionsAreValid,
  selectionTotalMinor,
  suggestionResultMessage,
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
    for (const phrase of [...COFFEE_STARTERS, ...COFFEE_FOLLOW_UPS]) {
      const { cart, clarification } = await parsePhrase(phrase);
      expect(clarification).toBeUndefined();
      expect(cart.lines.length).toBeGreaterThan(0);
    }
    for (const phrase of COFFEE_FOLLOW_UPS) expect(phrase.startsWith("Add ")).toBe(true);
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

function makeService(): KioskSessionService {
  return new KioskSessionService({
    menus: {
      get: async (menuId: string) => {
        if (menuId === menu.id) return menu;
        throw new Error(`missing ${menuId}`);
      },
    },
    store: new InMemorySessionStore(),
    decision: new RuleBasedDecisionModel(),
    language: new RuleBasedLanguageModel(),
    orders: new InMemoryOrderSink(),
  });
}

function cartShape(cart: CartView): unknown {
  return cart.lines.map((line) => ({
    itemId: line.itemId,
    quantity: line.quantity,
    options: line.options.map((option) => option.id),
  }));
}

describe("state-aware coffee suggestions", () => {
  const emptyCart: CartView = { lines: [], itemCount: 0, subtotalMinor: 0, currency: "INR" };

  it("shows starters on an empty order", () => {
    expect(coffeeSuggestions(emptyCart)).toEqual([...COFFEE_STARTERS]);
  });

  it("does not offer Make it two after two flat whites and every shown suggestion changes the cart", async () => {
    const pad = "Two flat whites with oat milk";
    const service = makeService();
    const { sessionId } = await service.start(menu.id);
    const first = await service.composeText(sessionId, pad);
    expect(first.status).toBe("applied");
    expect(first.cart.lines[0]?.quantity).toBe(2);
    expect(first.cart.subtotalMinor).toBe(62000);

    const suggestions = coffeeSuggestions(first.cart);
    expect(suggestions).not.toContain("Make it two");
    expect(suggestions[0]).toBe("Make it four");
    expect(suggestions).toHaveLength(3);

    for (const suggestion of suggestions) {
      const check = makeService();
      const started = await check.start(menu.id);
      const before = await check.composeText(started.sessionId, pad);
      const after = await check.composeText(started.sessionId, `${pad}, ${suggestion}`);
      expect(after.status, suggestion).toBe("applied");
      expect(cartShape(after.cart), suggestion).not.toEqual(cartShape(before.cart));
      expect(after.cart.subtotalMinor, suggestion).not.toBe(before.cart.subtotalMinor);
    }
  });

  it("offers Make it two for a single flat white and applies it to the focused line", async () => {
    const pad = "A flat white with regular sugar, and a cold brew with less ice, No sugar in the first";
    const service = makeService();
    const { sessionId } = await service.start(menu.id);
    const first = await service.composeText(sessionId, pad);
    expect(first.status).toBe("applied");
    expect(first.cart.focusLineId).toBe("line-1");
    const suggestions = coffeeSuggestions(first.cart);
    expect(suggestions[0]).toBe("Make it two");

    const next = await service.composeText(sessionId, `${pad}, ${suggestions[0]}`);
    expect(next.status).toBe("applied");
    expect(next.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual([
      "2x flat-white",
      "1x cold-brew",
    ]);
    expect(next.cart.lines[1]?.options.map((option) => option.name)).toContain("Less Ice");
  });

  it("keeps every suggestion a real change across quantities and focused lines", async () => {
    const pads = [
      "A flat white",
      "A flat white, Make it two",
      "A flat white, Make it four",
      "A cappuccino with an extra shot, and a cold brew with less ice",
      "A mocha with white chocolate and no sugar",
      "20 flat whites with oat milk",
    ];
    for (const pad of pads) {
      const service = makeService();
      const { sessionId } = await service.start(menu.id);
      const before = await service.composeText(sessionId, pad);
      expect(before.status, pad).toBe("applied");
      const suggestions = coffeeSuggestions(before.cart);
      expect(suggestions.length, pad).toBeGreaterThan(0);
      const focused = before.cart.lines.find((line) => line.id === before.cart.focusLineId);
      const quantity = focused?.quantity ?? 0;
      if (quantity === 2) expect(suggestions, pad).not.toContain("Make it two");
      if (quantity === 20) expect(suggestions.some((phrase) => phrase.startsWith("Make it")), pad).toBe(false);

      for (const suggestion of suggestions) {
        const check = makeService();
        const started = await check.start(menu.id);
        await check.composeText(started.sessionId, pad);
        const after = await check.composeText(started.sessionId, `${pad}, ${suggestion}`);
        expect(after.status, `${pad} + ${suggestion}`).toBe("applied");
        expect(cartShape(after.cart), `${pad} + ${suggestion}`).not.toEqual(cartShape(before.cart));
        expect(after.cart.subtotalMinor, `${pad} + ${suggestion}`).not.toBe(before.cart.subtotalMinor);
      }
    }
  });

  it("offers a quantity chip that only goes up, with the exact three-cappuccino case", async () => {
    const cases: Array<[string, string | undefined]> = [
      ["A flat white", "Make it two"],
      ["Two cappuccinos", "Make it four"],
      ["Three cappuccinos", "Make it four"],
      ["Four cappuccinos", "Make it five"],
      ["20 flat whites with oat milk", undefined],
    ];
    for (const [pad, expected] of cases) {
      const service = makeService();
      const { sessionId } = await service.start(menu.id);
      const before = await service.composeText(sessionId, pad);
      expect(before.status, pad).toBe("applied");
      const quantityChip = coffeeSuggestions(before.cart).find((phrase) => phrase.startsWith("Make it "));
      expect(quantityChip, pad).toBe(expected);
      expect(coffeeSuggestions(before.cart).includes("Make it two") && before.cart.lines[0]?.quantity !== 1, pad).toBe(false);
      if (!quantityChip) continue;
      const after = await service.composeText(sessionId, `${pad}, ${quantityChip}`);
      expect(after.status, pad).toBe("applied");
      const beforeQuantity = before.cart.lines[0]?.quantity ?? 0;
      expect(after.cart.lines[0]?.quantity, pad).toBeGreaterThan(beforeQuantity);
    }

    const service = makeService();
    const { sessionId } = await service.start(menu.id);
    const three = await service.composeText(sessionId, "Three cappuccinos");
    expect(three.cart.subtotalMinor).toBe(72000);
    const next = await service.composeText(sessionId, "Three cappuccinos, Make it four");
    expect(next.cart.lines[0]?.quantity).toBe(4);
    expect(next.cart.subtotalMinor).toBe(96000);
  });

  it("adds a second flat white for the light sugar chip instead of editing the first", async () => {
    const service = makeService();
    const { sessionId } = await service.start(menu.id);
    const pad = "One flat white with oat milk";
    const before = await service.composeText(sessionId, pad);
    expect(before.cart.lines).toHaveLength(1);
    expect(before.cart.lines[0]?.options.map((option) => option.name)).toContain("No Sugar");

    const chip = "Add a flat white with oat milk and light sugar";
    expect(coffeeSuggestions(before.cart)).toContain(chip);
    const after = await service.composeText(sessionId, `${pad}, ${chip}`);
    expect(after.status).toBe("applied");
    expect(after.cart.lines).toHaveLength(2);
    expect(after.cart.lines[0]?.options.map((option) => option.name)).toContain("No Sugar");
    expect(after.cart.lines[1]?.options.map((option) => option.name)).toContain("Light Sugar");
    expect(after.cart.subtotalMinor).toBe(62000);
    expect(suggestionResultMessage(before.cart, after.cart)).toBe("Added a Flat White. Total ₹620.");
  });

  it("writes one plain message for a no-op or a real suggestion change", async () => {
    const service = makeService();
    const { sessionId } = await service.start(menu.id);
    const two = await service.composeText(sessionId, "Two flat whites with oat milk");
    expect(two.cart.subtotalMinor).toBe(62000);

    const noOp = await service.composeText(sessionId, "Two flat whites with oat milk, Make it two");
    expect(noOp.status).toBe("unchanged");
    expect(noChangeMessage(two.cart)).toBe("No change. You already have two flat whites.");
    expect(suggestionResultMessage(two.cart, noOp.cart)).toBe("No change. You already have two flat whites.");
    expect(suggestionResultMessage(two.cart, noOp.cart)).not.toContain("Order updated");

    const four = await service.composeText(sessionId, "Two flat whites with oat milk, Make it four");
    expect(four.status).toBe("applied");
    expect(suggestionResultMessage(two.cart, four.cart)).toBe("Now four Flat Whites. Total ₹1,240.");

    const mocha = await service.composeText(sessionId, "Two flat whites with oat milk, Make it four, Add a mocha with white chocolate");
    expect(mocha.status).toBe("applied");
    expect(suggestionResultMessage(four.cart, mocha.cart)).toBe("Added a Caffè Mocha. Total ₹1,550.");
  });

  it("formats order numbers the way the slip prints them", () => {
    expect(formatOrderNumber("order-002")).toBe("#002");
    expect(formatOrderNumber("order-12")).toBe("#012");
    expect(formatOrderNumber("counter-a")).toBe("counter-a");
  });
});
