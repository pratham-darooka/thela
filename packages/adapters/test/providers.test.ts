import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MenuNotFoundError,
  ModelOutputError,
  ProviderError,
  parseMenu,
  type DecisionQuestion,
  type Menu,
} from "@thela/core";
import {
  ElevenLabsTextToSpeech,
  FileMenuCatalog,
  InMemoryOrderSink,
  InMemorySessionStore,
  JevDecisionModel,
  LlmLanguageModel,
  SarvamSpeechToText,
  SarvamTextToSpeech,
  type FetchLike,
} from "../src";

type Captured = { url: string; init: RequestInit | undefined };

function fakeFetch(handler: (captured: Captured) => Response | Promise<Response>): { fetchImpl: FetchLike; calls: Captured[] } {
  const calls: Captured[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const captured = { url, init };
    calls.push(captured);
    return handler(captured);
  }) as FetchLike;
  return { fetchImpl, calls };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const menuPath = fileURLToPath(new URL("../../../examples/menus", import.meta.url));
const samplePath = fileURLToPath(new URL("../../../examples/menus/mocha-house.json", import.meta.url));

async function sampleMenu(): Promise<Menu> {
  return new FileMenuCatalog(menuPath).get("mocha-house");
}

describe("SarvamSpeechToText", () => {
  it("posts multipart audio with the subscription key header", async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      jsonResponse({ transcript: "a large latte", language_code: "en-IN" }),
    );
    const stt = new SarvamSpeechToText({ apiKey: "test-key", fetchImpl });
    const result = await stt.transcribe({ bytes: new Uint8Array([1, 2, 3]), mimeType: "audio/webm", fileName: "clip.webm" });
    expect(result).toEqual({ text: "a large latte", languageCode: "en-IN" });
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe("https://api.sarvam.ai/speech-to-text");
    expect(call.init?.method).toBe("POST");
    expect((call.init?.headers as Record<string, string>)["api-subscription-key"]).toBe("test-key");
    const form = call.init?.body as FormData;
    expect(form.get("model")).toBe("saaras:v4");
    expect(form.get("mode")).toBe("transcribe");
    const file = form.get("file");
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe("clip.webm");
    expect((file as File).type).toBe("audio/webm");
  });

  it("strips MIME parameters that the provider rejects", async () => {
    const { fetchImpl, calls } = fakeFetch(() => jsonResponse({ transcript: "a latte", language_code: "en-IN" }));
    const stt = new SarvamSpeechToText({ apiKey: "test-key", fetchImpl });
    await stt.transcribe({ bytes: new Uint8Array([1]), mimeType: "audio/webm;codecs=opus", fileName: "order.webm" });
    const form = calls[0]?.init?.body as FormData;
    expect((form.get("file") as File).type).toBe("audio/webm");
  });

  it("throws ProviderError on a non-ok response without the key", async () => {
    const { fetchImpl } = fakeFetch(() => jsonResponse({ error: { message: "invalid key" } }, 401));
    const stt = new SarvamSpeechToText({ apiKey: "secret-test-key", fetchImpl });
    const error = await stt.transcribe({ bytes: new Uint8Array([1]), mimeType: "audio/webm", fileName: "a.webm" }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).status).toBe(401);
    expect((error as Error).message).toContain("HTTP 401: invalid key");
    expect((error as Error).message).not.toContain("secret-test-key");
  });

  it("throws ProviderError on a missing transcript or network failure", async () => {
    const bad = new SarvamSpeechToText({ apiKey: "k", fetchImpl: fakeFetch(() => jsonResponse({ language_code: "en-IN" })).fetchImpl });
    await expect(bad.transcribe({ bytes: new Uint8Array([1]), mimeType: "audio/webm", fileName: "a.webm" })).rejects.toBeInstanceOf(ProviderError);
    const down = new SarvamSpeechToText({
      apiKey: "k",
      fetchImpl: async () => {
        throw new Error("socket closed");
      },
    });
    await expect(down.transcribe({ bytes: new Uint8Array([1]), mimeType: "audio/webm", fileName: "a.webm" })).rejects.toThrow(/request failed/);
  });
});

