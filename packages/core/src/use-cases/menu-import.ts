import {
  MAX_IMPORTED_IMAGES,
  MENU_IMAGE_TYPES,
  buildMenuFromDraft,
  type MenuImportImage,
} from "../domain/menu-import";
import { MenuValidationError, type Menu, type MenuSource } from "../domain/menu";
import { ModelOutputError } from "../ports/errors";
import type { TokenUsage } from "../ports/inbound";
import type { MenuDrafter } from "../ports/outbound";

export const MAX_MENU_TEXT_LENGTH = 80_000;
export const MAX_MENU_IMPORT_ATTEMPTS = 2;

export type ImportMenuInput = {
  text?: string;
  images?: MenuImportImage[];
  name?: string;
  currency?: string;
  notes?: string;
  id?: string;
  outlet?: string;
  sourceUrl?: string;
  provider?: string;
  fetchedAt?: string;
};

export type ImportedMenu = {
  menu: Menu;
  attempts: number;
  usage: TokenUsage;
};

function addUsage(left: TokenUsage, right: TokenUsage): TokenUsage {
  return {
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
  };
}

function validateImages(images: MenuImportImage[]): void {
  if (images.length > MAX_IMPORTED_IMAGES) {
    throw new MenuValidationError(`menu import accepts at most ${MAX_IMPORTED_IMAGES} images at a time`);
  }
  for (const [index, image] of images.entries()) {
    const supported = (MENU_IMAGE_TYPES as readonly string[]).includes(image.mediaType);
    if (!supported) {
      throw new MenuValidationError(`menu import image ${index + 1} must be PNG, JPEG, or WebP`);
    }
    if (image.base64.trim() === "") {
      throw new MenuValidationError(`menu import image ${index + 1} is empty`);
    }
  }
}

/**
 * Turn raw menu content into a validated Thela menu.
 * The drafter reads the menu with AI. Core builds ids, price deltas, and aliases.
 * A draft that fails validation goes back to the drafter once with the reason.
 */
export class MenuImportService {
  constructor(
    private readonly drafter: MenuDrafter,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async importMenu(input: ImportMenuInput): Promise<ImportedMenu> {
    const text = input.text?.trim() ?? "";
    const images = input.images ?? [];
    if (text === "" && images.length === 0) {
      throw new MenuValidationError("menu import needs menu text or at least one image");
    }
    if (text.length > MAX_MENU_TEXT_LENGTH) {
      throw new MenuValidationError(`menu text is too long. Keep it under ${MAX_MENU_TEXT_LENGTH} characters.`);
    }
    validateImages(images);

    const name = input.name?.trim() || undefined;
    if (name !== undefined && name.length > 120) {
      throw new MenuValidationError("menu name must be 120 characters or fewer");
    }
    const currency = input.currency?.trim().toUpperCase() || undefined;
    if (currency !== undefined && !/^[A-Z]{3}$/.test(currency)) {
      throw new MenuValidationError("currency must be a three-letter code");
    }
    const notes = input.notes?.trim() || undefined;

    const source: MenuSource = {
      provider: input.provider?.trim() || "AI menu import",
      fetchedAt: input.fetchedAt?.trim() || this.now().toISOString().slice(0, 10),
    };
    const sourceUrl = input.sourceUrl?.trim();
    if (sourceUrl) source.url = sourceUrl;
    const outlet = input.outlet?.trim();
    if (outlet) source.outlet = outlet;

    let feedback: string | undefined;
    let lastProblem = "unknown error";
    let usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };

    for (let attempt = 1; attempt <= MAX_MENU_IMPORT_ATTEMPTS; attempt += 1) {
      const hint = {
        ...(name ? { name } : {}),
        ...(currency ? { currency } : {}),
        ...(notes ? { notes } : {}),
      };
      let proposal;
      try {
        proposal = await this.drafter.draftMenu({
          ...(text ? { text } : {}),
          ...(images.length > 0 ? { images } : {}),
          ...(Object.keys(hint).length > 0 ? { hint } : {}),
          ...(feedback ? { feedback } : {}),
        });
      } catch (error) {
        if (error instanceof ModelOutputError && attempt < MAX_MENU_IMPORT_ATTEMPTS) {
          lastProblem = error.message;
          feedback = "The previous reply could not be read as JSON. Return one complete JSON object and nothing else.";
          continue;
        }
        throw error;
      }
      usage = addUsage(usage, proposal.usage);
      try {
        const menu = buildMenuFromDraft(proposal.draft, {
          ...(input.id ? { id: input.id } : {}),
          ...(name ? { name } : {}),
          ...(currency ? { currency } : {}),
          source,
        });
        return { menu, attempts: attempt, usage };
      } catch (error) {
        if (!(error instanceof MenuValidationError)) throw error;
        lastProblem = error.message;
        feedback = `The previous draft failed validation: ${error.message}. Fix this and return the complete menu JSON again.`;
      }
    }

    throw new ModelOutputError("menu-import", `menu draft failed validation: ${lastProblem}`);
  }
}
