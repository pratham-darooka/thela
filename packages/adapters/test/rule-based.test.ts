import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AdapterNotConfiguredError,
  KioskSessionService,
  parseMenu,
  type Intent,
  type Menu,
  type TurnResult,
} from "@thela/core";
import {
  InMemoryOrderSink,
  InMemorySessionStore,
  RuleBasedDecisionModel,
  RuleBasedLanguageModel,
} from "../src";

const samplePath = fileURLToPath(new URL("../../../examples/menus/mocha-house.json", import.meta.url));
const menu: Menu = parseMenu(JSON.parse(readFileSync(samplePath, "utf8")) as unknown);
const sadakPath = fileURLToPath(new URL("../../../examples/menus/sadak-chaap.json", import.meta.url));
const sadakMenu: Menu = parseMenu(JSON.parse(readFileSync(sadakPath, "utf8")) as unknown);
const coffeePath = fileURLToPath(new URL("../../../examples/menus/thela-coffee.json", import.meta.url));
const coffeeMenu: Menu = parseMenu(JSON.parse(readFileSync(coffeePath, "utf8")) as unknown);

function makeService(activeMenu: Menu = menu) {
  const orders = new InMemoryOrderSink();
  const service = new KioskSessionService({
    menus: {
      get: async (menuId: string) => {
        if (menuId === activeMenu.id) return activeMenu;
        throw new Error(`missing ${menuId}`);
      },
    },
    store: new InMemorySessionStore(),
    decision: new RuleBasedDecisionModel(),
    language: new RuleBasedLanguageModel(),
    orders,
  });
  return { service, orders };
}

describe("RuleBasedDecisionModel", () => {
  const model = new RuleBasedDecisionModel();
  const question = { instructions: "pick", options: { ADD_ITEM: "", MODIFY_ITEM: "", REMOVE_ITEM: "", CONFIRM_ORDER: "", CANCEL_ORDER: "", OTHER: "" } };
  const cases: Array<[string, Intent]> = [
    ["I'd like a large oat milk latte", "ADD_ITEM"],
    ["Add an extra shot", "ADD_ITEM"],
    ["Make it two", "MODIFY_ITEM"],
    ["Another latte", "MODIFY_ITEM"],
    ["Remove the brownie", "REMOVE_ITEM"],
    ["without oat milk", "REMOVE_ITEM"],
    ["That's all", "CONFIRM_ORDER"],
    ["Please confirm my order", "CONFIRM_ORDER"],
    ["Cancel everything", "CANCEL_ORDER"],
    ["start over", "CANCEL_ORDER"],
  ];

  for (const [text, expected] of cases) {
    it(`routes "${text}" to ${expected}`, async () => {
      const answer = await model.choose(text, question);
      expect(answer.choice).toBe(expected);
      expect(answer.usage).toEqual({ inputTokens: 0, outputTokens: 0 });
      expect(answer.probabilities[expected]).toBe(answer.confidence);
    });
  }
});

