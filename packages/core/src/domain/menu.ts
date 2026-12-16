export type MenuOption = {
  id: string;
  name: string;
  aliases?: string[];
  priceDeltaMinor: number;
  available: boolean;
};

export type OptionGroup = {
  id: string;
  name: string;
  min: number;
  max: number;
  defaultOptionId?: string;
  options: MenuOption[];
};

export type MenuItem = {
  id: string;
  name: string;
  category: string;
  description?: string;
  aliases?: string[];
  priceMinor: number;
  available: boolean;
  optionGroupIds: string[];
};

export type MenuSource = {
  provider: string;
  url?: string;
  outlet?: string;
  fetchedAt: string;
  note?: string;
};

export type Menu = {
  id: string;
  name: string;
  currency: string;
  items: MenuItem[];
  optionGroups: OptionGroup[];
  source?: MenuSource;
};

export class MenuValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MenuValidationError";
  }
}

function fail(path: string, message: string): never {
  throw new MenuValidationError(`${path}: ${message}`);
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(path, "must be an object");
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    fail(path, "must be a non-empty string");
  }
  return value.trim();
}

function optionalString(value: unknown, path: string): string | undefined {
  if (value === undefined) return undefined;
  return asString(value, path);
}

function asInteger(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    fail(path, "must be an integer");
  }
  return value;
}

function optionalBoolean(value: unknown, path: string, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") {
    fail(path, "must be a boolean");
  }
  return value;
}

function asAliases(value: unknown, path: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    fail(path, "must be an array of strings");
  }
  const aliases = value.map((entry, index) => asString(entry, `${path}[${index}]`).toLowerCase());
  return aliases.length > 0 ? aliases : undefined;
}

function parseOptionGroups(input: unknown): OptionGroup[] {
  if (!Array.isArray(input)) fail("optionGroups", "must be an array");
  const seenGroupIds = new Set<string>();
  const seenOptionIds = new Set<string>();

  return input.map((rawGroup, groupIndex) => {
    const path = `optionGroups[${groupIndex}]`;
    const group = asRecord(rawGroup, path);
    const id = asString(group.id, `${path}.id`);
    const name = asString(group.name, `${path}.name`);
    if (seenGroupIds.has(id)) fail(`${path}.id`, `duplicate option group id "${id}"`);
    seenGroupIds.add(id);

    const min = asInteger(group.min, `${path}.min`);
    const max = asInteger(group.max, `${path}.max`);
    if (min < 0) fail(`${path}.min`, "must be zero or more");
    if (max < 1) fail(`${path}.max`, "must be one or more");
    if (min > max) fail(`${path}.min`, "must not exceed max");

    if (!Array.isArray(group.options) || group.options.length === 0) {
      fail(`${path}.options`, "must be a non-empty array");
    }
    const options: MenuOption[] = group.options.map((rawOption, optionIndex) => {
      const optionPath = `${path}.options[${optionIndex}]`;
      const option = asRecord(rawOption, optionPath);
      const optionId = asString(option.id, `${optionPath}.id`);
      if (seenOptionIds.has(optionId)) {
        fail(`${optionPath}.id`, `duplicate option id "${optionId}"`);
      }
      seenOptionIds.add(optionId);
      const parsed: MenuOption = {
        id: optionId,
        name: asString(option.name, `${optionPath}.name`),
        priceDeltaMinor: asInteger(option.priceDeltaMinor, `${optionPath}.priceDeltaMinor`),
        available: optionalBoolean(option.available, `${optionPath}.available`, true),
      };
      const aliases = asAliases(option.aliases, `${optionPath}.aliases`);
      if (aliases) parsed.aliases = aliases;
      return parsed;
    });

    let defaultOptionId: string | undefined;
    if (group.defaultOptionId !== undefined) {
      defaultOptionId = asString(group.defaultOptionId, `${path}.defaultOptionId`);
      if (max !== 1) fail(`${path}.defaultOptionId`, "is allowed only on single-select groups");
      if (!options.some((option) => option.id === defaultOptionId)) {
        fail(`${path}.defaultOptionId`, `"${defaultOptionId}" is not an option in this group`);
      }
    }

    const parsedGroup: OptionGroup = { id, name, min, max, options };
    if (defaultOptionId !== undefined) parsedGroup.defaultOptionId = defaultOptionId;
    return parsedGroup;
  });
}

function parseItems(input: unknown, groupIds: Set<string>): MenuItem[] {
  if (!Array.isArray(input) || input.length === 0) fail("items", "must be a non-empty array");
  const seenItemIds = new Set<string>();

  return input.map((rawItem, itemIndex) => {
    const path = `items[${itemIndex}]`;
    const item = asRecord(rawItem, path);
    const id = asString(item.id, `${path}.id`);
    if (seenItemIds.has(id)) fail(`${path}.id`, `duplicate item id "${id}"`);
    seenItemIds.add(id);

    const priceMinor = asInteger(item.priceMinor, `${path}.priceMinor`);
    if (priceMinor < 0) fail(`${path}.priceMinor`, "must be zero or more");

    if (!Array.isArray(item.optionGroupIds)) fail(`${path}.optionGroupIds`, "must be an array");
    const optionGroupIds = item.optionGroupIds.map((entry, index) => asString(entry, `${path}.optionGroupIds[${index}]`));
    if (new Set(optionGroupIds).size !== optionGroupIds.length) {
      fail(`${path}.optionGroupIds`, "must not contain duplicates");
    }
    for (const groupId of optionGroupIds) {
      if (!groupIds.has(groupId)) fail(`${path}.optionGroupIds`, `unknown option group "${groupId}"`);
    }

    const parsed: MenuItem = {
      id,
      name: asString(item.name, `${path}.name`),
      category: asString(item.category, `${path}.category`),
      priceMinor,
      available: optionalBoolean(item.available, `${path}.available`, true),
      optionGroupIds,
    };
    const description = optionalString(item.description, `${path}.description`);
    if (description !== undefined) parsed.description = description;
    const aliases = asAliases(item.aliases, `${path}.aliases`);
    if (aliases) parsed.aliases = aliases;
    return parsed;
  });
}

function parseSource(input: unknown): MenuSource | undefined {
  if (input === undefined) return undefined;
  const source = asRecord(input, "source");
  const parsed: MenuSource = {
    provider: asString(source.provider, "source.provider"),
    fetchedAt: asString(source.fetchedAt, "source.fetchedAt"),
  };
  const url = optionalString(source.url, "source.url");
  if (url !== undefined) parsed.url = url;
  const outlet = optionalString(source.outlet, "source.outlet");
  if (outlet !== undefined) parsed.outlet = outlet;
  const note = optionalString(source.note, "source.note");
  if (note !== undefined) parsed.note = note;
  return parsed;
}

/** Validate raw menu data and return a normalized Menu. */
export function parseMenu(input: unknown): Menu {
  const menu = asRecord(input, "menu");
  const id = asString(menu.id, "id");
  const name = asString(menu.name, "name");
  const currency = asString(menu.currency, "currency").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) fail("currency", "must be a three-letter code");

  const optionGroups = parseOptionGroups(menu.optionGroups);
  const groupIds = new Set(optionGroups.map((group) => group.id));
  const items = parseItems(menu.items, groupIds);

  const parsed: Menu = { id, name, currency, items, optionGroups };
  const source = parseSource(menu.source);
  if (source) parsed.source = source;
  return parsed;
}
