import type { ClarificationReason, Intent, TurnStatus } from "@thela/core";

export type ExpectedLine = {
  itemId: string;
  quantity: number;
  optionIds: string[];
};

export type EvalClarification = {
  reason?: ClarificationReason;
  sourceText?: string;
  candidateItemIds?: string[];
  partial?: boolean;
};

export type EvalTurn = {
  say: string;
  status: TurnStatus;
  intent?: Intent;
  cart: ExpectedLine[];
  subtotalMinor: number;
  /** When present, the turn must ask a targeted question with these details. */
  clarification?: EvalClarification;
};

export type EvalCase = {
  id: string;
  description: string;
  turns: EvalTurn[];
  confirm?: { totalMinor: number };
};

export type UtteranceFile = {
  menuId: string;
  cases: EvalCase[];
};

export type TurnOutcome = {
  say: string;
  expectedStatus: TurnStatus;
  actualStatus: TurnStatus | "error";
  statusMatched: boolean;
  cartMatched: boolean;
  clarificationMatched?: boolean;
  error?: string;
};

export type CaseOutcome = {
  id: string;
  description: string;
  passed: boolean;
  cartExactMatch: boolean;
  turns: TurnOutcome[];
  problems: string[];
  usage: { inputTokens: number; outputTokens: number };
  latenciesMs: number[];
};

export type EvalReport = {
  mode: "local" | "live";
  menuId: string;
  totalCases: number;
  passedCases: number;
  totalTurns: number;
  clarifiedTurns: number;
  cartExactMatchRate: number;
  clarificationRate: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  usage: { inputTokens: number; outputTokens: number };
  cases: CaseOutcome[];
};
