import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FileMenuCatalog,
  InMemoryOrderSink,
  InMemorySessionStore,
  JevDecisionModel,
  LlmLanguageModel,
} from "@voice-kiosk/adapters";
import { formatReport } from "./report";
import { loadUtterances, localAdapters, runEvals, type ResolvedAdapters } from "./runner";
import type { EvalReport } from "./types";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(packageDir, "..", "..");
const utterancesDir = path.join(packageDir, "utterances");

type CliOptions = {
  mode: "local" | "live";
  json: boolean;
  utterancesPaths: string[] | null;
  menuDir: string;
};

function parseArgs(argv: string[]): CliOptions {
  let mode: "local" | "live" = "local";
  let json = false;
  let utterancesPaths: string[] | null = null;
  let menuDir = process.env.MENU_DIR ?? path.join(repoRoot, "examples", "menus");
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--mode") {
      const value = argv[index + 1];
      if (value !== "local" && value !== "live") throw new Error("--mode must be local or live");
      mode = value;
      index += 1;
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "--utterances") {
      const value = argv[index + 1];
      if (!value) throw new Error("--utterances needs a file path");
      utterancesPaths = utterancesPaths ?? [];
      utterancesPaths.push(path.resolve(value));
      index += 1;
    } else if (arg === "--menu-dir") {
      const value = argv[index + 1];
      if (!value) throw new Error("--menu-dir needs a directory path");
      menuDir = path.resolve(value);
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log("Usage: tsx packages/evals/src/cli.ts [--mode local|live] [--json] [--utterances file]... [--menu-dir dir]");
      console.log("Without --utterances, the command runs every .json file in packages/evals/utterances.");
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { mode, json, utterancesPaths, menuDir };
}

function liveAdapters(menuDir: string): ResolvedAdapters {
  const jevKey = process.env.JEV_API_KEY;
  const llmKey = process.env.LLM_API_KEY;
  const llmBaseUrl = process.env.LLM_BASE_URL;
  const llmModel = process.env.LLM_MODEL;
  const missing = [
    ["JEV_API_KEY", jevKey],
    ["LLM_API_KEY", llmKey],
    ["LLM_BASE_URL", llmBaseUrl],
    ["LLM_MODEL", llmModel],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length > 0) {
    throw new Error(`Live mode needs these environment variables: ${missing.join(", ")}`);
  }
  return {
    menus: new FileMenuCatalog(menuDir),
    store: new InMemorySessionStore(),
    orders: new InMemoryOrderSink(),
    decision: new JevDecisionModel({ apiKey: jevKey!, model: process.env.JEV_MODEL ?? "jev-latest" }),
    language: new LlmLanguageModel({ apiKey: llmKey!, baseUrl: llmBaseUrl!, model: llmModel! }),
  };
}

async function resolveUtteranceFiles(requested: string[] | null): Promise<string[]> {
  if (requested) return requested;
  const entries = await readdir(utterancesDir);
  const files = entries
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => path.join(utterancesDir, name));
  if (files.length === 0) throw new Error(`No utterance files found in ${utterancesDir}`);
  return files;
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const files = await resolveUtteranceFiles(options.utterancesPaths);
  const adapters = options.mode === "local" ? localAdapters(options.menuDir) : liveAdapters(options.menuDir);
  const reports: EvalReport[] = [];
  for (const file of files) {
    const utterances = await loadUtterances(file);
    const report = await runEvals({ mode: options.mode, utterances, adapters });
    reports.push(report);
  }
  if (options.json) {
    console.log(JSON.stringify(reports, null, 2));
  } else {
    console.log(reports.map((report) => formatReport(report)).join("\n\n"));
  }
  if (reports.some((report) => report.passedCases !== report.totalCases)) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
