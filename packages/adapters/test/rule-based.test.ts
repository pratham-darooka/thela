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
} from "@voice-kiosk/core";
import {
  InMemoryOrderSink,
  InMemorySessionStore,
  RuleBasedDecisionModel,
  RuleBasedLanguageModel,
} from "../src";

const samplePath = fileURLToPath(new URL("../../../examples/menus/mocha-house.json", import.meta.url));
const menu: Menu = parseMenu(JSON.parse(readFileSync(samplePath, "utf8")) as unknown);

function makeService() {
  const orders = new InMemoryOrderSink();
  const service = new KioskSessionService({
    menus: { get: async (menuId: string) => (menuId === menu.id ? menu : (() => { throw new Error(`missing ${menuId}`); })()) },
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
    expect(noShot.status).toBe("applied");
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

  it("clarifies with a model output error for vague or multi-item speech", async () => {
    const { service } = makeService();
    const { sessionId } = await service.start("mocha-house");
    const vague = await service.submitText(sessionId, "hmm the usual");
    expect(vague.status).toBe("clarified");
    const multi = await service.submitText(sessionId, "I'll take a latte and a brownie");
    expect(multi.status).toBe("clarified");
    expect(multi.replyText).toBe("Sorry, I did not catch that. Can you say it again?");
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
