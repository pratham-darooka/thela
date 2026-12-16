import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { MenuImportService, MenuValidationError, parseMenu, type Menu } from "@thela/core";
import { LlmMenuDrafter } from "./llm-menu-drafter";
import { parseMenuUpload } from "./read-menu-file";

const HELP = `Import a restaurant menu into Thela format.

Usage:
  npm run import-menu -- --file <path> [options]
  npm run import-menu -- --text "<menu text>" [options]

Input:
  --file <path>       Menu file: PDF, PNG, JPEG, WebP, .txt, .md, or Thela .json
  --text <text>       Raw menu text pasted on the command line

Options:
  --id <id>           Menu id (lowercase letters, digits, hyphens). Default: from the menu name
  --name <name>       Menu name shown in the kiosk. Default: from the menu
  --currency <code>   Three-letter currency code. Default: from the menu or INR
  --outlet <name>     Outlet or branch name for the source note
  --url <url>         Source URL for the source note
  --notes <text>      Extra guidance for the AI, such as "prices include tax"
  --out <dir>         Output directory. Default: examples/menus
  --force             Replace an existing menu file with the same id
  -h, --help          Show this help

AI import needs LLM_API_KEY, LLM_BASE_URL, and LLM_MODEL in the environment.
A Thela .json file is validated locally and needs no AI key.
`;

const VALUE_FLAGS = new Set(["file", "text", "id", "name", "currency", "outlet", "url", "notes", "out"]);
const BOOLEAN_FLAGS = new Set(["force", "help"]);

type ParsedArgs = {
  values: Record<string, string>;
  flags: Set<string>;
};

function parseArgs(argv: string[]): ParsedArgs {
  const values: Record<string, string> = {};
  const flags = new Set<string>();
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    if (raw === undefined) continue;
    if (!raw.startsWith("--")) throw new MenuValidationError(`Unexpected argument "${raw}".`);
    const body = raw.slice(2);
    const eq = body.indexOf("=");
    const key = eq === -1 ? body : body.slice(0, eq);
    if (BOOLEAN_FLAGS.has(key)) {
      flags.add(key);
      continue;
    }
    if (!VALUE_FLAGS.has(key)) throw new MenuValidationError(`Unknown option "--${key}".`);
    let value: string | undefined;
    if (eq !== -1) {
      value = body.slice(eq + 1);
    } else {
      value = argv[index + 1];
      if (value === undefined) throw new MenuValidationError(`Option "--${key}" needs a value.`);
      index += 1;
    }
    values[key] = value;
  }
  return { values, flags };
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

function summarize(menu: Menu): string {
  const options = menu.optionGroups.reduce((total, group) => total + group.options.length, 0);
  return `${plural(menu.items.length, "item", "items")}, ${plural(menu.optionGroups.length, "option group", "option groups")}, ${plural(options, "option", "options")}`;
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.flags.has("help") || (!args.values.file && !args.values.text)) {
    process.stdout.write(HELP);
    if (!args.flags.has("help")) process.exitCode = 1;
    return;
  }
  if (args.values.file && args.values.text) {
    throw new MenuValidationError("Use either --file or --text, not both.");
  }

  const outDir = path.resolve(args.values.out ?? path.join("examples", "menus"));
  let menu: Menu;
  let attempts = 0;
  let tokens = "0 input, 0 output";

  if (args.values.file) {
    const file = path.resolve(args.values.file);
    const bytes = new Uint8Array(await readFile(file));
    const parsed = await parseMenuUpload({ fileName: path.basename(file), bytes });
    if (parsed.kind === "json") {
      if (args.values.id || args.values.name || args.values.currency) {
        throw new MenuValidationError("A Thela JSON menu keeps its own id, name, and currency. Remove those options.");
      }
      menu = parseMenu(parsed.value);
    } else {
      menu = await importWithAi(
        parsed.kind === "text" ? { text: parsed.text } : { images: [parsed.image] },
        args.values,
      ).then((result) => {
        attempts = result.attempts;
        tokens = `${result.usage.inputTokens} input, ${result.usage.outputTokens} output`;
        return result.menu;
      });
    }
  } else {
    const result = await importWithAi({ text: args.values.text ?? "" }, args.values);
    menu = result.menu;
    attempts = result.attempts;
    tokens = `${result.usage.inputTokens} input, ${result.usage.outputTokens} output`;
  }

  await mkdir(outDir, { recursive: true });
  const target = path.join(outDir, `${menu.id}.json`);
  if ((await exists(target)) && !args.flags.has("force")) {
    throw new MenuValidationError(`Menu "${menu.id}" already exists at ${target}. Pass --force to replace it.`);
  }
  await writeFile(target, `${JSON.stringify(menu, null, 2)}\n`, "utf8");
  const shown = path.relative(process.cwd(), target) || target;
  process.stdout.write(`Imported ${menu.name} (${menu.id}): ${summarize(menu)}.\n`);
  if (attempts > 0) process.stdout.write(`AI attempts: ${attempts}. Tokens: ${tokens}.\n`);
  process.stdout.write(`Wrote ${shown}. Run with MENU_ID=${menu.id} npm run dev, or import another menu.\n`);
}

async function importWithAi(
  content: { text?: string; images?: { mediaType: string; base64: string }[] },
  values: Record<string, string>,
): Promise<Awaited<ReturnType<MenuImportService["importMenu"]>>> {
  const apiKey = process.env.LLM_API_KEY;
  const baseUrl = process.env.LLM_BASE_URL;
  const model = process.env.LLM_MODEL;
  if (!apiKey || !baseUrl || !model) {
    throw new MenuValidationError(
      "AI menu import needs LLM_API_KEY, LLM_BASE_URL, and LLM_MODEL in the environment. A Thela .json file works without them.",
    );
  }
  const importer = new MenuImportService(new LlmMenuDrafter({ apiKey, baseUrl, model }));
  return importer.importMenu({
    ...content,
    ...(values.id ? { id: values.id } : {}),
    ...(values.name ? { name: values.name } : {}),
    ...(values.currency ? { currency: values.currency } : {}),
    ...(values.outlet ? { outlet: values.outlet } : {}),
    ...(values.url ? { sourceUrl: values.url } : {}),
    ...(values.notes ? { notes: values.notes } : {}),
  });
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Error: ${message}\n`);
  process.exitCode = 1;
});