describe("JevDecisionModel", () => {
  const question: DecisionQuestion = {
    instructions: "Pick an intent.",
    options: { ADD_ITEM: "add", CONFIRM_ORDER: "confirm" },
  };

  it("posts state and questions and reads the answer and usage", async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      jsonResponse({
        answers: { intent: { choice: "ADD_ITEM", confidence: 0.92, probabilities: { ADD_ITEM: 0.92, CONFIRM_ORDER: 0.08 } } },
        usage: { input_tokens: 21, output_tokens: 3 },
      }),
    );
    const jev = new JevDecisionModel({ apiKey: "jev-key", fetchImpl });
    const answer = await jev.choose("a latte please", question);
    expect(answer).toEqual({
      choice: "ADD_ITEM",
      confidence: 0.92,
      probabilities: { ADD_ITEM: 0.92, CONFIRM_ORDER: 0.08 },
      usage: { inputTokens: 21, outputTokens: 3 },
    });
    const call = calls[0]!;
    expect(call.url).toBe("https://api.typesafe.ai/v1/systemone");
    expect(call.init?.method).toBe("POST");
    expect((call.init?.headers as Record<string, string>).Authorization).toBe("Bearer jev-key");
    const body = JSON.parse(String(call.init?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      model: "jev-latest",
      state: "a latte please",
      questions: { intent: { type: "choice", instructions: "Pick an intent.", criteria: question.options } },
    });
  });

  it("rejects a choice outside the options and non-ok responses", async () => {
    const wrong = new JevDecisionModel({ apiKey: "k", fetchImpl: fakeFetch(() => jsonResponse({ answers: { intent: { choice: "DANCE" } } })).fetchImpl });
    await expect(wrong.choose("x", question)).rejects.toBeInstanceOf(ProviderError);
    const failed = new JevDecisionModel({ apiKey: "k", fetchImpl: fakeFetch(() => new Response("rate limited", { status: 429 })).fetchImpl });
    const error = await failed.choose("x", question).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).status).toBe(429);
  });
});

