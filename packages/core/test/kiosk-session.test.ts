import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AdapterNotConfiguredError,
  INTENT_QUESTION,
  KioskSessionService,
  MAX_ORDER_TEXT_LENGTH,
  MenuNotFoundError,
  ModelOutputError,
  ProviderError,
  SessionNotFoundError,
  parseMenu,
  type DecisionAnswer,
  type DecisionModel,
  type DecisionQuestion,
  type LanguageModel,
  type Menu,
  type MenuCatalog,
  type OrderPatch,
  type OrderSink,
  type OrderToPlace,
  type PlacedOrder,
  type ProposePatchInput,
  type ProposedPatch,
  type SessionStore,
  type SpeechToText,
  type StoredSession,
  type TextToSpeech,
} from "../src";

const samplePath = fileURLToPath(new URL("../../../examples/menus/mocha-house.json", import.meta.url));
const menu: Menu = parseMenu(JSON.parse(readFileSync(samplePath, "utf8")) as unknown);

const ADD_LATTE: OrderPatch = { operations: [{ op: "addLine", itemId: "hot-latte", quantity: 1, optionIds: [] }] };
const ADD_BROWNIE: OrderPatch = { operations: [{ op: "addLine", itemId: "chocolate-brownie", quantity: 1, optionIds: [] }] };

class FakeMenus implements MenuCatalog {
  async get(menuId: string): Promise<Menu> {
    if (menuId !== menu.id) throw new MenuNotFoundError(menuId);
    return menu;
  }
}

class FakeStore implements SessionStore {
  readonly sessions = new Map<string, StoredSession>();
  async load(id: string): Promise<StoredSession | undefined> {
    const session = this.sessions.get(id);
    return session ? structuredClone(session) : undefined;
  }
  async save(session: StoredSession): Promise<void> {
    this.sessions.set(session.id, structuredClone(session));
  }
}

class FakeDecision implements DecisionModel {
  readonly calls: Array<{ state: string; question: DecisionQuestion }> = [];
  constructor(private readonly answers: Array<string | Error>) {}
  async choose(state: string, question: DecisionQuestion): Promise<DecisionAnswer> {
    this.calls.push({ state, question });
    const next = this.answers.shift();
    if (next === undefined) throw new Error("No fake decision queued");
    if (next instanceof Error) throw next;
    return { choice: next, confidence: 1, probabilities: { [next]: 1 }, usage: { inputTokens: 10, outputTokens: 2 } };
  }
}

class FakeLanguage implements LanguageModel {
  readonly calls: ProposePatchInput[] = [];
  constructor(private readonly responses: Array<OrderPatch | ProposedPatch | Error>) {}
  async proposePatch(input: ProposePatchInput): Promise<ProposedPatch> {
    this.calls.push(input);
    const next = this.responses.shift();
    if (next === undefined) throw new Error("No fake patch queued");
    if (next instanceof Error) throw next;
    if ("patch" in next) return next;
    return { patch: next, usage: { inputTokens: 40, outputTokens: 8 } };
  }
}

class FakeOrders implements OrderSink {
  readonly placed: OrderToPlace[] = [];
  async place(order: OrderToPlace): Promise<PlacedOrder> {
    this.placed.push(structuredClone(order));
    return { externalId: `order-${String(this.placed.length).padStart(3, "0")}` };
  }
}

class FakeStt implements SpeechToText {
  readonly calls: number[] = [];
  constructor(private readonly text: string) {}
  async transcribe(): Promise<{ text: string; languageCode: string | null }> {
    this.calls.push(Date.now());
    return { text: this.text, languageCode: "en-IN" };
  }
}

class FakeTts implements TextToSpeech {
  readonly texts: string[] = [];
  fail = false;
  async synthesize(text: string): Promise<{ bytes: Uint8Array; mimeType: string }> {
    this.texts.push(text);
    if (this.fail) throw new Error("speech service is down");
    return { bytes: new Uint8Array([1, 2, 3]), mimeType: "audio/mpeg" };
  }
}

type SetupOptions = {
  intents?: Array<string | Error>;
  patches?: Array<OrderPatch | ProposedPatch | Error>;
  stt?: SpeechToText;
  tts?: TextToSpeech;
};

async function setup(options: SetupOptions = {}) {
  const store = new FakeStore();
  const decision = new FakeDecision(options.intents ?? []);
  const language = new FakeLanguage(options.patches ?? []);
  const orders = new FakeOrders();
  const service = new KioskSessionService({
    menus: new FakeMenus(),
    store,
    decision,
    language,
    orders,
    ...(options.stt ? { speechToText: options.stt } : {}),
    ...(options.tts ? { textToSpeech: options.tts } : {}),
  });
  const started = await service.start("mocha-house");
  return { service, store, decision, language, orders, sessionId: started.sessionId, started };
}

