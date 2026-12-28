import type { MenuSource } from "@thela/core";

export type ProviderStatus = {
  speechInput: boolean;
  /** Sarvam Realtime Streaming is available for live partial transcripts. */
  streamingSpeechInput: boolean;
  speechOutput: boolean;
  decision: "jev" | "local";
  parser: "llm" | "local";
  menuImport: boolean;
};

export type MenuSummary = {
  id: string;
  name: string;
  currency: string;
  itemCount: number;
  categoryCount: number;
  optionGroupCount: number;
  source?: MenuSource;
  builtIn: boolean;
};