describe("LlmLanguageModel", () => {
  const config = { apiKey: "llm-key", baseUrl: "https://llm.example/v1/", model: "test-model" };

  it("sends transcript, menu, and draft and parses an operations patch", async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      jsonResponse({
        choices: [{ message: { content: '```json\n{"operations":[{"op":"addLine","itemId":"hot-latte","quantity":2,"optionIds":["large"]}]}\n```' } }],
        usage: { prompt_tokens: 120, completion_tokens: 24 },
      }),
    );
    const menu = await sampleMenu();
    const llm = new LlmLanguageModel({ ...config, fetchImpl });
    const result = await llm.proposePatch({ transcript: "two large lattes", menu, draft: { lines: [], nextLineNumber: 1 } });
    expect(result.patch).toEqual({ operations: [{ op: "addLine", itemId: "hot-latte", quantity: 2, optionIds: ["large"] }] });
    expect(result.usage).toEqual({ inputTokens: 120, outputTokens: 24 });
    const call = calls[0]!;
    expect(call.url).toBe("https://llm.example/v1/chat/completions");
    expect((call.init?.headers as Record<string, string>).Authorization).toBe("Bearer llm-key");
    const body = JSON.parse(String(call.init?.body)) as { model: string; messages: Array<{ role: string; content: string }> };
    expect(body.model).toBe("test-model");
    expect(body.messages[0]?.role).toBe("system");
    const user = JSON.parse(body.messages[1]?.content ?? "{}") as { mode: string; transcript: string; menu: { items: unknown[] }; draft: unknown };
    expect(user.mode).toBe("utterance");
    expect(user.transcript).toBe("two large lattes");
    expect(user.menu.items.length).toBe(10);
    expect(body).not.toHaveProperty("response_format");
  });

  it("passes compose mode to the model", async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      jsonResponse({ choices: [{ message: { content: '{"operations":[]}' } }] }),
    );
    const llm = new LlmLanguageModel({ ...config, fetchImpl });
    await llm.proposePatch({ transcript: "a latte and a brownie", menu: await sampleMenu(), draft: { lines: [], nextLineNumber: 1 }, mode: "compose" });
    const body = JSON.parse(String(calls[0]?.init?.body)) as { messages: Array<{ content: string }> };
    const user = JSON.parse(body.messages[1]?.content ?? "{}") as { mode: string };
    expect(user.mode).toBe("compose");
  });

  it("sends focus and pending choice with follow-up rules, and parses an ambiguous line question", async () => {
    const clarification = {
      message: "Which Flat White do you mean?",
      reason: "AMBIGUOUS_LINE",
      sourceText: "remove the flat white",
      candidates: [
        { id: "line-1", label: "Flat White with Oat Milk", phrase: "Remove the first one" },
        { id: "line-2", label: "Flat White", phrase: "Remove the second one" },
      ],
    };
    const { fetchImpl, calls } = fakeFetch(() =>
      jsonResponse({ choices: [{ message: { content: JSON.stringify({ operations: [], clarification }) } }] }),
    );
    const llm = new LlmLanguageModel({ ...config, fetchImpl });
    const draft = {
      lines: [
        { id: "line-1", itemId: "hot-latte", quantity: 1, optionIds: ["large", "oat"] },
        { id: "line-2", itemId: "hot-latte", quantity: 1, optionIds: ["large"] },
      ],
      nextLineNumber: 3,
      focusLineId: "line-2",
    };
    const pendingChoice = {
      transcript: "remove the latte",
      intent: "REMOVE_ITEM" as const,
      choices: [
        { lineId: "line-1", label: "Hot Latte with Oat Milk", phrase: "Remove the first one" },
        { lineId: "line-2", label: "Hot Latte", phrase: "Remove the second one" },
      ],
    };
    const result = await llm.proposePatch({
      transcript: "the second one",
      menu: await sampleMenu(),
      draft,
      pendingChoice,
    });
    expect(result.patch.operations).toEqual([]);
    expect(result.clarification).toEqual(clarification);

    const body = JSON.parse(String(calls[0]?.init?.body)) as { messages: Array<{ role: string; content: string }> };
    const system = body.messages[0]?.content ?? "";
    expect(system).toContain("AMBIGUOUS_LINE");
    expect(system).toContain("focusLineId");
    expect(system).toContain("pendingChoice");
    expect(system).toContain("Make it two");
    const user = JSON.parse(body.messages[1]?.content ?? "{}") as {
      draft: { focusLineId?: string };
      pendingChoice?: { transcript: string; choices: Array<{ lineId: string }> };
    };
    expect(user.draft.focusLineId).toBe("line-2");
    expect(user.pendingChoice?.transcript).toBe("remove the latte");
    expect(user.pendingChoice?.choices.map((choice) => choice.lineId)).toEqual(["line-1", "line-2"]);
  });

  it("accepts plain JSON and JSON inside surrounding text", async () => {
    for (const content of [
      '{"operations":[{"op":"removeLine","lineId":"line-1"}]}',
      'Sure: {"operations":[{"op":"setQuantity","lineId":"line-2","quantity":3}]} hope that helps',
    ]) {
      const llm = new LlmLanguageModel({
        ...config,
        fetchImpl: fakeFetch(() => jsonResponse({ choices: [{ message: { content } }] })).fetchImpl,
      });
      const result = await llm.proposePatch({ transcript: "x", menu: await sampleMenu(), draft: { lines: [], nextLineNumber: 1 } });
      expect(result.patch.operations).toHaveLength(1);
      expect(result.usage).toEqual({ inputTokens: 0, outputTokens: 0 });
    }
  });

  it("parses notes and a clarification with candidates", async () => {
    const content = JSON.stringify({
      operations: [
        { op: "addLine", itemId: "hot-latte", quantity: 1, optionIds: ["large"], note: "extra hot" },
        { op: "setNote", lineId: "line-2", note: "less sugar" },
      ],
      clarification: {
        message: "Added Hot Latte. Which coffee did you mean?",
        reason: "AMBIGUOUS_ITEM",
        sourceText: "coffee",
        candidates: [
          { id: "cold-brew", label: "Cold Brew", phrase: "Cold Brew" },
          { id: "filter-coffee", label: "Filter Coffee", phrase: "Filter Coffee" },
        ],
      },
    });
    const llm = new LlmLanguageModel({ ...config, fetchImpl: fakeFetch(() => jsonResponse({ choices: [{ message: { content } }] })).fetchImpl });
    const result = await llm.proposePatch({ transcript: "a large hot latte and a coffee", menu: await sampleMenu(), draft: { lines: [], nextLineNumber: 1 } });
    expect(result.patch.operations).toEqual([
      { op: "addLine", itemId: "hot-latte", quantity: 1, optionIds: ["large"], note: "extra hot" },
      { op: "setNote", lineId: "line-2", note: "less sugar" },
    ]);
    expect(result.clarification).toEqual({
      message: "Added Hot Latte. Which coffee did you mean?",
      reason: "AMBIGUOUS_ITEM",
      sourceText: "coffee",
      candidates: [
        { id: "cold-brew", label: "Cold Brew", phrase: "Cold Brew" },
        { id: "filter-coffee", label: "Filter Coffee", phrase: "Filter Coffee" },
      ],
    });
  });

  it("retries once on a malformed reply and keeps total usage", async () => {
    const replies = [
      jsonResponse({ choices: [{ message: { content: "I cannot help with that" } }], usage: { prompt_tokens: 100, completion_tokens: 5 } }),
      jsonResponse({
        choices: [{ message: { content: '{"operations":[{"op":"removeLine","lineId":"line-1"}]}' } }],
        usage: { prompt_tokens: 140, completion_tokens: 12 },
      }),
    ];
    const { fetchImpl, calls } = fakeFetch(() => replies.shift() ?? jsonResponse({}, 500));
    const llm = new LlmLanguageModel({ ...config, fetchImpl });
    const result = await llm.proposePatch({ transcript: "remove it", menu: await sampleMenu(), draft: { lines: [], nextLineNumber: 1 } });
    expect(result.patch.operations).toEqual([{ op: "removeLine", lineId: "line-1" }]);
    expect(result.usage).toEqual({ inputTokens: 240, outputTokens: 17 });
    expect(calls).toHaveLength(2);
    const second = JSON.parse(String(calls[1]?.init?.body)) as { messages: Array<{ role: string; content: string }> };
    expect(second.messages.some((message) => message.role === "assistant")).toBe(true);
    expect(second.messages[second.messages.length - 1]?.content).toContain("rejected");
  });

  it("sends feedback from a rejected patch and shortlists large menus", async () => {
    const { fetchImpl, calls } = fakeFetch(() =>
      jsonResponse({ choices: [{ message: { content: '{"operations":[]}' } }] }),
    );
    const base = await sampleMenu();
    const items = Array.from({ length: 130 }, (_, index) => ({
      id: index === 0 ? "paneer-tikka" : `filler-${index}`,
      name: index === 0 ? "Paneer Tikka" : `Filler Dish ${index}`,
      category: "Mains",
      priceMinor: 20000 + index,
      available: true,
      optionGroupIds: [],
    }));
    const large = { ...base, items };
    const llm = new LlmLanguageModel({ ...config, fetchImpl });
    await llm.proposePatch({
      transcript: "one paneer tikka",
      menu: large,
      draft: { lines: [], nextLineNumber: 1 },
      feedback: "The previous patch was rejected with UNKNOWN_ITEM: Unknown menu item \"pizza\".",
    });
    const body = JSON.parse(String(calls[0]?.init?.body)) as { messages: Array<{ role: string; content: string }> };
    const user = JSON.parse(body.messages[1]?.content ?? "{}") as {
      feedback?: string;
      menu: { shortlisted?: boolean; items: Array<{ id: string }>; menuItems: number };
    };
    expect(user.feedback).toContain("UNKNOWN_ITEM");
    expect(user.menu.shortlisted).toBe(true);
    expect(user.menu.menuItems).toBe(130);
    expect(user.menu.items.length).toBeLessThan(130);
    expect(user.menu.items[0]?.id).toBe("paneer-tikka");
  });

  it("throws ModelOutputError for malformed patches", async () => {
    const contents = [
      "I cannot help with that",
      '{"operations":"none"}',
      '{"operations":[{"op":"addLine","itemId":"hot-latte"}]}',
      '{"operations":[{"op":"setPrice","lineId":"line-1"}]}',
      '{"operations":[],"clarification":{"message":""}}',
      '{"operations":[],"clarification":{"message":"Which?","reason":"MADE_UP"}}',
      '{"operations":[],"clarification":{"message":"Which?","candidates":[{"id":"x"}]}}',
    ];
    for (const content of contents) {
      const { fetchImpl, calls } = fakeFetch(() => jsonResponse({ choices: [{ message: { content } }] }));
      const llm = new LlmLanguageModel({ ...config, fetchImpl });
      await expect(llm.proposePatch({ transcript: "x", menu: await sampleMenu(), draft: { lines: [], nextLineNumber: 1 } })).rejects.toBeInstanceOf(ModelOutputError);
      expect(calls).toHaveLength(2);
    }
  });

  it("throws ProviderError for HTTP errors and missing choices", async () => {
    const down = new LlmLanguageModel({ ...config, fetchImpl: fakeFetch(() => jsonResponse({ error: { message: "bad model" } }, 400)).fetchImpl });
    const error = await down.proposePatch({ transcript: "x", menu: await sampleMenu(), draft: { lines: [], nextLineNumber: 1 } }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).status).toBe(400);
    const empty = new LlmLanguageModel({ ...config, fetchImpl: fakeFetch(() => jsonResponse({ choices: [] })).fetchImpl });
    await expect(empty.proposePatch({ transcript: "x", menu: await sampleMenu(), draft: { lines: [], nextLineNumber: 1 } })).rejects.toThrow(/no choices/);
  });
});