describe("KioskSessionService.start", () => {
  it("creates a stored session with an empty cart", async () => {
    const { started, store } = await setup();
    expect(started.sessionId).toBeTruthy();
    expect(started.menuId).toBe("mocha-house");
    expect(started.cart).toEqual({ lines: [], itemCount: 0, subtotalMinor: 0, currency: "INR" });
    expect(store.sessions.get(started.sessionId)?.draft.lines).toEqual([]);
  });

  it("rejects an unknown menu", async () => {
    const service = new KioskSessionService({
      menus: new FakeMenus(),
      store: new FakeStore(),
      decision: new FakeDecision([]),
      language: new FakeLanguage([]),
      orders: new FakeOrders(),
    });
    await expect(service.start("missing")).rejects.toBeInstanceOf(MenuNotFoundError);
  });
});

describe("KioskSessionService.submitText", () => {
  it("applies an order change and records timings and usage", async () => {
    const { service, sessionId, store, decision, language, orders } = await setup({
      intents: ["ADD_ITEM"],
      patches: [ADD_LATTE],
    });
    const result = await service.submitText(sessionId, "  a latte please ");
    expect(result.status).toBe("applied");
    expect(result.intent).toBe("ADD_ITEM");
    expect(result.transcript).toBe("a latte please");
    expect(result.cart.lines[0]?.itemId).toBe("hot-latte");
    expect(result.cart.subtotalMinor).toBe(28000);
    expect(result.replyText).toBe("Added Hot Latte. Your total is ₹280. Tap Confirm order or say confirm.");
    expect(result.usage).toEqual({ inputTokens: 50, outputTokens: 10 });
    expect(result.warnings).toEqual([]);
    expect(result.timingsMs.total).toBeGreaterThanOrEqual(0);
    expect(decision.calls[0]?.state).toBe("a latte please");
    expect(decision.calls[0]?.question).toBe(INTENT_QUESTION);
    expect(language.calls[0]?.draft.lines).toEqual([]);
    expect(store.sessions.get(sessionId)?.draft.lines).toHaveLength(1);
    expect(orders.placed).toHaveLength(0);
  });

  it("returns a clarification when the model output cannot be read", async () => {
    const { service, sessionId, store } = await setup({
      intents: ["ADD_ITEM"],
      patches: [new ModelOutputError("llm", "not json")],
    });
    const result = await service.submitText(sessionId, "uhh something");
    expect(result.status).toBe("clarified");
    expect(result.replyText).toBe("Sorry, I did not catch that. Can you say it again?");
    expect(result.cart.lines).toEqual([]);
    expect(store.sessions.get(sessionId)?.draft.lines).toEqual([]);
  });

  it("returns a clarification when the patch breaks a menu rule, after one retry with feedback", async () => {
    const { service, sessionId, store, orders, language } = await setup({
      intents: ["ADD_ITEM"],
      patches: [
        { operations: [{ op: "addLine", itemId: "pizza", quantity: 1, optionIds: [] }] },
        { operations: [{ op: "addLine", itemId: "pizza", quantity: 1, optionIds: [] }] },
      ],
    });
    const result = await service.submitText(sessionId, "a pizza");
    expect(result.status).toBe("clarified");
    expect(result.replyText).toBe("Sorry, I could not find that item on the menu.");
    expect(result.cart.lines).toEqual([]);
    expect(store.sessions.get(sessionId)?.draft.lines).toEqual([]);
    expect(orders.placed).toHaveLength(0);
    expect(language.calls).toHaveLength(2);
    expect(language.calls[1]?.feedback).toContain("UNKNOWN_ITEM");
  });

  it("applies a corrected patch from the retry round", async () => {
    const { service, sessionId, language } = await setup({
      intents: ["ADD_ITEM"],
      patches: [
        { operations: [{ op: "addLine", itemId: "pizza", quantity: 1, optionIds: [] }] },
        ADD_BROWNIE,
      ],
    });
    const result = await service.submitText(sessionId, "a brownie");
    expect(result.status).toBe("applied");
    expect(result.cart.lines.map((line) => line.itemId)).toEqual(["chocolate-brownie"]);
    expect(language.calls[1]?.feedback).toContain("pizza");
  });

  it("returns structured clarification candidates and leaves the draft unchanged", async () => {
    const { service, sessionId, store } = await setup({
      intents: ["ADD_ITEM"],
      patches: [
        {
          patch: { operations: [] },
          usage: { inputTokens: 20, outputTokens: 5 },
          clarification: {
            message: "Did you mean Hot Latte or Iced Latte?",
            reason: "AMBIGUOUS_ITEM",
            sourceText: "latte",
            candidates: [
              { id: "hot-latte", label: "Hot Latte", phrase: "Hot Latte" },
              { id: "iced-latte", label: "Iced Latte", phrase: "Iced Latte" },
            ],
          },
        },
      ],
    });
    const result = await service.submitText(sessionId, "a latte");
    expect(result.status).toBe("clarified");
    expect(result.replyText).toBe("Did you mean Hot Latte or Iced Latte?");
    expect(result.cart.lines).toEqual([]);
    expect(result.clarification).toEqual({
      reason: "AMBIGUOUS_ITEM",
      sourceText: "latte",
      candidates: [
        { id: "hot-latte", label: "Hot Latte", phrase: "Hot Latte" },
        { id: "iced-latte", label: "Iced Latte", phrase: "Iced Latte" },
      ],
    });
    expect(store.sessions.get(sessionId)?.draft.lines).toEqual([]);
    expect(store.sessions.get(sessionId)?.pendingChoice).toBeUndefined();
  });

  it("applies the clear part of a request and asks about the rest", async () => {
    const { service, sessionId, store } = await setup({
      patches: [
        {
          patch: ADD_LATTE,
          usage: { inputTokens: 30, outputTokens: 9 },
          clarification: {
            message: "Added Hot Latte. Did you mean Mocha or Hot Chocolate?",
            reason: "AMBIGUOUS_ITEM",
            sourceText: "mocha",
            candidates: [{ id: "mocha", label: "Cafe Mocha", phrase: "Cafe Mocha" }],
          },
        },
      ],
    });
    const result = await service.composeText(sessionId, "a latte and a mocha");
    expect(result.status).toBe("clarified");
    expect(result.replyText).toBe("Added Hot Latte. Did you mean Mocha or Hot Chocolate?");
    expect(result.cart.lines.map((line) => line.itemId)).toEqual(["hot-latte"]);
    expect(result.clarification?.partial).toBe(true);
    expect(result.clarification?.candidates[0]?.id).toBe("mocha");
    expect(store.sessions.get(sessionId)?.draft.lines.map((line) => line.itemId)).toEqual(["hot-latte"]);
  });

  it("hands questions to the OTHER reply without calling the language model", async () => {
    const { service, sessionId, language } = await setup({ intents: ["OTHER"] });
    const result = await service.submitText(sessionId, "what is good here?");
    expect(result.status).toBe("other");
    expect(result.intent).toBe("OTHER");
    expect(result.replyText).toBe("I can add, change, or remove items. Tell me what you would like to order.");
    expect(language.calls).toHaveLength(0);
  });

  it("treats an unknown intent label as OTHER", async () => {
    const { service, sessionId, language } = await setup({ intents: ["DANCE"] });
    const result = await service.submitText(sessionId, "dance");
    expect(result.intent).toBe("OTHER");
    expect(language.calls).toHaveLength(0);
  });

  it("rejects empty and overlong text before calling any model", async () => {
    const { service, sessionId, decision } = await setup();
    const empty = await service.submitText(sessionId, "   ");
    expect(empty.status).toBe("clarified");
    expect(empty.replyText).toBe("I did not catch that. Please tell me what you would like to order.");
    const long = await service.submitText(sessionId, "a".repeat(501));
    expect(long.status).toBe("clarified");
    expect(decision.calls).toHaveLength(0);
  });

  it("propagates provider failures and unknown sessions", async () => {
    const providerDown = await setup({
      intents: ["ADD_ITEM"],
      patches: [new ProviderError("llm", "HTTP 503", 503)],
    });
    await expect(providerDown.service.submitText(providerDown.sessionId, "a latte")).rejects.toBeInstanceOf(ProviderError);
    const ok = await setup();
    await expect(ok.service.submitText("nope", "a latte")).rejects.toBeInstanceOf(SessionNotFoundError);
  });

  it("cancels the order by voice", async () => {
    const { service, sessionId, store, language } = await setup({ intents: ["CANCEL_ORDER"] });
    const result = await service.submitText(sessionId, "cancel everything");
    expect(result.status).toBe("cancelled");
    expect(result.replyText).toBe("Order cleared. What would you like to order?");
    expect(result.cart.lines).toEqual([]);
    expect(language.calls).toHaveLength(0);
    expect(store.sessions.get(sessionId)?.draft.lines).toEqual([]);
  });

  it("asks for items when the guest confirms an empty order", async () => {
    const { service, sessionId, orders } = await setup({ intents: ["CONFIRM_ORDER"] });
    const result = await service.submitText(sessionId, "that's all");
    expect(result.status).toBe("clarified");
    expect(result.intent).toBe("CONFIRM_ORDER");
    expect(result.replyText).toBe("Your order is empty. Please add an item first.");
    expect(orders.placed).toHaveLength(0);
  });

  it("places the order on a spoken confirm and starts a fresh draft", async () => {
    const { service, sessionId, store, orders } = await setup({
      intents: ["ADD_ITEM", "CONFIRM_ORDER"],
      patches: [ADD_BROWNIE],
    });
    await service.submitText(sessionId, "a brownie");
    const confirmed = await service.submitText(sessionId, "that's all");
    expect(confirmed.status).toBe("confirmed");
    expect(confirmed.order).toEqual({ externalId: "order-001", totalMinor: 18000, currency: "INR" });
    expect(confirmed.cart.lines).toEqual([]);
    expect(confirmed.replyText).toBe("Order placed. Your order number is order-001.");
    expect(orders.placed[0]?.subtotalMinor).toBe(18000);
    expect(orders.placed[0]?.lines[0]?.itemId).toBe("chocolate-brownie");
    expect(store.sessions.get(sessionId)?.draft.lines).toEqual([]);
  });
});

