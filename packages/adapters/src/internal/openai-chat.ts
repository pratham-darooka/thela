import { ModelOutputError, ProviderError, type TokenUsage } from "@thela/core";
import { errorMessage, isRecord, providerMessage, type FetchLike } from "./http";

export type ChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string | ChatContentPart[];
};

export type ChatCompletionRequest = {
  apiKey: string;
  baseUrl: string;
  model: string;
  messages: ChatMessage[];
  fetchImpl: FetchLike;
  timeoutMs: number;
  provider?: string;
};

export type ChatCompletionResult = {
  content: string;
  usage: TokenUsage;
};

/** Read token usage from an OpenAI-compatible chat completions body. */
export function readUsage(body: Record<string, unknown>): TokenUsage {
  const usage = isRecord(body.usage) ? body.usage : {};
  const input = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : 0;
  const output = typeof usage.completion_tokens === "number" ? usage.completion_tokens : 0;
  return { inputTokens: input, outputTokens: output };
}

/**
 * Call an OpenAI-compatible chat completions endpoint and return the reply text.
 * Errors are mapped to ProviderError or ModelOutputError with safe messages.
 */
export async function requestChatCompletionJson(request: ChatCompletionRequest): Promise<ChatCompletionResult> {
  const provider = request.provider ?? "llm";
  const baseUrl = request.baseUrl.replace(/\/+$/, "");

  let response: Response;
  try {
    response = await request.fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${request.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: request.model, messages: request.messages, temperature: 0 }),
      signal: AbortSignal.timeout(request.timeoutMs),
    });
  } catch (error) {
    throw new ProviderError(provider, `request failed: ${errorMessage(error)}`);
  }

  let raw: string;
  try {
    raw = await response.text();
  } catch (error) {
    throw new ProviderError(provider, `response failed: ${errorMessage(error)}`);
  }
  if (!response.ok) {
    throw new ProviderError(provider, `HTTP ${response.status}: ${providerMessage(raw)}`, response.status);
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new ProviderError(provider, "response is not JSON");
  }
  if (!isRecord(body) || !Array.isArray(body.choices) || body.choices.length === 0) {
    throw new ProviderError(provider, "response has no choices");
  }
  const first = body.choices[0];
  const content = isRecord(first) && isRecord(first.message) ? first.message.content : undefined;
  if (typeof content !== "string") {
    throw new ModelOutputError(provider, "response has no message content");
  }
  return { content, usage: readUsage(body) };
}

/** Read one JSON object from model text. Accepts bare JSON, code fences, and prose around one object. */
export function extractJsonObject(text: string, provider = "llm"): unknown {
  let cleaned = text.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(cleaned);
  if (fence?.[1] !== undefined) cleaned = fence[1].trim();
  try {
    return JSON.parse(cleaned) as unknown;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end <= start) throw new ModelOutputError(provider, "reply has no JSON object");
    try {
      return JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    } catch {
      throw new ModelOutputError(provider, "reply is not valid JSON");
    }
  }
}
