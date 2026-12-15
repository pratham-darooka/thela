import type { EvalReport } from "./types";

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/** Build a plain-text summary for terminals and CI logs. */
export function formatReport(report: EvalReport): string {
  const lines: string[] = [];
  lines.push(`voice-kiosk evals (${report.mode} mode, menu ${report.menuId})`);
  lines.push(`Cases passed: ${report.passedCases}/${report.totalCases}`);
  lines.push(`Cart exact match rate: ${percent(report.cartExactMatchRate)}`);
  lines.push(`Clarification rate: ${percent(report.clarificationRate)} (${report.clarifiedTurns}/${report.totalTurns} turns)`);
  lines.push(`Latency p50: ${report.p50LatencyMs} ms, p95: ${report.p95LatencyMs} ms`);
  lines.push(`Tokens: ${report.usage.inputTokens} input, ${report.usage.outputTokens} output`);
  lines.push("");
  lines.push("Cases:");
  for (const outcome of report.cases) {
    lines.push(`  ${outcome.passed ? "PASS" : "FAIL"}  ${outcome.id}  (${outcome.turns.length} turns)`);
    for (const problem of outcome.problems) lines.push(`        - ${problem}`);
  }
  return lines.join("\n");
}
