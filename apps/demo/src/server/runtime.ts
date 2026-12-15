import { existsSync } from "node:fs";
import path from "node:path";
import { KioskSessionService, type KioskSession, type Menu } from "@voice-kiosk/core";
import {
  ElevenLabsTextToSpeech,
  FileMenuCatalog,
  InMemoryOrderSink,
  InMemorySessionStore,
  JevDecisionModel,
  LlmLanguageModel,
  RuleBasedDecisionModel,
  RuleBasedLanguageModel,
  SarvamSpeechToText,
} from "@voice-kiosk/adapters";

export type ProviderStatus = {
  speechInput: boolean;
  speechOutput: boolean;
  decision: "jev" | "local";
  parser: "llm" | "local";
};

export type AppRuntime = {
  session: KioskSession;
  menu: Menu;
  menuId: string;
  providers: ProviderStatus;
};

const RUNTIME_KEY = Symbol.for("voice-kiosk.runtime");
const DEFAULT_MENU_ID = "sadak-chaap";
const MENU_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const DEFAULT_ELEVENLABS_VOICE_ID = "JBFqnCBsd6RMkjVDRZzb";

function resolveMenuId(): string {
  const menuId = (process.env.MENU_ID ?? DEFAULT_MENU_ID).trim().toLowerCase();
  if (!MENU_ID_PATTERN.test(menuId)) {
    throw new Error(`MENU_ID "${menuId}" is not a valid menu id. Use lowercase letters, digits, and hyphens.`);
  }
  return menuId;
}

function resolveMenuDir(menuId: string): string {
  const configured = process.env.MENU_DIR;
  const candidates = configured
    ? [path.resolve(configured)]
    : [
        path.join(process.cwd(), "examples", "menus"),
        path.resolve(process.cwd(), "..", "..", "examples", "menus"),
        path.resolve(process.cwd(), "..", "examples", "menus"),
      ];
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, `${menuId}.json`))) return candidate;
  }
  throw new Error(`Menu file ${menuId}.json was not found. Set MENU_DIR to the menu directory.`);
}

async function buildRuntime(): Promise<AppRuntime> {
  const env = process.env;
  const menuId = resolveMenuId();
  const menus = new FileMenuCatalog(resolveMenuDir(menuId));
  const menu = await menus.get(menuId);

  const decision = env.JEV_API_KEY
    ? new JevDecisionModel({
        apiKey: env.JEV_API_KEY,
        ...(env.JEV_MODEL ? { model: env.JEV_MODEL } : {}),
      })
    : new RuleBasedDecisionModel();

  const useLlm = Boolean(env.LLM_API_KEY && env.LLM_BASE_URL && env.LLM_MODEL);
  const language = useLlm
    ? new LlmLanguageModel({ apiKey: env.LLM_API_KEY ?? "", baseUrl: env.LLM_BASE_URL ?? "", model: env.LLM_MODEL ?? "" })
    : new RuleBasedLanguageModel();

  const speechToText = env.SARVAM_API_KEY
    ? new SarvamSpeechToText({
        apiKey: env.SARVAM_API_KEY,
        ...(env.SARVAM_STT_MODEL ? { model: env.SARVAM_STT_MODEL } : {}),
      })
    : undefined;

  const textToSpeech = env.ELEVENLABS_API_KEY
    ? new ElevenLabsTextToSpeech({
        apiKey: env.ELEVENLABS_API_KEY,
        voiceId: env.ELEVENLABS_VOICE_ID ?? DEFAULT_ELEVENLABS_VOICE_ID,
        ...(env.ELEVENLABS_MODEL_ID ? { modelId: env.ELEVENLABS_MODEL_ID } : {}),
      })
    : undefined;

  const session = new KioskSessionService({
    menus,
    store: new InMemorySessionStore(),
    orders: new InMemoryOrderSink(),
    decision,
    language,
    ...(speechToText ? { speechToText } : {}),
    ...(textToSpeech ? { textToSpeech } : {}),
  });

  return {
    session,
    menu,
    menuId: menu.id,
    providers: {
      speechInput: Boolean(speechToText),
      speechOutput: Boolean(textToSpeech),
      decision: env.JEV_API_KEY ? "jev" : "local",
      parser: useLlm ? "llm" : "local",
    },
  };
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
