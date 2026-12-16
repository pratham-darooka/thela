import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MenuValidationError, parseMenu } from "../src";

const samplePath = fileURLToPath(new URL("../../../examples/menus/mocha-house.json", import.meta.url));
const sample = JSON.parse(readFileSync(samplePath, "utf8")) as unknown;
const seedPath = fileURLToPath(new URL("../../../examples/menus/sadak-chaap.json", import.meta.url));
const seed = JSON.parse(readFileSync(seedPath, "utf8")) as unknown;

function cloneSample(): Record<string, unknown> {
  return structuredClone(sample) as Record<string, unknown>;
}

describe("parseMenu", () => {
  it("accepts the sample menu and normalizes defaults", () => {
    const menu = parseMenu(sample);
    expect(menu.id).toBe("mocha-house");
    expect(menu.currency).toBe("INR");
    expect(menu.items).toHaveLength(10);
    const latte = menu.items.find((item) => item.id === "hot-latte");
    expect(latte?.available).toBe(true);
    expect(latte?.aliases).toContain("latte");
    expect(menu.optionGroups[0]?.defaultOptionId).toBe("medium");
  });

  it("defaults missing available flags to true and lowercases aliases", () => {
    const menu = parseMenu({
      id: "tiny",
      name: "Tiny",
      currency: "usd",
      optionGroups: [],
      items: [{ id: "water", name: "Water", category: "Cold", priceMinor: 100, optionGroupIds: [], aliases: ["H2O"] }],
    });
    expect(menu.currency).toBe("USD");
    expect(menu.items[0]?.available).toBe(true);
    expect(menu.items[0]?.aliases).toEqual(["h2o"]);
  });

  it("rejects duplicate item ids", () => {
    const bad = cloneSample();
    const items = bad.items as Array<Record<string, unknown>>;
    items.push(structuredClone(items[0]!));
    expect(() => parseMenu(bad)).toThrowError(/duplicate item id/);
  });

  it("rejects a reference to an unknown option group", () => {
    const bad = cloneSample();
    (bad.items as Array<Record<string, unknown>>)[0]!.optionGroupIds = ["size", "missing"];
    expect(() => parseMenu(bad)).toThrowError(/unknown option group "missing"/);
  });

  it("rejects min greater than max", () => {
    const bad = cloneSample();
    (bad.optionGroups as Array<Record<string, unknown>>)[0]!.min = 2;
    expect(() => parseMenu(bad)).toThrowError(/must not exceed max/);
  });

  it("rejects a default option that is not in the group", () => {
    const bad = cloneSample();
    (bad.optionGroups as Array<Record<string, unknown>>)[0]!.defaultOptionId = "gigantic";
    expect(() => parseMenu(bad)).toThrowError(MenuValidationError);
    expect(() => parseMenu(bad)).toThrowError(/defaultOptionId/);
  });

  it("rejects a default option on a multi-select group", () => {
    const bad = cloneSample();
    (bad.optionGroups as Array<Record<string, unknown>>)[2]!.defaultOptionId = "vanilla";
    expect(() => parseMenu(bad)).toThrowError(/single-select/);
  });

  it("rejects duplicate option ids across groups", () => {
    const bad = cloneSample();
    const groups = bad.optionGroups as Array<Record<string, unknown>>;
    const milkOptions = groups[1]!.options as Array<Record<string, unknown>>;
    milkOptions[0]!.id = "medium";
    expect(() => parseMenu(bad)).toThrowError(/duplicate option id/);
  });

  it("rejects non-integer prices", () => {
    const bad = cloneSample();
    (bad.items as Array<Record<string, unknown>>)[0]!.priceMinor = 280.5;
    expect(() => parseMenu(bad)).toThrowError(/must be an integer/);
  });

  it("rejects an empty item list", () => {
    const bad = cloneSample();
    bad.items = [];
    expect(() => parseMenu(bad)).toThrowError(/non-empty array/);
  });

  it("rejects a bad currency code", () => {
    const bad = cloneSample();
    bad.currency = "rupees";
    expect(() => parseMenu(bad)).toThrowError(/three-letter code/);
  });

  it("rejects an empty option list", () => {
    const bad = cloneSample();
    (bad.optionGroups as Array<Record<string, unknown>>)[0]!.options = [];
    expect(() => parseMenu(bad)).toThrowError(/non-empty array/);
  });

  it("rejects a non-string alias", () => {
    const bad = cloneSample();
    (bad.items as Array<Record<string, unknown>>)[0]!.aliases = ["latte", 7];
    expect(() => parseMenu(bad)).toThrowError(/must be a non-empty string/);
  });

  it("keeps optional source metadata and omits it when absent", () => {
    expect(parseMenu(sample).source).toBeUndefined();
    const withSource = cloneSample();
    withSource.source = {
      provider: "Swiggy",
      url: "https://www.swiggy.com/example",
      outlet: "Powai, Mumbai",
      fetchedAt: "2026-12-15",
      note: "Seed data.",
      ignored: true,
    };
    expect(parseMenu(withSource).source).toEqual({
      provider: "Swiggy",
      url: "https://www.swiggy.com/example",
      outlet: "Powai, Mumbai",
      fetchedAt: "2026-12-15",
      note: "Seed data.",
    });
  });

  it("accepts source metadata without a URL", () => {
    const withSource = cloneSample();
    withSource.source = { provider: "AI menu import", fetchedAt: "2026-12-16" };
    expect(parseMenu(withSource).source).toEqual({ provider: "AI menu import", fetchedAt: "2026-12-16" });
  });

  it("rejects source metadata without a provider or fetch date", () => {
    const bad = cloneSample();
    bad.source = { provider: "Swiggy", url: "https://www.swiggy.com/example", fetchedAt: "  " };
    expect(() => parseMenu(bad)).toThrowError(/source\.fetchedAt/);
    const notObject = cloneSample();
    notObject.source = "Swiggy";
    expect(() => parseMenu(notObject)).toThrowError(/source: must be an object/);
  });
});

describe("Sadak Chaap seed menu", () => {
  it("parses with unique ids and the Swiggy source note", () => {
    const menu = parseMenu(seed);
    expect(menu.id).toBe("sadak-chaap");
    expect(menu.name).toBe("Sadak Chaap");
    expect(menu.currency).toBe("INR");
    expect(menu.source?.provider).toBe("Swiggy");
    expect(menu.source?.fetchedAt).toBe("2026-12-15");
    expect(menu.items.length).toBeGreaterThan(200);
    expect(new Set(menu.items.map((item) => item.id)).size).toBe(menu.items.length);
    expect(new Set(menu.optionGroups.map((group) => group.id)).size).toBe(menu.optionGroups.length);
    const optionIds = menu.optionGroups.flatMap((group) => group.options.map((option) => option.id));
    expect(new Set(optionIds).size).toBe(optionIds.length);
    const groupIds = new Set(menu.optionGroups.map((group) => group.id));
    for (const item of menu.items) {
      for (const groupId of item.optionGroupIds) expect(groupIds.has(groupId)).toBe(true);
      expect(item.priceMinor).toBeGreaterThan(0);
    }
    expect(menu.items.filter((item) => !item.available).length).toBe(5);
  });
});
