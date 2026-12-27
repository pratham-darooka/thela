import { readFile } from "node:fs/promises";
import {
  KioskSessionService,
  type CartLineView,
  type DecisionModel,
  type LanguageModel,
  type MenuCatalog,
  type OrderSink,
  type SessionStore,
  type TurnResult,
} from "@thela/core";
import {
  FileMenuCatalog,
  InMemoryOrderSink,
  InMemorySessionStore,
  RuleBasedDecisionModel,
  RuleBasedLanguageModel,
} from "@thela/adapters";
import type { CaseOutcome, EvalCase, EvalClarification, EvalReport, ExpectedLine, TurnOutcome, UtteranceFile } from "./types";

export type ResolvedAdapters = {
  menus: MenuCatalog;
  store: SessionStore;
  orders: OrderSink;
  decision: DecisionModel;
  language: LanguageModel;
};

export type RunEvalsOptions = {
  mode: "local" | "live";
  utterances: UtteranceFile;
  adapters: ResolvedAdapters;
};

function linesEqual(actual: CartLineView[], expected: ExpectedLine[]): boolean {
  if (actual.length !== expected.length) return false;
  return expected.every((line, index) => {
    const candidate = actual[index];
    if (!candidate) return false;
    if (candidate.itemId !== line.itemId || candidate.quantity !== line.quantity) return false;
    if (candidate.options.length !== line.optionIds.length) return false;
    return line.optionIds.every((optionId, optionIndex) => candidate.options[optionIndex]?.id === optionId);
  });
}

function formatExpected(lines: ExpectedLine[]): string {
  if (lines.length === 0) return "[]";
  return lines.map((line) => `${line.itemId} x${line.quantity} [${line.optionIds.join(", ")}]`).join("; ");
}

function formatActual(lines: CartLineView[]): string {
  if (lines.length === 0) return "[]";
  return lines
    .map((line) => `${line.itemId} x${line.quantity} [${line.options.map((option) => option.id).join(", ")}]`)
    .join("; ");
}

function clarificationProblems(expected: EvalClarification, actual: TurnResult["clarification"]): string[] {
  const problems: string[] = [];
  if (!actual) {
    problems.push("expected a structured clarification, got none");
    return problems;
  }
  if (expected.reason && actual.reason !== expected.reason) {
    problems.push(`expected clarification reason ${expected.reason}, got ${actual.reason}`);
  }
  if (expected.sourceText !== undefined && actual.sourceText !== expected.sourceText) {
    problems.push(`expected clarification source "${expected.sourceText}", got "${actual.sourceText ?? ""}"`);
  }
  if (expected.partial !== undefined && Boolean(actual.partial) !== expected.partial) {
    problems.push(`expected partial=${expected.partial}, got ${Boolean(actual.partial)}`);
  }
  if (expected.candidateItemIds) {
    const expectedIds = [...expected.candidateItemIds].sort();
    const actualIds = actual.candidates.map((candidate) => candidate.id).sort();
    if (JSON.stringify(expectedIds) !== JSON.stringify(actualIds)) {
      problems.push(`expected candidates [${expectedIds.join(", ")}], got [${actualIds.join(", ")}]`);
    }
  }
  return problems;
}

function percentile(values: number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const rank = Math.max(1, Math.ceil(fraction * sorted.length));
  return Math.round(sorted[rank - 1] ?? 0);
}

