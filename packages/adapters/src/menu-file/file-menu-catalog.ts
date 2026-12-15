import { readFile } from "node:fs/promises";
import path from "node:path";
import { MenuNotFoundError, parseMenu, type Menu, type MenuCatalog } from "@voice-kiosk/core";

const MENU_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/** Loads menu JSON files from a directory. The file name is `<menuId>.json`. */
export class FileMenuCatalog implements MenuCatalog {
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = directory;
  }

  async get(menuId: string): Promise<Menu> {
    if (!MENU_ID_PATTERN.test(menuId)) throw new MenuNotFoundError(menuId);
    const file = path.join(this.directory, `${menuId}.json`);
    let raw: string;
    try {
      raw = await readFile(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new MenuNotFoundError(menuId);
      throw error;
    }
    return parseMenu(JSON.parse(raw) as unknown);
  }
}
