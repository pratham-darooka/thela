import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MenuValidationError, ModelOutputError, ProviderError } from "@thela/core";
import { LlmMenuDrafter, parseMenuUpload, type FetchLike } from "../src";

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

function chatReply(content: string, usage: Record<string, number> = { prompt_tokens: 100, completion_tokens: 50 }): Response {
  return jsonResponse({ choices: [{ message: { content } }], usage });
}

const draftJson = JSON.stringify({
  name: "Cafe Blue",
  currency: "INR",
  items: [{ name: "Masala Chai", category: "Drinks", priceMinor: 12000 }],
});

describe("LlmMenuDrafter", () => {
  it("sends menu text as a JSON payload and reads a fenced JSON draft", async () => {
    const { fetchImpl, calls } = fakeFetch(() => chatReply("```json\n" + draftJson + "\n```"));
    const drafter = new LlmMenuDrafter({ apiKey: "test-key", baseUrl: "https://llm.example/v1/", model: "test-model", fetchImpl });
    const result = await drafter.draftMenu({
      text: "Masala Chai Rs 120",
      hint: { name: "Cafe Blue", currency: "INR", notes: "Prices include tax." },
    });
    expect(result).toEqual({
      draft: JSON.parse(draftJson),
      usage: { inputTokens: 100, outputTokens: 50 },
    });
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe("https://llm.example/v1/chat/completions");
    expect(call.init?.method).toBe("POST");
    expect((call.init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer test-key");
    const body = JSON.parse(String(call.init?.body)) as {
      model: string;
      temperature: number;
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(body.model).toBe("test-model");
    expect(body.temperature).toBe(0);
    expect(body.messages[0]?.role).toBe("system");
    expect(String(body.messages[0]?.content)).toContain("priceMinor");
    expect(String(body.messages[0]?.content)).toContain("Return only one JSON object");
    const userPayload = JSON.parse(String(body.messages[1]?.content)) as Record<string, unknown>;
    expect(userPayload).toMatchObject({
      menuText: "Masala Chai Rs 120",
      menuName: "Cafe Blue",
      currency: "INR",
      notes: "Prices include tax.",
    });
  });

  it("sends images as data URL parts with feedback from a failed attempt", async () => {
    const { fetchImpl, calls } = fakeFetch(() => chatReply(draftJson));
    const drafter = new LlmMenuDrafter({ apiKey: "test-key", baseUrl: "https://llm.example/v1", model: "vision-model", fetchImpl });
    const result = await drafter.draftMenu({
      images: [{ mediaType: "image/png", base64: "aGVsbG8=" }],
      feedback: "The previous draft failed validation: items[0].priceMinor is required.",
    });
    expect(result.draft).toEqual(JSON.parse(draftJson));
    const body = JSON.parse(String(calls[0]?.init?.body)) as { messages: Array<{ role: string; content: unknown }> };
    const parts = body.messages[1]?.content as Array<Record<string, unknown>>;
    expect(Array.isArray(parts)).toBe(true);
    expect(parts[0]?.type).toBe("text");
    const payload = JSON.parse(String(parts[0]?.text)) as Record<string, unknown>;
    expect(payload.feedback).toMatch(/priceMinor is required/);
    expect(payload.images).toBe("1 menu image(s) attached");
    expect(parts[1]).toEqual({ type: "image_url", image_url: { url: "data:image/png;base64,aGVsbG8=" } });
  });

  it("maps HTTP failures and unreadable replies to safe errors", async () => {
    const failing = fakeFetch(() => jsonResponse({ error: { message: "model not found" } }, 404));
    const drafter = new LlmMenuDrafter({ apiKey: "test-key", baseUrl: "https://llm.example/v1", model: "missing", fetchImpl: failing.fetchImpl });
    await expect(drafter.draftMenu({ text: "menu" })).rejects.toThrowError(ProviderError);
    await expect(drafter.draftMenu({ text: "menu" })).rejects.toThrowError(/HTTP 404: model not found/);

    const notJson = fakeFetch(() => chatReply("sorry, I cannot read this"));
    const drafter2 = new LlmMenuDrafter({ apiKey: "test-key", baseUrl: "https://llm.example/v1", model: "m", fetchImpl: notJson.fetchImpl });
    await expect(drafter2.draftMenu({ text: "menu" })).rejects.toThrowError(ModelOutputError);
  });
});

describe("parseMenuUpload", () => {
  const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));

  it("reads plain text and JSON files and rejects broken JSON", async () => {
    const text = await parseMenuUpload({ fileName: "menu.txt", bytes: new TextEncoder().encode("  Chai 120\n") });
    expect(text).toEqual({ kind: "text", text: "Chai 120", format: "text" });

    const json = await parseMenuUpload({ fileName: "menu.json", bytes: new TextEncoder().encode('{"id":"x"}') });
    expect(json).toEqual({ kind: "json", value: { id: "x" } });

    await expect(parseMenuUpload({ fileName: "menu.json", bytes: new TextEncoder().encode("{oops") })).rejects.toThrowError(
      /not valid JSON/,
    );
    await expect(parseMenuUpload({ fileName: "menu.txt", bytes: new TextEncoder().encode("   \n") })).rejects.toThrowError(
      /empty/,
    );
  });

  it("reads images with the MIME type from the extension and rejects other file types", async () => {
    const png = await parseMenuUpload({ fileName: "menu.png", mimeType: "", bytes: new TextEncoder().encode("hello") });
    expect(png).toEqual({ kind: "image", image: { mediaType: "image/png", base64: "aGVsbG8=" } });

    const jpg = await parseMenuUpload({ fileName: "photo.JPG", bytes: new Uint8Array([1, 2, 3]) });
    expect(jpg.kind).toBe("image");
    if (jpg.kind === "image") expect(jpg.image.mediaType).toBe("image/jpeg");

    await expect(parseMenuUpload({ fileName: "menu.xlsx", bytes: new Uint8Array([1]) })).rejects.toThrowError(
      /Unsupported file type \(\.xlsx\)/,
    );
    await expect(
      parseMenuUpload({ fileName: "menu.gif", mimeType: "image/gif", bytes: new Uint8Array([1]) }),
    ).rejects.toThrowError(MenuValidationError);
  });

  it("extracts text from a real PDF menu", async () => {
    const bytes = new Uint8Array(readFileSync(`${fixtures}menu.pdf`));
    const parsed = await parseMenuUpload({ fileName: "menu.pdf", mimeType: "application/pdf", bytes });
    expect(parsed.kind).toBe("text");
    if (parsed.kind === "text") {
      expect(parsed.format).toBe("pdf");
      expect(parsed.text).toContain("Paneer Tikka");
      expect(parsed.text).toContain("Masala Chai");
    }
  });
});