describe("KioskSessionService.submitAudio", () => {
  it("needs a speech adapter", async () => {
    const { service, sessionId } = await setup();
    await expect(
      service.submitAudio(sessionId, { bytes: new Uint8Array([1]), mimeType: "audio/webm", fileName: "clip.webm" }),
    ).rejects.toBeInstanceOf(AdapterNotConfiguredError);
  });

  it("transcribes audio and runs the same turn pipeline", async () => {
    const stt = new FakeStt("a brownie");
    const { service, sessionId } = await setup({ stt, intents: ["ADD_ITEM"], patches: [ADD_BROWNIE] });
    const result = await service.submitAudio(sessionId, {
      bytes: new Uint8Array([1, 2]),
      mimeType: "audio/webm",
      fileName: "clip.webm",
    });
    expect(stt.calls).toHaveLength(1);
    expect(result.transcript).toBe("a brownie");
    expect(result.status).toBe("applied");
    expect(result.cart.lines[0]?.itemId).toBe("chocolate-brownie");
    expect(result.timingsMs.speechToText).toBeGreaterThanOrEqual(0);
  });

  it("asks the guest to repeat when the transcript is empty", async () => {
    const { service, sessionId, decision } = await setup({ stt: new FakeStt("   ") });
    const result = await service.submitAudio(sessionId, {
      bytes: new Uint8Array([1]),
      mimeType: "audio/webm",
      fileName: "clip.webm",
    });
    expect(result.status).toBe("clarified");
    expect(result.replyText).toBe("I did not catch that. Please tell me what you would like to order.");
    expect(decision.calls).toHaveLength(0);
  });
});

