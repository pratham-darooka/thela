import type { DecisionAnswer, DecisionModel, DecisionQuestion } from "@voice-kiosk/core";
import { ProviderError } from "@voice-kiosk/core";
import { errorMessage, isRecord, providerMessage, type FetchLike } from "../internal/http";

export type JevDecisionModelConfig = {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
};

function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * TypeSafe Jev System One decision model over `POST /v1/systemone`.
 * Docs: https://docs.typesafe.ai/api
 */
export class JevDecisionModel implements DecisionModel {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(config: JevDecisionModelConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? "jev-latest";
    this.baseUrl = (config.baseUrl ?? "https://api.typesafe.ai").replace(/\/+$/, "");
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 10_000;
  }

  async choose(state: string, question: DecisionQuestion): Promise<DecisionAnswer> {
    const optionIds = Object.keys(question.options);
    if (optionIds.length === 0) throw new ProviderError("jev", "question has no options");

    const payload = {
      model: this.model,
      state,
      questions: {
        intent: { type: "choice", instructions: question.instructions, criteria: question.options },
      },
    };

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/v1/systemone`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new ProviderError("jev", `request failed: ${errorMessage(error)}`);
    }

    const raw = await response.text();
    if (!response.ok) {
      throw new ProviderError("jev", `HTTP ${response.status}: ${providerMessage(raw)}`, response.status);
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new ProviderError("jev", "response is not JSON");
    }
    if (!isRecord(body) || !isRecord(body.answers) || !isRecord(body.answers.intent)) {
      throw new ProviderError("jev", "response has no intent answer");
    }
    const answer = body.answers.intent;
    const choice = answer.choice;
    if (typeof choice !== "string" || !optionIds.includes(choice)) {
      throw new ProviderError("jev", "response choice is not one of the options");
    }
    const confidence = readNumber(answer.confidence) ?? 0;
    const probabilities: Record<string, number> = {};
    if (isRecord(answer.probabilities)) {
      for (const [key, value] of Object.entries(answer.probabilities)) {
        const probability = readNumber(value);
        if (probability !== undefined) probabilities[key] = probability;
      }
    }
    const usage = isRecord(body.usage) ? body.usage : {};
    return {
      choice,
      confidence,
      probabilities,
      usage: {
        inputTokens: readNumber(usage.input_tokens) ?? 0,
        outputTokens: readNumber(usage.output_tokens) ?? 0,
      },
    };
  }
}
