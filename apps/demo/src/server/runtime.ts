import { KioskSessionService, type KioskSession, type Menu, type StreamingSpeechToText } from "@thela/core";
import {
  ElevenLabsTextToSpeech,
  InMemoryOrderSink,
  InMemorySessionStore,
  JevDecisionModel,
  LlmLanguageModel,
  LlmMenuDrafter,
  RuleBasedDecisionModel,
  RuleBasedLanguageModel,
  SarvamSpeechToText,
  SarvamTextToSpeech,
} from "@thela/adapters";
import type { ProviderStatus } from "@/lib/types";
import { createMenuCatalog, type ThelaMenuCatalog } from "./menu-store";
import { createRealtimeSpeechToTextFromEnv } from "./voice-stream";


export type LlmSettings = {
  apiKey: string;
  baseUrl: string;
  model: string;
};

export type AppRuntime = {
  session: KioskSession;
  catalog: ThelaMenuCatalog;
  menu: Menu;
  menuId: string;
  providers: ProviderStatus;
  llm: LlmSettings | null;
  /** Present when SARVAM_API_KEY is set. Used by the WebSocket voice stream route. */
  realtimeSpeechToText?: StreamingSpeechToText;
};

const RUNTIME_KEY = Symbol.for("thela.runtime");
const DEFAULT_MENU_ID = "thela-coffee";
const MENU_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const DEFAULT_ELEVENLABS_VOICE_ID = "JBFqnCBsd6RMkjVDRZzb";

function resolveMenuId(): string {
  const menuId = (process.env.MENU_ID ?? DEFAULT_MENU_ID).trim().toLowerCase();
  if (!MENU_ID_PATTERN.test(menuId)) {
    throw new Error(`MENU_ID "${menuId}" is not a valid menu id. Use lowercase letters, digits, and hyphens.`);
  }
  return menuId;
}

function resolveLlm(env: NodeJS.ProcessEnv): LlmSettings | null {
  if (!env.LLM_API_KEY || !env.LLM_BASE_URL || !env.LLM_MODEL) return null;
  return { apiKey: env.LLM_API_KEY, baseUrl: env.LLM_BASE_URL, model: env.LLM_MODEL };
}

/** Read an explicit opt-in flag. Spoken replies cost money per turn, so Sarvam TTS stays off unless asked. */
function isOn(value: string | undefined): boolean {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized === "on" || normalized === "true" || normalized === "1";
}

async function buildRuntime(): Promise<AppRuntime> {
  const env = process.env;
  const menuId = resolveMenuId();
  const catalog = createMenuCatalog();
  const menu = await catalog.get(menuId);

  const decision = env.JEV_API_KEY
    ? new JevDecisionModel({
        apiKey: env.JEV_API_KEY,
        ...(env.JEV_MODEL ? { model: env.JEV_MODEL } : {}),
      })
    : new RuleBasedDecisionModel();

  const llm = resolveLlm(env);
  const language = llm ? new LlmLanguageModel(llm) : new RuleBasedLanguageModel();

  const speechToText = env.SARVAM_API_KEY
    ? new SarvamSpeechToText({
        apiKey: env.SARVAM_API_KEY,
        ...(env.SARVAM_STT_MODEL ? { model: env.SARVAM_STT_MODEL } : {}),
      })
    : undefined;
  const realtimeSpeechToText = createRealtimeSpeechToTextFromEnv(env);

  // Spoken replies: ElevenLabs when its key is set, otherwise Sarvam Bulbul when the same
  // Sarvam key is present and SARVAM_TTS is explicitly on. This keeps the shared demo key
  // from paying for speech on every turn unless the operator opts in.
  const textToSpeech = env.ELEVENLABS_API_KEY
    ? new ElevenLabsTextToSpeech({
        apiKey: env.ELEVENLABS_API_KEY,
        voiceId: env.ELEVENLABS_VOICE_ID ?? DEFAULT_ELEVENLABS_VOICE_ID,
        ...(env.ELEVENLABS_MODEL_ID ? { modelId: env.ELEVENLABS_MODEL_ID } : {}),
      })
    : env.SARVAM_API_KEY && isOn(env.SARVAM_TTS)
      ? new SarvamTextToSpeech({
          apiKey: env.SARVAM_API_KEY,
          ...(env.SARVAM_TTS_MODEL ? { model: env.SARVAM_TTS_MODEL } : {}),
          ...(env.SARVAM_TTS_SPEAKER ? { speaker: env.SARVAM_TTS_SPEAKER } : {}),
          ...(env.SARVAM_TTS_LANGUAGE ? { languageCode: env.SARVAM_TTS_LANGUAGE } : {}),
        })
      : undefined;

  const session = new KioskSessionService({
    menus: catalog,
    store: new InMemorySessionStore(),
    orders: new InMemoryOrderSink(),
    decision,
    language,
    ...(speechToText ? { speechToText } : {}),
    ...(textToSpeech ? { textToSpeech } : {}),
  });

  return {
    session,
    catalog,
    menu,
    menuId: menu.id,
    llm,
    ...(realtimeSpeechToText ? { realtimeSpeechToText } : {}),
    providers: {
      speechInput: Boolean(speechToText),
      streamingSpeechInput: Boolean(realtimeSpeechToText),
      speechOutput: Boolean(textToSpeech),
      decision: env.JEV_API_KEY ? "jev" : "local",
      parser: llm ? "llm" : "local",
      menuImport: Boolean(llm),
    },
  };
}

/** Build a menu drafter for the configured LLM, or null when no LLM key is set. */
export function createMenuDrafter(runtime: AppRuntime): LlmMenuDrafter | null {
  return runtime.llm ? new LlmMenuDrafter(runtime.llm) : null;
}

/** Return the process-wide runtime for the MENU_ID menu. It is created once and kept on globalThis across hot reloads. */
export async function getRuntime(): Promise<AppRuntime> {
  const store = globalThis as typeof globalThis & { [RUNTIME_KEY]?: Promise<AppRuntime> };
  let runtime = store[RUNTIME_KEY];
  if (!runtime) {
    runtime = buildRuntime();
    store[RUNTIME_KEY] = runtime;
    void runtime.catch(() => {
      delete store[RUNTIME_KEY];
    });
  }
  return runtime;
}