describe("KioskSessionService.previewText", () => {
  it("previews a change without saving the draft, placing an order, or speaking", async () => {
    const tts = new FakeTts();
    const { service, sessionId, store, orders } = await setup({
      intents: ["ADD_ITEM", "ADD_ITEM"],
      patches: [ADD_LATTE, ADD_BROWNIE],
      tts,
    });
    const applied = await service.submitText(sessionId, "a latte");
    expect(applied.status).toBe("applied");
    const before = structuredClone(store.sessions.get(sessionId));
    const spokenBefore = tts.texts.length;

    const preview = await service.previewText(sessionId, "  a brownie ");
    expect(preview).toEqual({
      sessionId,
      transcript: "a brownie",
      applied: true,
      cart: {
        lines: expect.arrayContaining([
          expect.objectContaining({ itemId: "hot-latte", quantity: 1 }),
          expect.objectContaining({ itemId: "chocolate-brownie", quantity: 1 }),
        ]),
        itemCount: 2,
        subtotalMinor: 46000,
        currency: "INR",
        focusLineId: "line-2",
      },
    });
    expect(store.sessions.get(sessionId)).toEqual(before);
    expect(orders.placed).toHaveLength(0);
    expect(tts.texts).toHaveLength(spokenBefore);
  });

  it("never places or clears an order from a preview of confirm or cancel", async () => {
    const tts = new FakeTts();
    const { service, sessionId, store, orders, decision } = await setup({
      intents: ["ADD_ITEM", "CONFIRM_ORDER", "CANCEL_ORDER"],
      patches: [ADD_BROWNIE],
      tts,
    });
    await service.submitText(sessionId, "a brownie");
    const before = structuredClone(store.sessions.get(sessionId));

    const confirmPreview = await service.previewText(sessionId, "confirm");
    expect(confirmPreview.applied).toBe(false);
    expect(confirmPreview.cart.lines.map((line) => line.itemId)).toEqual(["chocolate-brownie"]);
    const cancelPreview = await service.previewText(sessionId, "cancel everything");
    expect(cancelPreview.applied).toBe(false);
    expect(cancelPreview.cart.lines.map((line) => line.itemId)).toEqual(["chocolate-brownie"]);

    expect(store.sessions.get(sessionId)).toEqual(before);
    expect(orders.placed).toHaveLength(0);
    expect(tts.texts).toHaveLength(1);
    expect(decision.calls.map((call) => call.state)).toEqual(["a brownie", "confirm", "cancel everything"]);
  });

  it("keeps the clear part of a partial preview and ignores unclear or empty phrases", async () => {
    const { service, sessionId, store } = await setup({
      intents: ["ADD_ITEM", "ADD_ITEM", "ADD_ITEM"],
      patches: [
        {
          patch: ADD_LATTE,
          usage: { inputTokens: 20, outputTokens: 4 },
          clarification: {
            message: "Added Hot Latte. Did you mean Mocha or Hot Chocolate?",
            reason: "AMBIGUOUS_ITEM",
            sourceText: "mocha",
            candidates: [{ id: "mocha", label: "Cafe Mocha", phrase: "Cafe Mocha" }],
          },
        },
        {
          patch: { operations: [] },
          usage: { inputTokens: 20, outputTokens: 4 },
          clarification: {
            message: "Did you mean Hot Latte or Iced Latte?",
            reason: "AMBIGUOUS_ITEM",
            sourceText: "latte",
            candidates: [{ id: "hot-latte", label: "Hot Latte", phrase: "Hot Latte" }],
          },
        },
        new ModelOutputError("llm", "not json"),
      ],
    });
    const partial = await service.previewText(sessionId, "a latte and a mocha");
    expect(partial.applied).toBe(true);
    expect(partial.cart.lines.map((line) => line.itemId)).toEqual(["hot-latte"]);

    const clarified = await service.previewText(sessionId, "a latte");
    expect(clarified.applied).toBe(false);
    expect(clarified.cart.lines).toEqual([]);

    const malformed = await service.previewText(sessionId, "something odd");
    expect(malformed.applied).toBe(false);
    expect(malformed.cart.lines).toEqual([]);

    const empty = await service.previewText(sessionId, "   ");
    expect(empty.applied).toBe(false);
    expect(store.sessions.get(sessionId)?.draft.lines).toEqual([]);
  });

  it("skips the router for empty or overlong previews and propagates provider failures", async () => {
    const skipped = await setup();
    const empty = await skipped.service.previewText(skipped.sessionId, "   ");
    expect(empty.applied).toBe(false);
    const long = await skipped.service.previewText(skipped.sessionId, "a".repeat(501));
    expect(long.applied).toBe(false);
    expect(skipped.decision.calls).toHaveLength(0);

    const failing = await setup({
      intents: ["ADD_ITEM"],
      patches: [new ProviderError("llm", "HTTP 503", 503)],
    });
    await expect(failing.service.previewText(failing.sessionId, "a latte")).rejects.toBeInstanceOf(ProviderError);
    const ok = await setup();
    await expect(ok.service.previewText("missing", "a latte")).rejects.toBeInstanceOf(SessionNotFoundError);
  });
});