describe("ElevenLabsTextToSpeech", () => {
  it("posts text and returns audio bytes", async () => {
    const audio = new Uint8Array([9, 8, 7, 6]);
    const { fetchImpl, calls } = fakeFetch(() => new Response(audio, { status: 200, headers: { "Content-Type": "audio/mpeg" } }));
    const tts = new ElevenLabsTextToSpeech({ apiKey: "el-key", voiceId: "voice-123", fetchImpl });
    const result = await tts.synthesize("Added Hot Latte.");
    expect(result.mimeType).toBe("audio/mpeg");
    expect(Array.from(result.bytes)).toEqual([9, 8, 7, 6]);
    const call = calls[0]!;
    expect(call.url).toBe("https://api.elevenlabs.io/v1/text-to-speech/voice-123?output_format=mp3_44100_128");
    expect(call.init?.method).toBe("POST");
    expect((call.init?.headers as Record<string, string>)["xi-api-key"]).toBe("el-key");
    expect(JSON.parse(String(call.init?.body))).toEqual({ text: "Added Hot Latte.", model_id: "eleven_multilingual_v2" });
  });

  it("throws ProviderError on non-ok or empty audio", async () => {
    const failed = new ElevenLabsTextToSpeech({ apiKey: "k", voiceId: "v", fetchImpl: fakeFetch(() => jsonResponse({ detail: "quota exceeded" }, 401)).fetchImpl });
    const error = await failed.synthesize("hi").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).status).toBe(401);
    const empty = new ElevenLabsTextToSpeech({ apiKey: "k", voiceId: "v", fetchImpl: fakeFetch(() => new Response(new Uint8Array(), { status: 200 })).fetchImpl });
    await expect(empty.synthesize("hi")).rejects.toThrow(/no audio/);
  });
});

