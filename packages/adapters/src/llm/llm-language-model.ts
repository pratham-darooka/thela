import type { LanguageModel, Menu, OrderPatch, ProposePatchInput, ProposedPatch } from "@voice-kiosk/core";
import { ModelOutputError, ProviderError } from "@voice-kiosk/core";
import { errorMessage, isRecord, providerMessage, type FetchLike } from "../internal/http";

export type LlmLanguageModelConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

function describeMenuForPrompt(menu: Menu): unknown {
  return {
    currency: menu.currency,
    items: menu.items.map((item) => ({
      id: item.id,
      name: item.name,
      aliases: item.aliases ?? [],
      available: item.available,
      optionGroupIds: item.optionGroupIds,
    })),
    optionGroups: menu.optionGroups.map((group) => ({
      id: group.id,
      name: group.name,
      min: group.min,
      max: group.max,
      defaultOptionId: group.defaultOptionId ?? null,
      options: group.options.map((option) => ({
        id: option.id,
        name: option.name,
        aliases: option.aliases ?? [],
        available: option.available,
      })),
    })),
  };
}

const SYSTEM_PROMPT = [
  "You convert a guest's order into a JSON order patch for a restaurant kiosk.",
  "Return only one JSON object. Do not add prose or code fences.",
  'The object has shape {"operations": [...]} using only these operations:',
  '{"op":"addLine","itemId":string,"quantity":integer,"optionIds":string[]}',
  '{"op":"setOptions","lineId":string,"groupId":string,"optionIds":string[]}',
  '{"op":"setQuantity","lineId":string,"quantity":integer}',
  '{"op":"removeLine","lineId":string}',
  "The input JSON has a mode field.",
  '- mode "utterance": the transcript is one spoken phrase and the draft is the open order. Return the operations that apply it.',
  '- mode "compose": the transcript is the guest\'s complete order text and the draft is empty. Return addLine operations for every item it names, in order.',
  "Rules:",
  "- Use only ids from the menu and the current draft.",
  "- Never include prices. The server calculates all prices.",
  "- addLine creates a new order line. Omit required or defaulted options and the server fills defaults.",
  "- setOptions replaces the selections in one option group. Use it for size, milk, or extras changes.",
  "- Modify the line the guest most likely refers to. A bare modification applies to the most recent matching line.",
  "- For addLine, include every option that the guest names for the new item.",
  "- Remove an option from an item with setOptions using the remaining selections of that group, or [] when the group allows zero.",
  "- If the request cannot be expressed, return {\"operations\":[]}.",
].join("\n");

function extractJsonObject(text: string): unknown {
  let cleaned = text.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(cleaned);
  if (fence?.[1] !== undefined) cleaned = fence[1].trim();
  try {
    return JSON.parse(cleaned) as unknown;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end <= start) throw new ModelOutputError("llm", "reply has no JSON object");
    try {
      return JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    } catch {
      throw new ModelOutputError("llm", "reply is not valid JSON");
    }
  }
}

function parsePatch(raw: unknown): OrderPatch {
  if (!isRecord(raw) || !Array.isArray(raw.operations)) {
    throw new ModelOutputError("llm", "patch must have an operations array");
  }
  const operations: OrderPatch["operations"] = [];
  for (const [index, rawOp] of raw.operations.entries()) {
    if (!isRecord(rawOp) || typeof rawOp.op !== "string") {
      throw new ModelOutputError("llm", `operation ${index} has no op name`);
    }
    switch (rawOp.op) {
      case "addLine": {
        if (
          typeof rawOp.itemId !== "string" ||
          typeof rawOp.quantity !== "number" ||
          !Array.isArray(rawOp.optionIds) ||
          !rawOp.optionIds.every((entry) => typeof entry === "string")
        ) {
          throw new ModelOutputError("llm", `operation ${index} is not a valid addLine`);
        }
        operations.push({ op: "addLine", itemId: rawOp.itemId, quantity: rawOp.quantity, optionIds: rawOp.optionIds });
        break;
      }
      case "setOptions": {
        if (
          typeof rawOp.lineId !== "string" ||
          typeof rawOp.groupId !== "string" ||
          !Array.isArray(rawOp.optionIds) ||
          !rawOp.optionIds.every((entry) => typeof entry === "string")
        ) {
          throw new ModelOutputError("llm", `operation ${index} is not a valid setOptions`);
        }
        operations.push({ op: "setOptions", lineId: rawOp.lineId, groupId: rawOp.groupId, optionIds: rawOp.optionIds });
        break;
      }
      case "setQuantity": {
        if (typeof rawOp.lineId !== "string" || typeof rawOp.quantity !== "number") {
          throw new ModelOutputError("llm", `operation ${index} is not a valid setQuantity`);
        }
        operations.push({ op: "setQuantity", lineId: rawOp.lineId, quantity: rawOp.quantity });
        break;
      }
      case "removeLine": {
        if (typeof rawOp.lineId !== "string") {
          throw new ModelOutputError("llm", `operation ${index} is not a valid removeLine`);
        }
        operations.push({ op: "removeLine", lineId: rawOp.lineId });
        break;
      }
      default:
        throw new ModelOutputError("llm", `operation ${index} has unknown op "${rawOp.op}"`);
    }
  }
  return { operations };
}

function readUsage(body: Record<string, unknown>): { inputTokens: number; outputTokens: number } {
  const usage = isRecord(body.usage) ? body.usage : {};
  const input = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : 0;
  const output = typeof usage.completion_tokens === "number" ? usage.completion_tokens : 0;
  return { inputTokens: input, outputTokens: output };
}

/**
 * Generic OpenAI-compatible chat completions adapter.
 * It sends one system prompt and one user message. It reads JSON from the reply text.
 */
export class LlmLanguageModel implements LanguageModel {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(config: LlmLanguageModelConfig) {
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.model = config.model;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 20_000;
  }

  async proposePatch(input: ProposePatchInput): Promise<ProposedPatch> {
    const userPayload = {
      mode: input.mode ?? "utterance",
      transcript: input.transcript,
      menu: describeMenuForPrompt(input.menu),
      draft: input.draft,
    };
    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: JSON.stringify(userPayload) },
    ];

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: this.model, messages, temperature: 0 }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new ProviderError("llm", `request failed: ${errorMessage(error)}`);
    }

    const raw = await response.text();
    if (!response.ok) {
      throw new ProviderError("llm", `HTTP ${response.status}: ${providerMessage(raw)}`, response.status);
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new ProviderError("llm", "response is not JSON");
    }
    if (!isRecord(body) || !Array.isArray(body.choices) || body.choices.length === 0) {
      throw new ProviderError("llm", "response has no choices");
    }
    const first = body.choices[0];
    const content = isRecord(first) && isRecord(first.message) ? first.message.content : undefined;
    if (typeof content !== "string") {
      throw new ModelOutputError("llm", "response has no message content");
    }
    return { patch: parsePatch(extractJsonObject(content)), usage: readUsage(body) };
  }
}
