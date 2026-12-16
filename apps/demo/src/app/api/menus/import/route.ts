import {
  MenuImportService,
  MenuValidationError,
  ModelOutputError,
  ProviderError,
  parseMenu,
  type Menu,
  type MenuSource,
} from "@thela/core";
import { parseMenuUpload } from "@thela/adapters";
import { NextResponse } from "next/server";
import { badRequest, isErrorNamed, jsonError } from "@/server/http";
import { createMenuDrafter, getRuntime } from "@/server/runtime";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_NAME_CHARS = 120;
const MAX_NOTES_CHARS = 1000;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

type ImportProblem = { status: number; code: string; message: string };

class ImportError extends Error {
  constructor(readonly problem: ImportProblem) {
    super(problem.message);
    this.name = "ImportError";
  }
}

function readField(form: FormData, key: string, maxChars: number, label: string): string | undefined {
  const value = form.get(key);
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new ImportError({ status: 400, code: "INVALID_FORM", message: `${label} must be text.` });
  const trimmed = value.trim();
  if (trimmed.length > maxChars) {
    throw new ImportError({ status: 400, code: "FIELD_TOO_LONG", message: `${label} is too long. Keep it under ${maxChars} characters.` });
  }
  return trimmed === "" ? undefined : trimmed;
}

function mapImportError(error: unknown): NextResponse {
  if (error instanceof ImportError) return jsonError(error.problem.status, error.problem.code, error.problem.message);
  if (error instanceof MenuValidationError || isErrorNamed(error, "MenuValidationError")) {
    return jsonError(422, "MENU_REJECTED", error.message);
  }
  if (error instanceof ModelOutputError || isErrorNamed(error, "ModelOutputError")) {
    const provider = (error as Partial<ModelOutputError>).provider ?? "unknown";
    console.error(`[thela] menu import output failure (${provider}): ${error.message}`);
    const detail = error.message.length > 300 ? `${error.message.slice(0, 300)}…` : error.message;
    return jsonError(422, "IMPORT_FAILED", `The AI could not build a valid menu. ${detail}`);
  }
  if (error instanceof ProviderError || isErrorNamed(error, "ProviderError")) {
    const provider = (error as Partial<ProviderError>).provider ?? "unknown";
    console.error(`[thela] menu import provider failure (${provider}): ${error.message}`);
    return jsonError(502, "PROVIDER_UNAVAILABLE", "The AI service did not respond. Check the LLM settings and try again.");
  }
  console.error("[thela] unexpected menu import error", error);
  return jsonError(500, "INTERNAL", "Something went wrong while importing the menu.");
}

/**
 * Import any restaurant menu.
 * Send multipart form data with `text` or a `file` (PDF, image, .txt, .md, .json),
 * plus optional name, currency, outlet, sourceUrl, and notes.
 * JSON menus are validated locally. Other formats go through the AI menu drafter.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const runtime = await getRuntime();
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return badRequest("The menu upload could not be read. Send form data with menu text or a file.", "INVALID_FORM");
    }

    const text = readField(form, "text", 80_000, "Menu text");
    const name = readField(form, "name", MAX_NAME_CHARS, "Menu name");
    const currency = readField(form, "currency", 3, "Currency")?.toUpperCase();
    if (currency !== undefined && !CURRENCY_PATTERN.test(currency)) {
      throw new ImportError({ status: 400, code: "BAD_CURRENCY", message: "Choose a three-letter currency code, such as INR or USD." });
    }
    const outlet = readField(form, "outlet", MAX_NAME_CHARS, "Outlet");
    const sourceUrl = readField(form, "sourceUrl", 500, "Source URL");
    if (sourceUrl !== undefined) {
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(sourceUrl);
      } catch {
        throw new ImportError({ status: 400, code: "BAD_URL", message: "Enter a valid http or https link, or leave it blank." });
      }
      if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
        throw new ImportError({ status: 400, code: "BAD_URL", message: "Enter a valid http or https link, or leave it blank." });
      }
    }
    const notes = readField(form, "notes", MAX_NOTES_CHARS, "Notes");

    const rawFile = form.get("file");
    const hasFile = rawFile instanceof File;
    if (hasFile && rawFile.size === 0) {
      throw new ImportError({ status: 400, code: "FILE_EMPTY", message: "The attached file is empty." });
    }
    if (hasFile && rawFile.size > MAX_FILE_BYTES) {
      throw new ImportError({ status: 400, code: "FILE_TOO_LARGE", message: "That file is too large. Keep it under 20 MB." });
    }
    if (text === undefined && !hasFile) {
      throw new ImportError({ status: 400, code: "MENU_REQUIRED", message: "Paste the menu text or attach a menu file." });
    }
    if (text !== undefined && hasFile) {
      throw new ImportError({ status: 400, code: "TOO_MANY_INPUTS", message: "Add a menu file or paste the menu text, not both." });
    }

    const today = new Date().toISOString().slice(0, 10);

    if (hasFile) {
      const parsed = await parseMenuUpload({
        fileName: rawFile.name,
        mimeType: rawFile.type,
        bytes: new Uint8Array(await rawFile.arrayBuffer()),
      });

      if (parsed.kind === "json") {
        const menu = parseMenu(parsed.value);
        const id = await runtime.catalog.uniqueId(menu.id);
        const source: MenuSource = menu.source ?? { provider: "JSON upload", fetchedAt: today };
        const savedMenu: Menu = { ...menu, id, source };
        const saved = await runtime.catalog.save(savedMenu);
        return NextResponse.json({
          menu: savedMenu,
          menus: await runtime.catalog.list(),
          persisted: saved.persisted,
          attempts: 0,
          usage: { inputTokens: 0, outputTokens: 0 },
        });
      }

      if (parsed.kind === "image") {
        const drafter = createMenuDrafter(runtime);
        if (!drafter) return notConfigured();
        const importer = new MenuImportService(drafter);
        const result = await importer.importMenu({ images: [parsed.image], name, currency, outlet, sourceUrl, notes });
        return saveImport(runtime, result.menu, result.attempts, result.usage);
      }

      const drafter = createMenuDrafter(runtime);
      if (!drafter) return notConfigured();
      const importer = new MenuImportService(drafter);
      const result = await importer.importMenu({ text: parsed.text, name, currency, outlet, sourceUrl, notes });
      return saveImport(runtime, result.menu, result.attempts, result.usage);
    }

    const drafter = createMenuDrafter(runtime);
    if (!drafter) return notConfigured();
    const importer = new MenuImportService(drafter);
    const result = await importer.importMenu({ text: text ?? "", name, currency, outlet, sourceUrl, notes });
    return saveImport(runtime, result.menu, result.attempts, result.usage);
  } catch (error) {
    return mapImportError(error);
  }
}

async function saveImport(
  runtime: Awaited<ReturnType<typeof getRuntime>>,
  menu: Menu,
  attempts: number,
  usage: { inputTokens: number; outputTokens: number },
): Promise<NextResponse> {
  const id = await runtime.catalog.uniqueId(menu.id);
  const savedMenu: Menu = id === menu.id ? menu : { ...menu, id };
  const saved = await runtime.catalog.save(savedMenu);
  return NextResponse.json({
    menu: savedMenu,
    menus: await runtime.catalog.list(),
    persisted: saved.persisted,
    attempts,
    usage,
  });
}

function notConfigured(): NextResponse {
  return jsonError(
    503,
    "MENU_IMPORT_NOT_CONFIGURED",
    "AI menu import needs an LLM key. Add LLM_API_KEY, LLM_BASE_URL, and LLM_MODEL to apps/demo/.env.local. Thela JSON menus work without it.",
  );
}