describe("SarvamTextToSpeech", () => {
  it("posts text and decodes the base64 audio with the same subscription key header", async () => {
    const audio = new Uint8Array([1, 2, 3, 4]);
    const { fetchImpl, calls } = fakeFetch(() => jsonResponse({ audios: [Buffer.from(audio).toString("base64")] }));
    const tts = new SarvamTextToSpeech({ apiKey: "sar-key", fetchImpl });
    const result = await tts.synthesize("Added Afghani Chaap.");
    expect(result.mimeType).toBe("audio/wav");
    expect(Array.from(result.bytes)).toEqual([1, 2, 3, 4]);
    const call = calls[0]!;
    expect(call.url).toBe("https://api.sarvam.ai/text-to-speech");
    expect(call.init?.method).toBe("POST");
    const headers = call.init?.headers as Record<string, string>;
    expect(headers["api-subscription-key"]).toBe("sar-key");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(String(call.init?.body))).toEqual({
      text: "Added Afghani Chaap.",
      language_code: "en-IN",
      model: "bulbul:v4-flash",
      speaker: "shubh_enhi_ads",
      output_audio_codec: "wav",
    });
  });

  it("uses a v3 speaker for bulbul:v3 and returns mp3 when asked", async () => {
    const audio = Buffer.from([9, 8]).toString("base64");
    const { fetchImpl, calls } = fakeFetch(() => jsonResponse({ audios: [audio] }));
    const tts = new SarvamTextToSpeech({ apiKey: "k", model: "bulbul:v3", outputCodec: "mp3", fetchImpl });
    const result = await tts.synthesize("Thank you.");
    expect(result.mimeType).toBe("audio/mpeg");
    const body = JSON.parse(String(calls[0]?.init?.body)) as Record<string, string>;
    expect(body.model).toBe("bulbul:v3");
    expect(body.speaker).toBe("shubh");
    expect(body.output_audio_codec).toBe("mp3");
  });

  it("throws ProviderError on non-ok responses, missing audio, empty text, and network failure", async () => {
    const failed = new SarvamTextToSpeech({ apiKey: "k", fetchImpl: fakeFetch(() => jsonResponse({ detail: "quota exceeded" }, 401)).fetchImpl });
    const error = await failed.synthesize("hi").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).status).toBe(401);
    expect((error as Error).message).not.toContain("k");

    const missing = new SarvamTextToSpeech({ apiKey: "k", fetchImpl: fakeFetch(() => jsonResponse({ request_id: "r" })).fetchImpl });
    await expect(missing.synthesize("hi")).rejects.toThrow(/no audio/);

    const empty = new SarvamTextToSpeech({ apiKey: "k", fetchImpl: fakeFetch(() => jsonResponse({ audios: [""] })).fetchImpl });
    await expect(empty.synthesize("   ")).rejects.toThrow(/empty/);

    const long = new SarvamTextToSpeech({ apiKey: "k", fetchImpl: fakeFetch(() => jsonResponse({ audios: ["AA=="] })).fetchImpl });
    await expect(long.synthesize("a".repeat(2501))).rejects.toThrow(/2500 characters/);

    const badBase64 = new SarvamTextToSpeech({ apiKey: "k", fetchImpl: fakeFetch(() => jsonResponse({ audios: ["not base64!!"] })).fetchImpl });
    await expect(badBase64.synthesize("hi")).rejects.toThrow(/valid base64/);

    const down = new SarvamTextToSpeech({
      apiKey: "k",
      fetchImpl: async () => {
        throw new Error("socket closed");
      },
    });
    await expect(down.synthesize("hi")).rejects.toThrow(/request failed/);
  });
});