describe("one-go order text with compose mode", () => {
  it("composes several items with quantities and add-ons in one go", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const result = await service.composeText(
      sessionId,
      "two full afghani chaap with sweet lassi and a chaap tikka roll with roomali",
    );
    expect(result.status).toBe("applied");
    expect(result.intent).toBe("ADD_ITEM");
    expect(
      result.cart.lines.map((line) => ({
        itemId: line.itemId,
        quantity: line.quantity,
        options: line.options.map((option) => option.id),
        total: line.lineTotalMinor,
      })),
    ).toEqual([
      {
        itemId: "afghani-chaap-bestseller",
        quantity: 2,
        options: [
          "afghani-chaap-bestseller--quantity--full-12pcs",
          "afghani-chaap-bestseller--beverages--sweet-lassi-300-ml",
        ],
        total: 119600,
      },
      { itemId: "chaap-tikka-roll", quantity: 1, options: ["chaap-tikka-roll--choice-of-roll--roomali"], total: 30900 },
    ]);
    expect(result.cart.subtotalMinor).toBe(150500);
    expect(result.replyText).toBe("Order updated. Your total is ₹1,505. Tap Confirm order or say confirm.");
  });

  it("keeps a with list as add-ons and starts a new item for a counted phrase", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const result = await service.composeText(
      sessionId,
      "I'd like a paneer makhani biryani with sweet lassi and boondi raita, and one sweet lassi",
    );
    expect(result.status).toBe("applied");
    expect(
      result.cart.lines.map((line) => ({
        itemId: line.itemId,
        quantity: line.quantity,
        options: line.options.map((option) => option.id),
      })),
    ).toEqual([
      {
        itemId: "paneer-makhani-biryani-chefs-special",
        quantity: 1,
        options: [
          "paneer-makhani-biryani-chefs-special--beverages--sweet-lassi-300-ml",
          "paneer-makhani-biryani-chefs-special--sides--boondi-raita-250ml",
        ],
      },
      { itemId: "sweet-lassi", quantity: 1, options: [] },
    ]);
    expect(result.cart.subtotalMinor).toBe(85200);
  });

  it("replaces the order when the pad text changes and clears it when the text is empty", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const first = await service.composeText(sessionId, "full afghani chaap");
    expect(first.cart.subtotalMinor).toBe(45900);
    const second = await service.composeText(sessionId, "full afghani chaap and a sweet lassi");
    expect(second.cart.lines.map((line) => line.itemId)).toEqual(["afghani-chaap-bestseller", "sweet-lassi"]);
    expect(second.cart.subtotalMinor).toBe(61800);
    const third = await service.composeText(sessionId, "I'll take a sweet lassi");
    expect(third.cart.lines.map((line) => line.itemId)).toEqual(["sweet-lassi"]);
    expect(third.cart.subtotalMinor).toBe(15900);
    const cleared = await service.composeText(sessionId, "   ");
    expect(cleared.status).toBe("cancelled");
    expect(cleared.cart.lines).toEqual([]);
  });

  it("applies add, modify, and remove phrases written in one pad", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const result = await service.composeText(
      sessionId,
      "full afghani chaap, make it two, add a chaap tikka roll with roomali, I'll take a sweet lassi, remove the sweet lassi",
    );
    expect(result.status).toBe("applied");
    expect(result.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual([
      "2x afghani-chaap-bestseller",
      "1x chaap-tikka-roll",
    ]);
    expect(result.cart.subtotalMinor).toBe(122700);
  });

  it("applies the clear part of the pad and asks about the unclear part", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    await service.composeText(sessionId, "full afghani chaap");
    const partial = await service.composeText(sessionId, "full afghani chaap and hmm");
    expect(partial.status).toBe("clarified");
    expect(partial.replyText).toContain("Added Afghani Chaap (bestseller).");
    expect(partial.replyText).toContain("hmm");
    expect(partial.clarification?.partial).toBe(true);
    expect(partial.clarification?.sourceText).toBe("hmm");
    expect(partial.cart.lines.map((line) => line.itemId)).toEqual(["afghani-chaap-bestseller"]);
    expect(partial.cart.subtotalMinor).toBe(45900);
  });

  it("handles destructive corrections: remove it, cancel an add-on, and reduce the quantity", async () => {
    const { service } = makeService(sadakMenu);
    const first = await service.start("sadak-chaap");
    const removedLast = await service.composeText(
      first.sessionId,
      "full afghani chaap, chaap tikka roll with roomali, remove it",
    );
    expect(removedLast.status).toBe("applied");
    expect(removedLast.cart.lines.map((line) => [line.itemId, line.quantity])).toEqual([
      ["afghani-chaap-bestseller", 1],
    ]);
    expect(removedLast.cart.subtotalMinor).toBe(45900);

    const second = await service.start("sadak-chaap");
    const cancelledAddon = await service.composeText(
      second.sessionId,
      "2 full afghani chaap with sweet lassi, cancel the sweet lassi",
    );
    expect(cancelledAddon.status).toBe("applied");
    expect(cancelledAddon.cart.lines.map((line) => [line.itemId, line.quantity, line.options.map((o) => o.id)])).toEqual([
      ["afghani-chaap-bestseller", 2, ["afghani-chaap-bestseller--quantity--full-12pcs"]],
    ]);
    expect(cancelledAddon.cart.subtotalMinor).toBe(91800);

    const third = await service.start("sadak-chaap");
    const reduced = await service.composeText(third.sessionId, "2 full afghani chaap, reduce it to one");
    expect(reduced.status).toBe("applied");
    expect(reduced.cart.lines.map((line) => [line.itemId, line.quantity])).toEqual([["afghani-chaap-bestseller", 1]]);
    expect(reduced.cart.subtotalMinor).toBe(45900);
  });

  it("ignores correction fillers such as actually, wait, and a lone no", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const result = await service.composeText(
      sessionId,
      "actually, full afghani chaap, wait, make it two, no, make it one",
    );
    expect(result.status).toBe("applied");
    expect(result.cart.lines.map((line) => [line.itemId, line.quantity])).toEqual([["afghani-chaap-bestseller", 1]]);
    expect(result.cart.subtotalMinor).toBe(45900);
  });

  it("composes a Mocha House order with two lattes and a brownie", async () => {
    const { service } = makeService();
    const { sessionId } = await service.start("mocha-house");
    const result = await service.composeText(sessionId, "two large oat milk lattes and a brownie");
    expect(result.status).toBe("applied");
    expect(result.cart.lines.map((line) => [line.itemId, line.quantity, line.options.map((option) => option.id)])).toEqual([
      ["hot-latte", 2, ["large", "oat"]],
      ["chocolate-brownie", 1, []],
    ]);
    expect(result.cart.subtotalMinor).toBe(90000);
  });

  it("reproduces the incremental draft when the same phrases form the pad text", async () => {
    const { service } = makeService(sadakMenu);
    const phrases = [
      "I'd like a full afghani chaap with a sweet lassi",
      "Make it two",
      "Add a chaap tikka roll with roomali",
      "Add a sweet lassi",
      "Remove the sweet lassi",
    ];
    const incremental = await service.start("sadak-chaap");
    let lastCart = incremental.cart;
    for (const phrase of phrases) lastCart = (await service.submitText(incremental.sessionId, phrase)).cart;

    const padded = await service.start("sadak-chaap");
    const composed = await service.composeText(padded.sessionId, phrases.join(", "));
    expect(composed.status).toBe("applied");
    const shape = (cart: typeof lastCart) =>
      cart.lines.map((line) => ({
        itemId: line.itemId,
        quantity: line.quantity,
        options: line.options.map((option) => option.id),
        total: line.lineTotalMinor,
      }));
    expect(shape(composed.cart)).toEqual(shape(lastCart));
    expect(composed.cart.subtotalMinor).toBe(lastCart.subtotalMinor);
  });
});