describe("KioskSessionService.confirm and cancel", () => {
  it("confirms a draft through the order sink", async () => {
    const { service, sessionId, orders } = await setup({ intents: ["ADD_ITEM"], patches: [ADD_LATTE] });
    await service.submitText(sessionId, "a latte");
    const result = await service.confirm(sessionId);
    expect(result.status).toBe("confirmed");
    expect(result.order).toEqual({ externalId: "order-001", totalMinor: 28000, currency: "INR" });
    expect(result.intent).toBe("CONFIRM_ORDER");
    expect(result.transcript).toBe("");
    expect(result.cart.lines).toEqual([]);
    expect(result.replyText).toBe("Order placed. Your order number is order-001.");
    expect(orders.placed).toHaveLength(1);
  });

  it("does not place an empty order", async () => {
    const { service, sessionId, orders } = await setup();
    const result = await service.confirm(sessionId);
    expect(result.status).toBe("clarified");
    expect(result.replyText).toBe("Your order is empty. Please add an item first.");
    expect(orders.placed).toHaveLength(0);
  });

  it("clears the draft on cancel", async () => {
    const { service, sessionId, store } = await setup({ intents: ["ADD_ITEM"], patches: [ADD_LATTE] });
    await service.submitText(sessionId, "a latte");
    const result = await service.cancel(sessionId);
    expect(result.status).toBe("cancelled");
    expect(result.intent).toBe("CANCEL_ORDER");
    expect(result.cart.lines).toEqual([]);
    expect(result.replyText).toBe("Order cleared. What would you like to order?");
    expect(store.sessions.get(sessionId)?.draft.lines).toEqual([]);
  });

  it("rejects unknown sessions", async () => {
    const { service } = await setup();
    await expect(service.confirm("missing")).rejects.toBeInstanceOf(SessionNotFoundError);
    await expect(service.cancel("missing")).rejects.toBeInstanceOf(SessionNotFoundError);
  });
});