describe("FileMenuCatalog and in-memory adapters", () => {
  it("loads and validates the sample menu", async () => {
    const menu = await new FileMenuCatalog(menuPath).get("mocha-house");
    expect(menu.name).toBe("Mocha House");
    expect(menu.items).toHaveLength(10);
  });

  it("rejects unknown menus and unsafe ids", async () => {
    const catalog = new FileMenuCatalog(menuPath);
    await expect(catalog.get("missing")).rejects.toBeInstanceOf(MenuNotFoundError);
    await expect(catalog.get("../mocha-house")).rejects.toBeInstanceOf(MenuNotFoundError);
    await expect(catalog.get("..%2Fsecret")).rejects.toBeInstanceOf(MenuNotFoundError);
  });

  it("rejects invalid menu files", async () => {
    const catalog = new FileMenuCatalog(samplePath);
    await expect(catalog.get("mocha-house")).rejects.toThrow();
  });

  it("stores sessions as copies and numbers placed orders", async () => {
    const store = new InMemorySessionStore();
    const session = { id: "s1", menuId: "mocha-house", draft: { lines: [], nextLineNumber: 1 } };
    await store.save(session);
    (session.draft.lines as unknown[]).push({});
    const loaded = await store.load("s1");
    expect(loaded?.draft.lines).toEqual([]);
    loaded?.draft.lines.push({ id: "line-1", itemId: "x", quantity: 1, optionIds: [] });
    expect((await store.load("s1"))?.draft.lines).toEqual([]);
    expect(await store.load("missing")).toBeUndefined();

    const sink = new InMemoryOrderSink();
    const order = { menuId: "mocha-house", lines: [], subtotalMinor: 100, currency: "INR" };
    expect(await sink.place(order)).toEqual({ externalId: "order-001" });
    expect(await sink.place(order)).toEqual({ externalId: "order-002" });
    expect(sink.orders).toHaveLength(2);
  });
});

describe("parseMenu fixture", () => {
  it("parses the same sample file used by the catalog", async () => {
    const { readFileSync } = await import("node:fs");
    const menu = parseMenu(JSON.parse(readFileSync(samplePath, "utf8")) as unknown);
    expect(menu.id).toBe("mocha-house");
  });
});
