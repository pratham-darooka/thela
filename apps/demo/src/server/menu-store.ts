import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { MenuNotFoundError, parseMenu, type Menu, type MenuCatalog } from "@thela/core";
import type { MenuSummary } from "@/lib/types";

const MENU_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export type SaveMenuResult = {
  persisted: boolean;
  file?: string;
};

function resolveBuiltInDir(): string | undefined {
  const configured = process.env.MENU_DIR;
  const candidates = configured
    ? [path.resolve(configured)]
    : [
        path.join(process.cwd(), "examples", "menus"),
        path.resolve(process.cwd(), "..", "..", "examples", "menus"),
        path.resolve(process.cwd(), "..", "examples", "menus"),
      ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function resolveImportDir(builtInDir: string | undefined): string {
  if (process.env.MENU_DIR) return path.resolve(process.env.MENU_DIR);
  if (process.env.VERCEL) return path.join("/tmp", "thela-menus");
  const repoRoot = builtInDir ? path.resolve(builtInDir, "..", "..") : process.cwd();
  return path.join(repoRoot, "data", "menus");
}

function summarize(menu: Menu, builtIn: boolean): MenuSummary {
  const categories = new Set(menu.items.map((item) => item.category));
  return {
    id: menu.id,
    name: menu.name,
    currency: menu.currency,
    itemCount: menu.items.length,
    categoryCount: categories.size,
    optionGroupCount: menu.optionGroups.length,
    ...(menu.source ? { source: menu.source } : {}),
    builtIn,
  };
}

async function readMenuFile(file: string): Promise<Menu> {
  return parseMenu(JSON.parse(await readFile(file, "utf8")) as unknown);
}

/**
 * Demo menu catalog. It reads the seed menus from examples/menus and imported
 * menus from a writable data directory. Imported menus also stay in memory, so
 * an import works on read-only hosts during the life of the server process.
 */
export class ThelaMenuCatalog implements MenuCatalog {
  private readonly builtInDir: string | undefined;
  private readonly importDir: string;
  private readonly imported = new Map<string, Menu>();

  constructor(options: { builtInDir: string | undefined; importDir: string }) {
    this.builtInDir = options.builtInDir;
    this.importDir = options.importDir;
  }

  private fileIn(directory: string | undefined, menuId: string): string | undefined {
    if (!directory) return undefined;
    const file = path.join(directory, `${menuId}.json`);
    return existsSync(file) ? file : undefined;
  }

  /** True when the id exists in a built-in menu, an imported file, or memory. */
  async exists(menuId: string): Promise<boolean> {
    if (!MENU_ID_PATTERN.test(menuId)) return false;
    if (this.imported.has(menuId)) return true;
    if (this.fileIn(this.importDir, menuId)) return true;
    return this.fileIn(this.builtInDir, menuId) !== undefined;
  }

  /** Return the id, or the first free suffix (-2, -3, ...). */
  async uniqueId(base: string): Promise<string> {
    const stem = MENU_ID_PATTERN.test(base) ? base : "imported-menu";
    if (!(await this.exists(stem))) return stem;
    let counter = 2;
    while (await this.exists(`${stem}-${counter}`)) counter += 1;
    return `${stem}-${counter}`;
  }

  async get(menuId: string): Promise<Menu> {
    if (!MENU_ID_PATTERN.test(menuId)) throw new MenuNotFoundError(menuId);
    const cached = this.imported.get(menuId);
    if (cached) return cached;
    const importFile = this.fileIn(this.importDir, menuId);
    if (importFile) return readMenuFile(importFile);
    const builtInFile = this.fileIn(this.builtInDir, menuId);
    if (builtInFile) return readMenuFile(builtInFile);
    throw new MenuNotFoundError(menuId);
  }

  async list(): Promise<MenuSummary[]> {
    const summaries = new Map<string, MenuSummary>();
    const readDirectory = async (directory: string | undefined, builtIn: boolean): Promise<void> => {
      if (!directory || !existsSync(directory)) return;
      let names: string[];
      try {
        names = await readdir(directory);
      } catch {
        return;
      }
      for (const name of names.sort()) {
        if (!name.endsWith(".json")) continue;
        const menuId = name.slice(0, -".json".length);
        if (!MENU_ID_PATTERN.test(menuId) || summaries.has(menuId)) continue;
        try {
          const menu = await readMenuFile(path.join(directory, name));
          summaries.set(menuId, summarize(menu, builtIn));
        } catch (error) {
          console.warn(`[thela] skipping menu file ${name}: ${error instanceof Error ? error.message : "invalid menu"}`);
        }
      }
    };
    await readDirectory(this.builtInDir, true);
    for (const [menuId, menu] of this.imported) summaries.set(menuId, summarize(menu, false));
    await readDirectory(this.importDir, false);
    return [...summaries.values()].sort((left, right) => {
      if (left.builtIn !== right.builtIn) return left.builtIn ? -1 : 1;
      return left.name.localeCompare(right.name);
    });
  }

  /** Validate and save an imported menu. Disk write failure keeps the menu in memory. */
  async save(menu: Menu): Promise<SaveMenuResult> {
    const validated = parseMenu(menu);
    if (!MENU_ID_PATTERN.test(validated.id)) {
      throw new Error(`Invalid menu id "${validated.id}"`);
    }
    this.imported.set(validated.id, validated);
    try {
      await mkdir(this.importDir, { recursive: true });
      const file = path.join(this.importDir, `${validated.id}.json`);
      await writeFile(file, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
      return { persisted: true, file };
    } catch (error) {
      console.warn(
        `[thela] imported menu ${validated.id} is in memory only: ${error instanceof Error ? error.message : "write failed"}`,
      );
      return { persisted: false };
    }
  }
}

export function createMenuCatalog(): ThelaMenuCatalog {
  const builtInDir = resolveBuiltInDir();
  return new ThelaMenuCatalog({ builtInDir, importDir: resolveImportDir(builtInDir) });
}
