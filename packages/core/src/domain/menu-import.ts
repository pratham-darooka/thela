import {
  MenuValidationError,
  parseMenu,
  type Menu,
  type MenuItem,
  type MenuOption,
  type MenuSource,
  type OptionGroup,
} from "./menu";

export const MAX_IMPORTED_ITEMS = 1000;
export const MAX_IMPORTED_IMAGES = 6;
export const MENU_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export type MenuImportImage = {
  mediaType: (typeof MENU_IMAGE_TYPES)[number] | string;
  base64: string;
};

/** What the AI (or any drafter) returns: raw menu data without ids, aliases, or price deltas. */
export type MenuDraft = {
  name?: string;
  currency?: string;
  items: MenuDraftItem[];
};

export type MenuDraftItem = {
  name: string;
  category?: string;
  description?: string;
  /** Base price in minor units. Required when there are no variants. */
  priceMinor?: number;
  available?: boolean;
  variantGroupName?: string;
  variants?: MenuDraftVariant[];
  addons?: MenuDraftAddonGroup[];
};

export type MenuDraftVariant = {
  name: string;
  priceMinor: number;
  isDefault?: boolean;
  available?: boolean;
};

export type MenuDraftAddonGroup = {
  name: string;
  max?: number;
  options: MenuDraftAddonOption[];
};

export type MenuDraftAddonOption = {
  name: string;
  priceMinor: number;
  available?: boolean;
};

export type BuildMenuOptions = {
  id?: string;
  name?: string;
  currency?: string;
  source?: MenuSource;
};

function fail(path: string, message: string): never {
  throw new MenuValidationError(`${path}: ${message}`);
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path, "must be an object");
  return value as Record<string, unknown>;
}

function optionalString(value: unknown, path: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") fail(path, "must be a string");
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function requiredString(value: unknown, path: string): string {
  const text = optionalString(value, path);
  if (text === undefined) fail(path, "must be a non-empty string");
  return text;
}

function optionalBoolean(value: unknown, path: string, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "boolean") fail(path, "must be a boolean");
  return value;
}

function nonNegativeMinor(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    fail(path, "must be a non-negative integer in minor units");
  }
  return value;
}

/** Lowercase ASCII slug for ids. Non-Latin names fall back to a caller supplied stem. */
export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 64)
    .replace(/-+$/, "");
}

function normalizeAlias(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Build speech aliases from a menu name. "Full (12pcs)" gets "full" and
 * "Sweet Lassi [300 Ml]" gets "sweet lassi", so spoken sizes and add-ons match.
 */
export function deriveAliases(name: string): string[] | undefined {
  const full = normalizeAlias(name);
  const aliases = new Set<string>();
  const add = (candidate: string): void => {
    const value = normalizeAlias(candidate);
    if (value !== "" && value !== full) aliases.add(value);
  };
  const withoutBrackets = name.replace(/\([^)]*\)|\[[^\]]*\]/g, " ");
  const shrinkPack = (text: string): string =>
    text.replace(/\b\d+(?:\.\d+)?\s*(?:ml|g|gm|kg|pcs?|pieces?|ltr|litres?|liters?|l)\b\.?/gi, " ");
  const base = withoutBrackets === name ? name : withoutBrackets;
  add(base);
  add(shrinkPack(base));
  for (const text of [name, base, shrinkPack(base)]) {
    if (/\bspl\b/i.test(text)) add(text.replace(/\bspl\b\.?/gi, "special"));
  }
  return aliases.size > 0 ? [...aliases] : undefined;
}