async function runCase(caseData: EvalCase, menuId: string, adapters: ResolvedAdapters): Promise<CaseOutcome> {
  const service = new KioskSessionService({
    menus: adapters.menus,
    store: new InMemorySessionStore(),
    orders: new InMemoryOrderSink(),
    decision: adapters.decision,
    language: adapters.language,
  });
  const started = await service.start(menuId);
  const sessionId = started.sessionId;

  const turns: TurnOutcome[] = [];
  const problems: string[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };
  const latenciesMs: number[] = [];
  let lastResult: TurnResult | undefined;
  let lastExpectedLines: ExpectedLine[] | undefined;

  const record = (result: TurnResult) => {
    usage.inputTokens += result.usage.inputTokens;
    usage.outputTokens += result.usage.outputTokens;
    latenciesMs.push(result.timingsMs.total);
    lastResult = result;
  };

  for (const turn of caseData.turns) {
    try {
      const result = await service.submitText(sessionId, turn.say);
      record(result);
      const statusMatched = result.status === turn.status;
      const intentMatched = turn.intent === undefined || result.intent === turn.intent;
      const subtotalMatched = result.cart.subtotalMinor === turn.subtotalMinor;
      const cartMatched = linesEqual(result.cart.lines, turn.cart);
      const clarificationChecks = turn.clarification
        ? clarificationProblems(turn.clarification, result.clarification)
        : [];
      const clarificationMatched = clarificationChecks.length === 0;
      turns.push({
        say: turn.say,
        expectedStatus: turn.status,
        actualStatus: result.status,
        statusMatched,
        cartMatched,
        ...(turn.clarification ? { clarificationMatched } : {}),
      });
      if (!statusMatched) problems.push(`"${turn.say}": expected status ${turn.status}, got ${result.status}`);
      if (!intentMatched) problems.push(`"${turn.say}": expected intent ${turn.intent}, got ${result.intent}`);
      if (!subtotalMatched) problems.push(`"${turn.say}": expected subtotal ${turn.subtotalMinor}, got ${result.cart.subtotalMinor}`);
      if (!cartMatched) {
        problems.push(`"${turn.say}": expected cart ${formatExpected(turn.cart)}, got ${formatActual(result.cart.lines)}`);
      }
      for (const check of clarificationChecks) problems.push(`"${turn.say}": ${check}`);
      lastExpectedLines = turn.cart;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      turns.push({ say: turn.say, expectedStatus: turn.status, actualStatus: "error", statusMatched: false, cartMatched: false, error: message });
      problems.push(`"${turn.say}": threw ${message}`);
      lastExpectedLines = undefined;
      lastResult = undefined;
    }
  }

  if (caseData.confirm) {
    const label = "confirm button";
    const totalMinor = caseData.confirm.totalMinor;
    try {
      const result = await service.confirm(sessionId);
      record(result);
      if (result.status !== "confirmed") problems.push(`"${label}": expected status confirmed, got ${result.status}`);
      if (result.order?.totalMinor !== totalMinor) {
        problems.push(`"${label}": expected total ${totalMinor}, got ${result.order?.totalMinor ?? "none"}`);
      }
      if (result.cart.lines.length !== 0) problems.push(`"${label}": expected an empty cart after confirm`);
      const ok = problems.length === 0;
      turns.push({ say: label, expectedStatus: "confirmed", actualStatus: result.status, statusMatched: ok, cartMatched: result.cart.lines.length === 0 });
      lastExpectedLines = [];
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      turns.push({ say: label, expectedStatus: "confirmed", actualStatus: "error", statusMatched: false, cartMatched: false, error: message });
      problems.push(`"${label}": threw ${message}`);
      lastExpectedLines = undefined;
    }
  }

  return {
    id: caseData.id,
    description: caseData.description,
    passed: problems.length === 0,
    cartExactMatch: lastResult !== undefined && lastExpectedLines !== undefined && linesEqual(lastResult.cart.lines, lastExpectedLines),
    turns,
    problems,
    usage,
    latenciesMs,
  };
}

/** Run every utterance case and compute aggregate quality and latency metrics. */
export async function runEvals(options: RunEvalsOptions): Promise<EvalReport> {
  const outcomes: CaseOutcome[] = [];
  for (const caseData of options.utterances.cases) {
    outcomes.push(await runCase(caseData, options.utterances.menuId, options.adapters));
  }

  const totalTurns = outcomes.reduce((sum, outcome) => sum + outcome.turns.length, 0);
  const clarifiedTurns = outcomes.reduce(
    (sum, outcome) => sum + outcome.turns.filter((turn) => turn.actualStatus === "clarified").length,
    0,
  );
  const latencies = outcomes.flatMap((outcome) => outcome.latenciesMs);
  const usage = outcomes.reduce(
    (sum, outcome) => ({
      inputTokens: sum.inputTokens + outcome.usage.inputTokens,
      outputTokens: sum.outputTokens + outcome.usage.outputTokens,
    }),
    { inputTokens: 0, outputTokens: 0 },
  );
  const cartMatches = outcomes.filter((outcome) => outcome.cartExactMatch).length;

  return {
    mode: options.mode,
    menuId: options.utterances.menuId,
    totalCases: outcomes.length,
    passedCases: outcomes.filter((outcome) => outcome.passed).length,
    totalTurns,
    clarifiedTurns,
    cartExactMatchRate: outcomes.length === 0 ? 0 : cartMatches / outcomes.length,
    clarificationRate: totalTurns === 0 ? 0 : clarifiedTurns / totalTurns,
    p50LatencyMs: percentile(latencies, 0.5),
    p95LatencyMs: percentile(latencies, 0.95),
    usage,
    cases: outcomes,
  };
}

export async function loadUtterances(file: string): Promise<UtteranceFile> {
  const raw = await readFile(file, "utf8");
  return JSON.parse(raw) as UtteranceFile;
}

/** Rule-based decision and parser adapters for offline evaluation. */
export function localAdapters(menuDir: string): ResolvedAdapters {
  return {
    menus: new FileMenuCatalog(menuDir),
    store: new InMemorySessionStore(),
    orders: new InMemoryOrderSink(),
    decision: new RuleBasedDecisionModel(),
    language: new RuleBasedLanguageModel(),
  };
}