describe("KioskSessionService.composeText", () => {
  const TWO_LATTES_AND_BROWNIE: OrderPatch = {
    operations: [
      { op: "addLine", itemId: "hot-latte", quantity: 2, optionIds: ["large"] },
      { op: "addLine", itemId: "chocolate-brownie", quantity: 1, optionIds: [] },
    ],
  };

  it("replaces the draft with the complete order and skips the intent router", async () => {
    const { service, sessionId, store, decision, language } = await setup({
      intents: ["ADD_ITEM"],
      patches: [ADD_BROWNIE, TWO_LATTES_AND_BROWNIE],
    });
    await service.submitText(sessionId, "a brownie");
    const result = await service.composeText(sessionId, "  two large lattes and a brownie  ");
    expect(result.status).toBe("applied");
    expect(result.intent).toBe("ADD_ITEM");
    expect(result.transcript).toBe("two large lattes and a brownie");
    expect(result.cart.lines.map((line) => [line.itemId, line.quantity])).toEqual([
      ["hot-latte", 2],
      ["chocolate-brownie", 1],
    ]);
    expect(result.cart.subtotalMinor).toBe(82000);
    expect(result.replyText).toBe("Order updated. Your total is ₹820. Tap Confirm order or say confirm.");
    expect(result.usage).toEqual({ inputTokens: 40, outputTokens: 8 });
    expect(result.timingsMs.decision).toBe(0);
    expect(decision.calls).toHaveLength(1);
    expect(language.calls).toHaveLength(2);
    expect(language.calls[1]?.mode).toBe("compose");
    expect(language.calls[1]?.draft.lines).toEqual([]);
    expect(store.sessions.get(sessionId)?.draft.lines.map((line) => line.itemId)).toEqual(["hot-latte", "chocolate-brownie"]);
  });

  it("clears the draft when the order text is empty", async () => {
    const { service, sessionId, store, language } = await setup({ intents: ["ADD_ITEM"], patches: [ADD_BROWNIE] });
    await service.submitText(sessionId, "a brownie");
    const result = await service.composeText(sessionId, "   ");
    expect(result.status).toBe("cancelled");
    expect(result.intent).toBe("CANCEL_ORDER");
    expect(result.replyText).toBe("Order cleared. What would you like to order?");
    expect(result.cart.lines).toEqual([]);
    expect(store.sessions.get(sessionId)?.draft.lines).toEqual([]);
    expect(language.calls).toHaveLength(1);
  });

  it("keeps the previous draft when the parser cannot read the text", async () => {
    const { service, sessionId, store } = await setup({
      intents: ["ADD_ITEM"],
      patches: [ADD_BROWNIE, new ModelOutputError("llm", "not json")],
    });
    await service.submitText(sessionId, "a brownie");
    const result = await service.composeText(sessionId, "something odd");
    expect(result.status).toBe("clarified");
    expect(result.replyText).toBe("I could not read that as an order yet. Check the menu or rephrase it.");
    expect(result.cart.lines.map((line) => line.itemId)).toEqual(["chocolate-brownie"]);
    expect(store.sessions.get(sessionId)?.draft.lines.map((line) => line.itemId)).toEqual(["chocolate-brownie"]);
  });

  it("returns a clarification for an empty patch or a menu rule error", async () => {
    const { service, sessionId, store, language } = await setup({
      patches: [
        { operations: [] },
        { operations: [{ op: "addLine", itemId: "pizza", quantity: 1, optionIds: [] }] },
        { operations: [{ op: "addLine", itemId: "pizza", quantity: 1, optionIds: [] }] },
      ],
    });
    const empty = await service.composeText(sessionId, "hmm");
    expect(empty.status).toBe("clarified");
    expect(empty.replyText).toBe("I could not read that as an order yet. Check the menu or rephrase it.");
    expect(empty.cart.lines).toEqual([]);
    const unknown = await service.composeText(sessionId, "a pizza");
    expect(unknown.status).toBe("clarified");
    expect(unknown.replyText).toBe("Sorry, I could not find that item on the menu.");
    expect(unknown.cart.lines).toEqual([]);
    expect(store.sessions.get(sessionId)?.draft.lines).toEqual([]);
    expect(language.calls).toHaveLength(3);
  });

  it("rejects order text over the limit before calling the parser", async () => {
    const { service, sessionId, language } = await setup();
    const result = await service.composeText(sessionId, "a".repeat(MAX_ORDER_TEXT_LENGTH + 1));
    expect(result.status).toBe("clarified");
    expect(result.replyText).toBe("That order text is too long. Keep it under 2000 characters.");
    expect(language.calls).toHaveLength(0);
  });

  it("propagates provider failures and unknown sessions", async () => {
    const failing = await setup({ patches: [new ProviderError("llm", "HTTP 503", 503)] });
    await expect(failing.service.composeText(failing.sessionId, "a latte")).rejects.toBeInstanceOf(ProviderError);
    const ok = await setup();
    await expect(ok.service.composeText("missing", "a latte")).rejects.toBeInstanceOf(SessionNotFoundError);
  });
});