describe("rule-based voice ordering flow", () => {
  it("handles the demo script end to end", async () => {
    const { service, orders } = makeService();
    const { sessionId } = await service.start("mocha-house");
    const turns: TurnResult[] = [];
    turns.push(await service.submitText(sessionId, "I'd like a large oat milk latte"));
    turns.push(await service.submitText(sessionId, "Add an extra shot"));
    turns.push(await service.submitText(sessionId, "Make it two"));
    turns.push(await service.submitText(sessionId, "I'll take a brownie"));
    turns.push(await service.submitText(sessionId, "Remove the brownie"));
    turns.push(await service.submitText(sessionId, "Another latte"));
    turns.push(await service.submitText(sessionId, "That's all"));

    expect(turns.map((turn) => turn.status)).toEqual(["applied", "applied", "applied", "applied", "applied", "applied", "confirmed"]);
    expect(turns[0]?.cart.lines[0]).toMatchObject({ itemId: "hot-latte", quantity: 1, unitPriceMinor: 36000 });
    expect(turns[0]?.cart.lines[0]?.options.map((option) => option.id)).toEqual(["large", "oat"]);
    expect(turns[1]?.cart.lines[0]?.options.map((option) => option.id)).toEqual(["large", "oat", "extra-shot"]);
    expect(turns[1]?.cart.subtotalMinor).toBe(40000);
    expect(turns[2]?.cart.lines[0]?.quantity).toBe(2);
    expect(turns[2]?.cart.subtotalMinor).toBe(80000);
    expect(turns[3]?.cart.lines).toHaveLength(2);
    expect(turns[3]?.cart.subtotalMinor).toBe(98000);
    expect(turns[4]?.cart.lines).toHaveLength(1);
    expect(turns[4]?.cart.subtotalMinor).toBe(80000);
    expect(turns[5]?.cart.lines[0]?.quantity).toBe(3);
    expect(turns[5]?.cart.subtotalMinor).toBe(120000);
    expect(turns[6]?.order).toEqual({ externalId: "order-001", totalMinor: 120000, currency: "INR" });
    expect(turns[6]?.cart.lines).toEqual([]);
    expect(orders.orders).toHaveLength(1);
  });

  it("treats a terse item phrase as an add, not a modification", async () => {
    const { service } = makeService();
    const { sessionId } = await service.start("mocha-house");
    const result = await service.submitText(sessionId, "large oat milk latte");
    expect(result.status).toBe("applied");
    expect(result.cart.lines[0]?.options.map((option) => option.id)).toEqual(["large", "oat"]);
    expect(result.cart.subtotalMinor).toBe(36000);
  });

  it("fills the default size for a plain chai", async () => {
    const { service } = makeService();
    const { sessionId } = await service.start("mocha-house");
    const result = await service.submitText(sessionId, "I'd like a masala chai");
    expect(result.cart.lines[0]?.options.map((option) => option.id)).toEqual(["medium"]);
    expect(result.cart.subtotalMinor).toBe(16000);
  });

  it("changes one option and removes an option", async () => {
    const { service } = makeService();
    const { sessionId } = await service.start("mocha-house");
    await service.submitText(sessionId, "I'd like a large oat milk latte");
    const changed = await service.submitText(sessionId, "make it a small latte");
    expect(changed.status).toBe("applied");
    expect(changed.cart.lines[0]?.options.map((option) => option.id)).toEqual(["small", "oat"]);
    const noOat = await service.submitText(sessionId, "without oat milk");
    expect(noOat.status).toBe("applied");
    expect(noOat.cart.lines[0]?.options.map((option) => option.id)).toEqual(["small", "whole"]);
    const noShot = await service.submitText(sessionId, "no extra shot");
    expect(noShot.status).toBe("unchanged");
    expect(noShot.replyText).not.toContain("Updated your order");
    expect(noShot.cart.lines[0]?.options.map((option) => option.id)).toEqual(["small", "whole"]);
  });

  it("removes an option from a multi-select group", async () => {
    const { service } = makeService();
    const { sessionId } = await service.start("mocha-house");
    const added = await service.submitText(sessionId, "I'd like a mocha with vanilla and caramel");
    expect(added.status).toBe("applied");
    expect(added.cart.lines[0]?.options.map((option) => option.id)).toEqual(["medium", "whole", "vanilla", "caramel"]);
    const removed = await service.submitText(sessionId, "without caramel");
    expect(removed.status).toBe("applied");
    expect(removed.cart.lines[0]?.options.map((option) => option.id)).toEqual(["medium", "whole", "vanilla"]);
  });

  it("handles two items in one spoken sentence, and clarifies vague speech", async () => {
    const { service } = makeService();
    const { sessionId } = await service.start("mocha-house");
    const vague = await service.submitText(sessionId, "hmm the usual");
    expect(vague.status).toBe("clarified");
    const multi = await service.submitText(sessionId, "I'll take a latte and a brownie");
    expect(multi.status).toBe("applied");
    expect(multi.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual(["1x hot-latte", "1x chocolate-brownie"]);
    expect(multi.cart.subtotalMinor).toBe(46000);
  });

  it("clarifies when removing an item that is not in the draft", async () => {
    const { service } = makeService();
    const { sessionId } = await service.start("mocha-house");
    const result = await service.submitText(sessionId, "Remove the brownie");
    expect(result.status).toBe("clarified");
  });

  it("asks for audio input to be configured when no speech adapter exists", async () => {
    const { service } = makeService();
    const { sessionId } = await service.start("mocha-house");
    await expect(
      service.submitAudio(sessionId, { bytes: new Uint8Array([1]), mimeType: "audio/webm", fileName: "clip.webm" }),
    ).rejects.toBeInstanceOf(AdapterNotConfiguredError);
  });

  it("cancels the order", async () => {
    const { service } = makeService();
    const { sessionId } = await service.start("mocha-house");
    await service.submitText(sessionId, "a brownie");
    const result = await service.submitText(sessionId, "cancel my order");
    expect(result.status).toBe("cancelled");
    expect(result.cart.lines).toEqual([]);
  });
});

describe("Sadak Chaap seed menu with the local parser", () => {
  it("adds a terse item phrase with an option and no add hint", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const full = await service.submitText(sessionId, "full afghani chaap");
    expect(full.status).toBe("applied");
    expect(full.intent).toBe("ADD_ITEM");
    expect(full.cart.lines[0]?.itemId).toBe("afghani-chaap-bestseller");
    expect(full.cart.lines[0]?.options.map((option) => option.id)).toEqual(["afghani-chaap-bestseller--quantity--full-12pcs"]);
    expect(full.cart.subtotalMinor).toBe(45900);
  });

  it("defaults a variant to Half, then applies Full and a quantity", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const added = await service.submitText(sessionId, "I'd like an afghani chaap");
    expect(added.status).toBe("applied");
    expect(added.cart.lines[0]?.itemId).toBe("afghani-chaap-bestseller");
    expect(added.cart.lines[0]?.options.map((option) => option.id)).toEqual(["afghani-chaap-bestseller--quantity--half-6pcs"]);
    expect(added.cart.subtotalMinor).toBe(25900);

    const full = await service.submitText(sessionId, "Make it full");
    expect(full.status).toBe("applied");
    expect(full.cart.lines[0]?.options.map((option) => option.id)).toEqual(["afghani-chaap-bestseller--quantity--full-12pcs"]);
    expect(full.cart.subtotalMinor).toBe(45900);

    const two = await service.submitText(sessionId, "Make it two");
    expect(two.cart.lines[0]?.quantity).toBe(2);
    expect(two.cart.subtotalMinor).toBe(91800);
  });

  it("applies a roll choice and handles a standalone drink line", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const roll = await service.submitText(sessionId, "I'll take a chaap tikka roll with roomali");
    expect(roll.status).toBe("applied");
    expect(roll.cart.lines[0]?.options.map((option) => option.id)).toEqual(["chaap-tikka-roll--choice-of-roll--roomali"]);
    expect(roll.cart.subtotalMinor).toBe(30900);

    const drink = await service.submitText(sessionId, "Add a sweet lassi");
    expect(drink.cart.lines).toHaveLength(2);
    expect(drink.cart.lines[1]?.itemId).toBe("sweet-lassi");
    expect(drink.cart.subtotalMinor).toBe(46800);

    const removed = await service.submitText(sessionId, "Remove the sweet lassi");
    expect(removed.status).toBe("applied");
    expect(removed.cart.lines).toHaveLength(1);
    expect(removed.cart.subtotalMinor).toBe(30900);
  });

  it("applies add-ons after with, including names that match standalone items", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const biryani = await service.submitText(sessionId, "I'd like a paneer makhani biryani with sweet lassi and boondi raita");
    expect(biryani.status).toBe("applied");
    expect(biryani.cart.lines[0]?.itemId).toBe("paneer-makhani-biryani-chefs-special");
    expect(biryani.cart.lines[0]?.options.map((option) => option.id)).toEqual([
      "paneer-makhani-biryani-chefs-special--beverages--sweet-lassi-300-ml",
      "paneer-makhani-biryani-chefs-special--sides--boondi-raita-250ml",
    ]);
    expect(biryani.cart.subtotalMinor).toBe(69300);

    const noRaita = await service.submitText(sessionId, "Remove the boondi raita");
    expect(noRaita.status).toBe("applied");
    expect(noRaita.cart.lines[0]?.options.map((option) => option.id)).toEqual([
      "paneer-makhani-biryani-chefs-special--beverages--sweet-lassi-300-ml",
    ]);
    expect(noRaita.cart.subtotalMinor).toBe(60800);

    const noLassi = await service.submitText(sessionId, "without sweet lassi");
    expect(noLassi.status).toBe("applied");
    expect(noLassi.cart.lines[0]?.options).toEqual([]);
    expect(noLassi.cart.subtotalMinor).toBe(46900);
  });

  it("applies a preparation choice and an optional add-on to a chaap", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const added = await service.submitText(sessionId, "I'd like a malai chaap with vegan");
    expect(added.status).toBe("applied");
    expect(added.cart.lines[0]?.options.map((option) => option.id)).toEqual([
      "malai-chaap--quantity--half-6pcs",
      "malai-chaap--choice-of-preparation--vegan",
    ]);
    expect(added.cart.subtotalMinor).toBe(28900);

    const full = await service.submitText(sessionId, "Make it full");
    expect(full.cart.subtotalMinor).toBe(48900);

    const onions = await service.submitText(sessionId, "Add extra creamy onions");
    expect(onions.status).toBe("applied");
    expect(onions.cart.subtotalMinor).toBe(55800);

    const noOnions = await service.submitText(sessionId, "Remove extra creamy onions");
    expect(noOnions.cart.subtotalMinor).toBe(48900);
  });

  it("clarifies unavailable items and applies two separate spoken items", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const soldOut = await service.submitText(sessionId, "I'd like a hakka noodles meal box");
    expect(soldOut.status).toBe("clarified");
    expect(soldOut.replyText).toBe("Sorry, that item is not available right now.");
    const twoItems = await service.submitText(sessionId, "I'll take a chaap tikka roll and a sweet lassi");
    expect(twoItems.status).toBe("applied");
    expect(twoItems.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual([
      "1x chaap-tikka-roll",
      "1x sweet-lassi",
    ]);
    expect(twoItems.cart.subtotalMinor).toBe(44800);
  });
});

