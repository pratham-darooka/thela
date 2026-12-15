import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { formatReport } from "../src/report";
import { loadUtterances, localAdapters, runEvals } from "../src/runner";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(packageDir, "..", "..");
const utterancesPath = path.join(packageDir, "utterances", "mocha-house.json");
const sadakPath = path.join(packageDir, "utterances", "sadak-chaap.json");
const menuDir = path.join(repoRoot, "examples", "menus");

describe("Sadak Chaap evals", () => {
  it("passes every Sadak Chaap case with an exact cart match", async () => {
    const utterances = await loadUtterances(sadakPath);
    const report = await runEvals({ mode: "local", utterances, adapters: localAdapters(menuDir) });
    expect(report.menuId).toBe("sadak-chaap");
    expect(report.totalCases).toBeGreaterThanOrEqual(6);
    expect(report.passedCases).toBe(report.totalCases);
    expect(report.cartExactMatchRate).toBe(1);
    expect(report.clarifiedTurns).toBe(2);
    expect(report.totalTurns).toBeGreaterThan(10);
    for (const outcome of report.cases) {
      expect(outcome.problems, `${outcome.id}: ${outcome.problems.join(" | ")}`).toEqual([]);
    }
  });
});

describe("local evals", () => {
  it("passes every local utterance case with an exact cart match", async () => {
    const utterances = await loadUtterances(utterancesPath);
    const report = await runEvals({ mode: "local", utterances, adapters: localAdapters(menuDir) });
    expect(report.mode).toBe("local");
    expect(report.menuId).toBe("mocha-house");
    expect(report.totalCases).toBeGreaterThanOrEqual(10);
    expect(report.passedCases).toBe(report.totalCases);
    expect(report.cartExactMatchRate).toBe(1);
    expect(report.totalTurns).toBeGreaterThan(0);
    expect(report.clarifiedTurns).toBe(2);
    expect(report.clarificationRate).toBeCloseTo(report.clarifiedTurns / report.totalTurns);
    expect(report.p95LatencyMs).toBeGreaterThanOrEqual(report.p50LatencyMs);
    expect(report.usage).toEqual({ inputTokens: 0, outputTokens: 0 });
    for (const outcome of report.cases) {
      expect(outcome.problems, `${outcome.id}: ${outcome.problems.join(" | ")}`).toEqual([]);
    }
  });

  it("formats a readable report", async () => {
    const utterances = await loadUtterances(utterancesPath);
    const report = await runEvals({ mode: "local", utterances, adapters: localAdapters(menuDir) });
    const text = formatReport(report);
    expect(text).toContain("voice-kiosk evals (local mode, menu mocha-house)");
    expect(text).toContain("Cart exact match rate: 100.0%");
    expect(text).toContain("Clarification rate:");
    expect(text).toContain("Latency p50:");
    expect(text).toContain("Tokens: 0 input, 0 output");
    expect(text).toContain("PASS  large-oat-latte");
  });

  it("reports a failing case with a clear problem line when an expectation is wrong", async () => {
    const utterances = await loadUtterances(utterancesPath);
    const broken = structuredClone(utterances);
    const first = broken.cases[0];
    expect(first).toBeDefined();
    if (first) first.turns[0]!.subtotalMinor = 1;
    const report = await runEvals({ mode: "local", utterances: broken, adapters: localAdapters(menuDir) });
    expect(report.passedCases).toBe(report.totalCases - 1);
    const failed = report.cases.find((outcome) => !outcome.passed);
    expect(failed?.problems[0]).toContain("expected subtotal 1, got 36000");
  });
});