describe("KioskSessionService focus, no-change turns, and pending line choices", () => {
  const ADD_ICED: OrderPatch = { operations: [{ op: "addLine", itemId: "iced-latte", quantity: 1, optionIds: [] }] };
  const LINE_QUESTION = {
    message: "Which latte do you mean?",
    reason: "AMBIGUOUS_LINE" as const,
    sourceText: "remove the latte",
    candidates: [
      { id: "line-1", label: "Hot Latte", phrase: "Remove the first one" },
      { id: "line-2", label: "Iced Latte", phrase: "Remove the second one" },
    ],
  };

  it("exposes the focused line in the cart and reports a no-op as unchanged", async () => {
    const { service, sessionId, store } = await setup({
      intents: ["ADD_ITEM", "MODIFY_ITEM"],
      patches: [ADD_LATTE, { operations: [{ op: "setQuantity", lineId: "line-1", quantity: 1 }] }],
    });
    const added = await service.submitText(sessionId, "a latte");
    expect(added.status).toBe("applied");
    expect(added.cart.focusLineId).toBe("line-1");

    const unchanged = await service.submitText(sessionId, "make it one");
    expect(unchanged.status).toBe("unchanged");
    expect(unchanged.replyText).toBe("No change. Your total is ₹280.");
    expect(unchanged.replyText).not.toContain("Order updated");
    expect(unchanged.cart.focusLineId).toBe("line-1");
    expect(unchanged.cart.lines[0]?.quantity).toBe(1);
    expect(store.sessions.get(sessionId)?.draft.focusLineId).toBe("line-1");
  });

  it("reports a compose no-op as unchanged instead of order updated", async () => {
    const { service, sessionId } = await setup({
      patches: [
        { patch: TWO_LATTES, usage: { inputTokens: 1, outputTokens: 1 } },
        { patch: TWO_LATTES, usage: { inputTokens: 1, outputTokens: 1 } },
      ],
    });
    const first = await service.composeText(sessionId, "two lattes");
    expect(first.status).toBe("applied");
    const second = await service.composeText(sessionId, "two lattes");
    expect(second.status).toBe("unchanged");
    expect(second.replyText).toBe("No change. Your total is ₹560.");
    expect(second.cart.subtotalMinor).toBe(56000);
  });

  it("stores a pending line question and resolves a short answer without the router", async () => {
    const { service, sessionId, store, decision, language } = await setup({
      intents: ["ADD_ITEM", "ADD_ITEM", "REMOVE_ITEM"],
      patches: [
        ADD_LATTE,
        ADD_ICED,
        { patch: { operations: [] }, clarification: LINE_QUESTION, usage: { inputTokens: 10, outputTokens: 4 } },
        { operations: [{ op: "removeLine", lineId: "line-1" }] },
      ],
    });
    await service.submitText(sessionId, "a latte");
    await service.submitText(sessionId, "an iced latte");
    const asked = await service.submitText(sessionId, "remove the latte");
    expect(asked.status).toBe("clarified");
    expect(asked.clarification?.reason).toBe("AMBIGUOUS_LINE");
    expect(asked.clarification?.candidates).toEqual(LINE_QUESTION.candidates);
    expect(asked.cart.lines.map((line) => line.itemId)).toEqual(["hot-latte", "iced-latte"]);
    expect(asked.cart.focusLineId).toBe("line-2");
    expect(store.sessions.get(sessionId)?.pendingChoice).toEqual({
      transcript: "remove the latte",
      intent: "REMOVE_ITEM",
      choices: [
        { lineId: "line-1", label: "Hot Latte", phrase: "Remove the first one" },
        { lineId: "line-2", label: "Iced Latte", phrase: "Remove the second one" },
      ],
    });

    // The decision fake has no queued answer for the short reply: resolving must skip the router.
    const answered = await service.submitText(sessionId, "the first one");
    expect(answered.status).toBe("applied");
    expect(answered.intent).toBe("REMOVE_ITEM");
    expect(answered.cart.lines.map((line) => line.itemId)).toEqual(["iced-latte"]);
    expect(answered.cart.focusLineId).toBe("line-2");
    expect(decision.calls).toHaveLength(3);
    const replay = language.calls[language.calls.length - 1];
    expect(replay?.transcript).toBe("the first one");
    expect(replay?.draft.focusLineId).toBe("line-2");
    expect(replay?.pendingChoice?.transcript).toBe("remove the latte");
    expect(replay?.pendingChoice?.choices).toHaveLength(2);
    expect(store.sessions.get(sessionId)?.pendingChoice).toBeUndefined();
    expect(store.sessions.get(sessionId)?.draft.lines.map((line) => line.itemId)).toEqual(["iced-latte"]);
  });

  it("never moves focus or pending choice during a preview", async () => {
    const { service, sessionId, store, decision } = await setup({
      intents: ["ADD_ITEM", "ADD_ITEM", "REMOVE_ITEM"],
      patches: [
        ADD_LATTE,
        ADD_ICED,
        { patch: { operations: [] }, clarification: LINE_QUESTION, usage: { inputTokens: 10, outputTokens: 4 } },
        { operations: [{ op: "removeLine", lineId: "line-1" }] },
        { operations: [{ op: "removeLine", lineId: "line-1" }] },
      ],
    });
    await service.submitText(sessionId, "a latte");
    await service.submitText(sessionId, "an iced latte");
    await service.submitText(sessionId, "remove the latte");
    const before = structuredClone(store.sessions.get(sessionId));
    const decisionsBefore = decision.calls.length;

    const preview = await service.previewText(sessionId, "the first one");
    expect(preview.applied).toBe(true);
    expect(preview.cart.lines.map((line) => line.itemId)).toEqual(["iced-latte"]);
    expect(preview.cart.focusLineId).toBe("line-2");
    expect(store.sessions.get(sessionId)).toEqual(before);
    expect(decision.calls).toHaveLength(decisionsBefore);

    const answered = await service.submitText(sessionId, "the first one");
    expect(answered.status).toBe("applied");
    expect(store.sessions.get(sessionId)?.pendingChoice).toBeUndefined();
  });

  it("clears a stale pending choice when a later request resolves another way", async () => {
    const { service, sessionId, store } = await setup({
      intents: ["ADD_ITEM", "ADD_ITEM", "REMOVE_ITEM", "MODIFY_ITEM"],
      patches: [
        ADD_LATTE,
        ADD_ICED,
        { patch: { operations: [] }, clarification: LINE_QUESTION, usage: { inputTokens: 10, outputTokens: 4 } },
        { operations: [{ op: "setQuantity", lineId: "line-2", quantity: 2 }] },
      ],
    });
    await service.submitText(sessionId, "a latte");
    await service.submitText(sessionId, "an iced latte");
    await service.submitText(sessionId, "remove the latte");
    expect(store.sessions.get(sessionId)?.pendingChoice).toBeDefined();

    const changed = await service.submitText(sessionId, "make it two");
    expect(changed.status).toBe("applied");
    expect(changed.cart.lines[1]?.quantity).toBe(2);
    expect(store.sessions.get(sessionId)?.pendingChoice).toBeUndefined();
  });
});

const TWO_LATTES: OrderPatch = {
  operations: [{ op: "addLine", itemId: "hot-latte", quantity: 2, optionIds: [] }],
};

describe("reply speech", () => {
  it("attaches speech audio to a reply", async () => {
    const tts = new FakeTts();
    const { service, sessionId } = await setup({ intents: ["ADD_ITEM"], patches: [ADD_BROWNIE], tts });
    const result = await service.submitText(sessionId, "a brownie");
    expect(tts.texts).toEqual(["Added Chocolate Brownie. Your total is ₹180. Tap Confirm order or say confirm."]);
    expect(result.replyAudio).toEqual({ bytes: new Uint8Array([1, 2, 3]), mimeType: "audio/mpeg" });
    expect(result.warnings).toEqual([]);
  });

  it("keeps the text reply and adds a warning when speech fails", async () => {
    const tts = new FakeTts();
    tts.fail = true;
    const { service, sessionId } = await setup({ intents: ["ADD_ITEM"], patches: [ADD_BROWNIE], tts });
    const result = await service.submitText(sessionId, "a brownie");
    expect(result.status).toBe("applied");
    expect(result.replyAudio).toBeUndefined();
    expect(result.warnings).toEqual(["text_to_speech_failed"]);
  });
});