describe("local parser intelligence", () => {
  it("tolerates a small spelling error in a dish name", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const result = await service.submitText(sessionId, "I'd like a malai chap");
    expect(result.status).toBe("applied");
    expect(result.cart.lines.map((line) => line.itemId)).toEqual(["malai-chaap"]);
  });

  it("resolves a typo plus a size option and a quantity", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const result = await service.submitText(sessionId, "2 full afghani chap");
    expect(result.status).toBe("applied");
    expect(result.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual(["2x afghani-chaap-bestseller"]);
    expect(result.cart.subtotalMinor).toBe(91800);
  });

  it("asks the guest to choose when a short name fits several dishes", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const result = await service.submitText(sessionId, "I'd like a lassi");
    expect(result.status).toBe("clarified");
    expect(result.cart.lines).toEqual([]);
    expect(result.clarification?.reason).toBe("AMBIGUOUS_ITEM");
    expect(result.clarification?.sourceText).toBe("lassi");
    expect(result.clarification?.candidates.map((candidate) => candidate.id).sort()).toEqual(["mango-lassi", "sweet-lassi"]);
    expect(result.replyText).toContain("Which one");
  });

  it("prefers the dish already in the order when removing an ambiguous short name", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const added = await service.submitText(sessionId, "I'll take a sweet lassi");
    expect(added.status).toBe("applied");
    const removed = await service.submitText(sessionId, "Remove the lassi");
    expect(removed.status).toBe("applied");
    expect(removed.cart.lines).toEqual([]);
  });

  it("understands Hinglish and Devanagari numbers", async () => {
    const { service } = makeService(sadakMenu);
    const hinglish = await service.start("sadak-chaap");
    const order = await service.submitText(hinglish.sessionId, "do full afghani chaap aur ek sweet lassi");
    expect(order.status).toBe("applied");
    expect(order.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual([
      "2x afghani-chaap-bestseller",
      "1x sweet-lassi",
    ]);

    const devanagari = await service.start("sadak-chaap");
    const two = await service.submitText(devanagari.sessionId, "दो sweet lassi");
    expect(two.status).toBe("applied");
    expect(two.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual(["2x sweet-lassi"]);
  });

  it("does not read the English helper verb 'do' as a Hindi quantity", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const result = await service.submitText(sessionId, "do you have a lassi");
    expect(result.status).toBe("clarified");
    expect(result.clarification?.reason).toBe("AMBIGUOUS_ITEM");
    expect(result.cart.lines).toEqual([]);
  });

  it("lowers a quantity with 'remove one' instead of dropping the whole line", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    await service.submitText(sessionId, "2 full afghani chaap");
    const result = await service.submitText(sessionId, "remove one afghani chaap");
    expect(result.status).toBe("applied");
    expect(result.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual(["1x afghani-chaap-bestseller"]);
  });

  it("applies a clear spoken item and asks about the unknown one", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const result = await service.submitText(sessionId, "one full afghani chaap and a pepsi");
    expect(result.status).toBe("clarified");
    expect(result.cart.lines.map((line) => line.itemId)).toEqual(["afghani-chaap-bestseller"]);
    expect(result.clarification?.partial).toBe(true);
    expect(result.clarification?.reason).toBe("UNKNOWN_ITEM");
    expect(result.clarification?.sourceText).toBe("pepsi");
    expect(result.replyText).toContain("Added Afghani Chaap (bestseller).");
    expect(result.replyText).toContain("pepsi");
  });

  it("offers the matching cola options when a short drink name is ambiguous", async () => {
    const { service } = makeService(sadakMenu);
    const { sessionId } = await service.start("sadak-chaap");
    const order = await service.submitText(sessionId, "one full afghani chaap");
    expect(order.status).toBe("applied");
    const result = await service.submitText(sessionId, "and a coke");
    expect(result.status).toBe("clarified");
    expect(result.clarification?.reason).toBe("AMBIGUOUS_ITEM");
    expect(result.clarification?.candidates.map((candidate) => candidate.id).sort()).toEqual([
      "coke-can-330ml",
      "diet-coke-330ml",
    ]);
    expect(result.cart.lines.map((line) => line.itemId)).toEqual(["afghani-chaap-bestseller"]);
  });

  it("treats no followed by an option name as a choice on the coffee menu", async () => {
    const { service } = makeService(coffeeMenu);
    const first = await service.start("thela-coffee");
    const added = await service.composeText(first.sessionId, "cold brew with no ice");
    expect(added.status).toBe("applied");
    expect(added.cart.lines[0]?.options.map((option) => option.id)).toContain("ice-none");
    expect(added.cart.lines[0]?.options.map((option) => option.id)).toContain("cold-milk-none");

    const second = await service.start("thela-coffee");
    await service.composeText(second.sessionId, "flat white with regular sugar and oat milk");
    const changed = await service.submitText(second.sessionId, "make it no sugar");
    expect(changed.status).toBe("applied");
    expect(changed.cart.lines[0]?.options.map((option) => option.id)).toContain("sweet-none");
    expect(changed.cart.lines[0]?.options.map((option) => option.id)).toContain("milk-oat");

    const third = await service.start("thela-coffee");
    await service.composeText(third.sessionId, "flat white with regular sugar");
    const cleared = await service.submitText(third.sessionId, "no sugar");
    expect(cleared.status).toBe("applied");
    expect(cleared.cart.lines[0]?.options.map((option) => option.id)).toContain("sweet-none");
    const lessSweet = await service.submitText(third.sessionId, "light sugar");
    expect(lessSweet.status).toBe("applied");
    expect(lessSweet.cart.lines[0]?.options.map((option) => option.id)).toContain("sweet-light");
  });

  it("still removes an option with an explicit remove or without phrase", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    await service.composeText(sessionId, "flat white with oat milk");
    const without = await service.submitText(sessionId, "without oat milk");
    expect(without.status).toBe("applied");
    expect(without.cart.lines[0]?.options.map((option) => option.id)).toContain("milk-whole");
    const removed = await service.submitText(sessionId, "remove the flat white");
    expect(removed.status).toBe("applied");
    expect(removed.cart.lines).toEqual([]);
  });
});