function claimId(stem: string, fallback: string, used: Set<string>): string {
  const root = stem === "" ? fallback : stem;
  let candidate = root;
  let counter = 2;
  while (used.has(candidate)) {
    candidate = `${root}-${counter}`;
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

type ParsedVariant = {
  name: string;
  priceMinor: number;
  isDefault: boolean;
  available: boolean;
};

function readVariant(raw: unknown, path: string): ParsedVariant {
  const record = asRecord(raw, path);
  return {
    name: requiredString(record.name, `${path}.name`),
    priceMinor: nonNegativeMinor(record.priceMinor, `${path}.priceMinor`),
    isDefault: optionalBoolean(record.isDefault, `${path}.isDefault`, false),
    available: optionalBoolean(record.available, `${path}.available`, true),
  };
}

/**
 * Turn a validated menu draft into the Thela menu format.
 * The builder assigns stable ids, generates aliases, converts variant prices to
 * deltas from the default variant, and validates the final menu with parseMenu.
 */
export function buildMenuFromDraft(input: unknown, options: BuildMenuOptions = {}): Menu {
  const draft = asRecord(input, "menuDraft");
  const draftName = optionalString(draft.name, "menuDraft.name");
  const name = options.name?.trim() || draftName;
  if (name === undefined || name === "") fail("menuDraft.name", "must be a non-empty string");

  const currency = (options.currency?.trim() || optionalString(draft.currency, "menuDraft.currency") || "INR").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) fail("menuDraft.currency", "must be a three-letter currency code");

  const id = options.id?.trim() || slugify(name) || "imported-menu";
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) fail("menuDraft.id", "must use lowercase letters, digits, and hyphens");

  if (!Array.isArray(draft.items)) fail("menuDraft.items", "must be an array");
  if (draft.items.length === 0) fail("menuDraft.items", "must contain at least one item");
  if (draft.items.length > MAX_IMPORTED_ITEMS) {
    fail("menuDraft.items", `must contain at most ${MAX_IMPORTED_ITEMS} items`);
  }

  const usedItemIds = new Set<string>();
  const usedGroupIds = new Set<string>();
  const usedOptionIds = new Set<string>();
  const items: MenuItem[] = [];
  const optionGroups: OptionGroup[] = [];

  for (const [itemIndex, rawItem] of draft.items.entries()) {
    const path = `menuDraft.items[${itemIndex}]`;
    const raw = asRecord(rawItem, path);
    const itemName = requiredString(raw.name, `${path}.name`);
    const category = (optionalString(raw.category, `${path}.category`) ?? "Menu").slice(0, 80);
    const description = optionalString(raw.description, `${path}.description`);
    const available = optionalBoolean(raw.available, `${path}.available`, true);
    const itemId = claimId(slugify(itemName), `item-${itemIndex + 1}`, usedItemIds);
    const optionGroupIds: string[] = [];

    const variantsInput = raw.variants;
    if (variantsInput !== undefined && variantsInput !== null && !Array.isArray(variantsInput)) {
      fail(`${path}.variants`, "must be an array");
    }
    const variants = Array.isArray(variantsInput)
      ? variantsInput.map((entry, index) => readVariant(entry, `${path}.variants[${index}]`))
      : [];

    let itemPriceMinor: number;
    if (variants.length > 0) {
      const seenNames = new Set<string>();
      for (const [index, variant] of variants.entries()) {
        const key = variant.name.toLowerCase();
        if (seenNames.has(key)) fail(`${path}.variants[${index}].name`, `duplicate variant name "${variant.name}"`);
        seenNames.add(key);
      }
      const defaultIndex = Math.max(
        0,
        variants.findIndex((variant) => variant.isDefault),
      );
      const defaultVariant = variants[defaultIndex];
      if (defaultVariant === undefined) fail(`${path}.variants`, "must contain at least one variant");
      itemPriceMinor = defaultVariant.priceMinor;

      const groupName = optionalString(raw.variantGroupName, `${path}.variantGroupName`) ?? "Size";
      const groupId = claimId(`${itemId}--${slugify(groupName) || "size"}`, `${itemId}--size`, usedGroupIds);
      const groupOptions: MenuOption[] = [];
      let defaultOptionId = "";
      for (const [index, variant] of variants.entries()) {
        const optionId = claimId(
          `${groupId}--${slugify(variant.name) || `option-${index + 1}`}`,
          `${groupId}--option-${index + 1}`,
          usedOptionIds,
        );
        if (index === defaultIndex) defaultOptionId = optionId;
        const option: MenuOption = {
          id: optionId,
          name: variant.name,
          priceDeltaMinor: variant.priceMinor - itemPriceMinor,
          available: variant.available,
        };
        const aliases = deriveAliases(variant.name);
        if (aliases) option.aliases = aliases;
        groupOptions.push(option);
      }
      optionGroups.push({
        id: groupId,
        name: groupName,
        min: 1,
        max: 1,
        defaultOptionId,
        options: groupOptions,
      });
      optionGroupIds.push(groupId);
    } else {
      if (raw.priceMinor === undefined || raw.priceMinor === null) {
        fail(`${path}.priceMinor`, "is required when there are no variants");
      }
      itemPriceMinor = nonNegativeMinor(raw.priceMinor, `${path}.priceMinor`);
    }

    const addonsInput = raw.addons;
    if (addonsInput !== undefined && addonsInput !== null) {
      if (!Array.isArray(addonsInput)) fail(`${path}.addons`, "must be an array");
      for (const [groupIndex, rawGroup] of addonsInput.entries()) {
        const groupPath = `${path}.addons[${groupIndex}]`;
        const group = asRecord(rawGroup, groupPath);
        const groupName = requiredString(group.name, `${groupPath}.name`);
        if (!Array.isArray(group.options) || group.options.length === 0) {
          fail(`${groupPath}.options`, "must be a non-empty array");
        }
        let groupMax = 1;
        if (group.max !== undefined && group.max !== null) {
          if (typeof group.max !== "number" || !Number.isInteger(group.max) || group.max < 1) {
            fail(`${groupPath}.max`, "must be an integer of one or more");
          }
          groupMax = Math.min(group.max, group.options.length);
        }
        const groupId = claimId(
          `${itemId}--${slugify(groupName) || `addon-${groupIndex + 1}`}`,
          `${itemId}--addon-${groupIndex + 1}`,
          usedGroupIds,
        );
        const seenNames = new Set<string>();
        const groupOptions: MenuOption[] = [];
        for (const [optionIndex, rawOption] of group.options.entries()) {
          const optionPath = `${groupPath}.options[${optionIndex}]`;
          const option = asRecord(rawOption, optionPath);
          const optionName = requiredString(option.name, `${optionPath}.name`);
          const key = optionName.toLowerCase();
          if (seenNames.has(key)) fail(`${optionPath}.name`, `duplicate option name "${optionName}"`);
          seenNames.add(key);
          const optionId = claimId(
            `${groupId}--${slugify(optionName) || `option-${optionIndex + 1}`}`,
            `${groupId}--option-${optionIndex + 1}`,
            usedOptionIds,
          );
          const parsedOption: MenuOption = {
            id: optionId,
            name: optionName,
            priceDeltaMinor: nonNegativeMinor(option.priceMinor, `${optionPath}.priceMinor`),
            available: optionalBoolean(option.available, `${optionPath}.available`, true),
          };
          const aliases = deriveAliases(optionName);
          if (aliases) parsedOption.aliases = aliases;
          groupOptions.push(parsedOption);
        }
        optionGroups.push({ id: groupId, name: groupName, min: 0, max: groupMax, options: groupOptions });
        optionGroupIds.push(groupId);
      }
    }

    const parsedItem: MenuItem = {
      id: itemId,
      name: itemName,
      category,
      priceMinor: itemPriceMinor,
      available,
      optionGroupIds,
    };
    if (description !== undefined) parsedItem.description = description.slice(0, 400);
    const aliases = deriveAliases(itemName);
    if (aliases) parsedItem.aliases = aliases;
    items.push(parsedItem);
  }

  const rawMenu: Record<string, unknown> = { id, name, currency, items, optionGroups };
  if (options.source) rawMenu.source = options.source;
  return parseMenu(rawMenu);
}