describe("Thela Coffee follow-up references and order focus", () => {
  const optionNames = (line: { options: Array<{ groupId: string; name: string }> }, groupId: string) =>
    line.options.find((option) => option.groupId === groupId)?.name;

  it("makes a flat white two and charges ₹520", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    const first = await service.submitText(sessionId, "A flat white");
    expect(first.status).toBe("applied");
    expect(first.cart.focusLineId).toBe("line-1");
    expect(first.cart.subtotalMinor).toBe(26000);

    const second = await service.submitText(sessionId, "Make it two");
    expect(second.status).toBe("applied");
    expect(second.cart.lines).toHaveLength(1);
    expect(second.cart.lines[0]?.quantity).toBe(2);
    expect(second.cart.subtotalMinor).toBe(52000);
  });

  it("rebuilds the same quantity change from the full pad text", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    const result = await service.composeText(sessionId, "A flat white, Make it two");
    expect(result.status).toBe("applied");
    expect(result.cart.lines[0]?.quantity).toBe(2);
    expect(result.cart.subtotalMinor).toBe(52000);

    const removed = await service.composeText(sessionId, "A flat white");
    expect(removed.cart.lines[0]?.quantity).toBe(1);
    expect(removed.cart.subtotalMinor).toBe(26000);
  });

  it("changes only the referenced line and then removes the focused line with it", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    const base = "A flat white with regular sugar, and a cold brew with less ice";
    const added = await service.composeText(sessionId, base);
    expect(added.cart.lines.map((line) => line.itemId)).toEqual(["flat-white", "cold-brew"]);
    expect(optionNames(added.cart.lines[0]!, "sweetness")).toBe("Regular Sugar");
    expect(added.cart.focusLineId).toBe("line-2");

    const changed = await service.submitText(sessionId, "No sugar in the first");
    expect(changed.status).toBe("applied");
    expect(changed.cart.lines).toHaveLength(2);
    expect(optionNames(changed.cart.lines[0]!, "sweetness")).toBe("No Sugar");
    expect(optionNames(changed.cart.lines[1]!, "sweetness")).toBe("No Sugar");
    expect(changed.cart.lines[0]?.itemId).toBe("flat-white");
    expect(optionNames(changed.cart.lines[1]!, "ice")).toBe("Less Ice");
    expect(changed.cart.focusLineId).toBe("line-1");

    const removed = await service.submitText(sessionId, "Remove it");
    expect(removed.status).toBe("applied");
    expect(removed.cart.lines.map((line) => line.itemId)).toEqual(["cold-brew"]);
    expect(removed.cart.subtotalMinor).toBe(27000);

    const rebuiltSession = await service.start("thela-coffee");
    const rebuilt = await service.composeText(
      rebuiltSession.sessionId,
      `${base}, No sugar in the first, Remove it`,
    );
    expect(rebuilt.status).toBe("applied");
    expect(rebuilt.cart.lines.map((line) => line.itemId)).toEqual(["cold-brew"]);
    expect(rebuilt.cart.subtotalMinor).toBe(27000);
  });

  it("applies option edits and removal by ordinal in a three-drink order", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    const added = await service.composeText(
      sessionId,
      "A flat white with oat milk, a cold brew with less ice, and a cappuccino with regular sugar",
    );
    expect(added.cart.lines.map((line) => line.itemId)).toEqual(["flat-white", "cold-brew", "cappuccino"]);

    const removed = await service.submitText(sessionId, "Remove the first one");
    expect(removed.status).toBe("applied");
    expect(removed.cart.lines.map((line) => line.itemId)).toEqual(["cold-brew", "cappuccino"]);

    const changed = await service.submitText(sessionId, "No sugar in the second one");
    expect(changed.status).toBe("applied");
    expect(changed.cart.lines.map((line) => line.itemId)).toEqual(["cold-brew", "cappuccino"]);
    expect(changed.cart.lines).toHaveLength(2);
    expect(optionNames(changed.cart.lines[1]!, "sweetness")).toBe("No Sugar");
    expect(changed.cart.focusLineId).toBe("line-3");
  });

  it("targets another line with oat milk for the second", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    await service.composeText(
      sessionId,
      "A flat white with oat milk, a cold brew with less ice, and a cappuccino",
    );
    const changed = await service.submitText(sessionId, "Oat milk for the second");
    expect(changed.status).toBe("applied");
    expect(changed.cart.lines).toHaveLength(3);
    expect(optionNames(changed.cart.lines[0]!, "milk-hot")).toBe("Oat Milk");
    expect(optionNames(changed.cart.lines[1]!, "milk-cold")).toBe("Oat Milk");
    expect(changed.cart.lines[2]?.itemId).toBe("cappuccino");
    expect(changed.cart.focusLineId).toBe("line-2");
  });

  it("asks which flat white is meant and resolves the next short answer", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    const added = await service.composeText(
      sessionId,
      "A flat white with oat milk, and a flat white with whole milk",
    );
    expect(added.cart.lines).toHaveLength(2);
    expect(added.cart.subtotalMinor).toBe(57000);

    const asked = await service.submitText(sessionId, "Remove the flat white");
    expect(asked.status).toBe("clarified");
    expect(asked.replyText).toBe("Which Flat White should I remove?");
    expect(asked.clarification?.reason).toBe("AMBIGUOUS_LINE");
    expect(asked.clarification?.candidates.map((candidate) => candidate.id)).toEqual(["line-1", "line-2"]);
    expect(asked.clarification?.candidates.map((candidate) => candidate.label)).toEqual([
      "Flat White with Oat Milk",
      "Flat White with Whole Milk",
    ]);
    expect(asked.clarification?.candidates.map((candidate) => candidate.phrase)).toEqual([
      "remove the first one",
      "remove the second one",
    ]);
    expect(asked.cart.lines).toHaveLength(2);
    expect(asked.cart.subtotalMinor).toBe(57000);

    const answered = await service.submitText(sessionId, "the first one");
    expect(answered.status).toBe("applied");
    expect(answered.cart.lines.map((line) => line.itemId)).toEqual(["flat-white"]);
    expect(optionNames(answered.cart.lines[0]!, "milk-hot")).toBe("Whole Milk");
    expect(answered.cart.subtotalMinor).toBe(26000);
  });

  it("resolves a candidate phrase that replaces the unclear chunk in the pad", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    const base = "A flat white with oat milk, and a flat white with whole milk";
    const asked = await service.composeText(sessionId, `${base}, Remove the flat white`);
    expect(asked.status).toBe("clarified");
    expect(asked.clarification?.partial).toBe(true);
    expect(asked.clarification?.sourceText).toBe("remove the flat white");
    expect(asked.clarification?.candidates.map((candidate) => candidate.phrase)).toEqual([
      "remove the first one",
      "remove the second one",
    ]);
    expect(asked.cart.lines).toHaveLength(2);

    const phrase = asked.clarification?.candidates[1]?.phrase ?? "";
    const tapped = await service.composeText(sessionId, `${base}, ${phrase}`);
    expect(tapped.status).toBe("applied");
    expect(tapped.cart.lines.map((line) => line.itemId)).toEqual(["flat-white"]);
    expect(optionNames(tapped.cart.lines[0]!, "milk-hot")).toBe("Oat Milk");
    expect(tapped.cart.subtotalMinor).toBe(31000);
  });

  it("asks which flat white to remove with option labels that separate default from light sugar", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    const base = "Two flat whites with oat milk and no sugar, and a flat white with oat milk and light sugar";
    const placed = await service.composeText(sessionId, base);
    expect(placed.status).toBe("applied");
    expect(placed.cart.lines).toHaveLength(2);

    const asked = await service.composeText(sessionId, `${base}, Remove the flat white`);
    expect(asked.status).toBe("clarified");
    expect(asked.replyText).toBe("Which Flat White should I remove?");
    expect(asked.replyText).not.toContain("Added");
    expect(asked.clarification?.reason).toBe("AMBIGUOUS_LINE");
    expect(asked.clarification?.candidates.map((candidate) => candidate.label)).toEqual([
      "2× Flat White with Oat Milk, No Sugar",
      "Flat White with Oat Milk, Light Sugar",
    ]);
    expect(asked.clarification?.candidates.map((candidate) => candidate.phrase)).toEqual([
      "remove the first one",
      "remove the second one",
    ]);
    expect(asked.cart.subtotalMinor).toBe(93000);

    const first = asked.clarification?.candidates[0]?.phrase ?? "";
    const tapped = await service.composeText(sessionId, `${base}, ${first}`);
    expect(tapped.status).toBe("applied");
    expect(tapped.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual(["1x flat-white"]);
    expect(optionNames(tapped.cart.lines[0]!, "sweetness")).toBe("Light Sugar");
    expect(tapped.cart.subtotalMinor).toBe(31000);
  });

  it("does not announce an update when Make it two changes nothing", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    await service.composeText(sessionId, "A flat white");
    const first = await service.submitText(sessionId, "Make it two");
    expect(first.status).toBe("applied");
    expect(first.cart.lines[0]?.quantity).toBe(2);

    const spoken = await service.submitText(sessionId, "Make it two");
    expect(spoken.status).toBe("unchanged");
    expect(spoken.replyText).toBe("No change. Your total is ₹520.");
    expect(spoken.replyText).not.toContain("Order updated");
    expect(spoken.replyText).not.toContain("Updated your order");
    expect(spoken.cart.lines[0]?.quantity).toBe(2);
    expect(spoken.cart.subtotalMinor).toBe(52000);

    const composed = await service.composeText(sessionId, "A flat white, Make it two");
    expect(composed.status).toBe("unchanged");
    expect(composed.replyText).not.toContain("Order updated");
    expect(composed.cart.lines[0]?.quantity).toBe(2);
    expect(composed.cart.subtotalMinor).toBe(52000);
  });

  it("treats ordinal words as line references, never as another command", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    await service.composeText(sessionId, "A flat white, and a cappuccino");
    const changed = await service.submitText(sessionId, "Make the second one two");
    expect(changed.status).toBe("applied");
    expect(changed.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual([
      "1x flat-white",
      "2x cappuccino",
    ]);
    expect(changed.cart.focusLineId).toBe("line-2");
  });

  it("clones the focused line options for another, one more, and again", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    await service.composeText(sessionId, "A flat white with oat milk, and a cappuccino");
    const another = await service.submitText(sessionId, "Another one");
    expect(another.status).toBe("applied");
    expect(another.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual([
      "1x flat-white",
      "2x cappuccino",
    ]);
    expect(another.cart.focusLineId).toBe("line-2");

    const oneMore = await service.submitText(sessionId, "One more of the first one");
    expect(oneMore.status).toBe("applied");
    expect(oneMore.cart.lines.map((line) => `${line.quantity}x ${line.itemId}`)).toEqual([
      "2x flat-white",
      "2x cappuccino",
    ]);
    expect(optionNames(oneMore.cart.lines[0]!, "milk-hot")).toBe("Oat Milk");
    expect(oneMore.cart.subtotalMinor).toBe(2 * 31000 + 2 * 24000);

    const again = await service.submitText(sessionId, "Again");
    expect(again.status).toBe("applied");
    expect(again.cart.lines[0]?.quantity).toBe(3);
    expect(optionNames(again.cart.lines[0]!, "milk-hot")).toBe("Oat Milk");
  });

  it("removes the whole ordinal line even when its quantity is above one", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    await service.composeText(sessionId, "Two flat whites with oat milk, and a cold brew");
    const removed = await service.submitText(sessionId, "Remove the first one");
    expect(removed.status).toBe("applied");
    expect(removed.cart.lines.map((line) => line.itemId)).toEqual(["cold-brew"]);
  });

  it("keeps the draft unchanged and clarifies when a pronoun has no target", async () => {
    const { service } = makeService(coffeeMenu);
    const { sessionId } = await service.start("thela-coffee");
    const result = await service.submitText(sessionId, "Remove it");
    expect(result.status).toBe("clarified");
    expect(result.cart.lines).toEqual([]);
    expect(result.replyText).toBe("Your order is empty. Add an item first.");
  });
});
