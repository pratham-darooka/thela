import { describe, expect, it } from "vitest";
import {
  MAX_IMPORTED_IMAGES,
  MAX_MENU_TEXT_LENGTH,
  MenuImportService,
  MenuValidationError,
  ModelOutputError,
  buildMenuFromDraft,
  deriveAliases,
  slugify,
  type MenuDrafter,
  type MenuDrafterInput,
} from "../src";

const draft = {
  name: "Café Blue",
  currency: "inr",
  items: [
    {
      name: "Masala Chai",
      category: "Drinks",
      description: "Slow brewed with whole spices.",
      priceMinor: 12000,
      addons: [
        {
          name: "Extras",
          max: 5,
          options: [
            { name: "Extra Ginger", priceMinor: 2000 },
            { name: "Cardamom", priceMinor: 0 },
          ],
        },
      ],
    },
    {
      name: "Paneer Tikka",
      category: "Starters",
      variants: [
        { name: "Half (6pcs)", priceMinor: 25000, isDefault: true },
        { name: "Full (12pcs)", priceMinor: 45000 },
      ],
      variantGroupName: "Portion",
      addons: [
        {
          name: "Choice Of Dip",
          max: 1,
          options: [
            { name: "Mint Chutney", priceMinor: 0 },
            { name: "Tandoori Mayo", priceMinor: 3000 },
          ],
        },
      ],
    },
  ],
};

function cloneDraft(): Record<string, unknown> {
  return structuredClone(draft) as unknown as Record<string, unknown>;
}

describe("slugify and aliases", () => {
  it("makes lowercase ASCII slugs", () => {
    expect(slugify("Café & Co.")).toBe("cafe-and-co");
    expect(slugify("  Paneer Tikka (8pcs) ")).toBe("paneer-tikka-8pcs");
    expect(slugify("पनीर")).toBe("");
  });

  it("derives speech aliases from bracketed text, pack sizes, and Spl", () => {
    expect(deriveAliases("Afghani Chaap (bestseller)")).toEqual(["afghani chaap"]);
    expect(deriveAliases("Full (12pcs)")).toEqual(["full"]);
    expect(deriveAliases("Sweet Lassi [300 Ml]")).toEqual(["sweet lassi"]);
    expect(deriveAliases("Paneer Spl")).toEqual(["paneer special"]);
    expect(deriveAliases("Masala Chai")).toBeUndefined();
  });
});

describe("buildMenuFromDraft", () => {
  it("builds items, variant deltas, add-on groups, aliases, and source metadata", () => {
    const menu = buildMenuFromDraft(draft, {
      source: { provider: "AI menu import", fetchedAt: "2026-12-16" },
    });
    expect(menu.id).toBe("cafe-blue");
    expect(menu.name).toBe("Café Blue");
    expect(menu.currency).toBe("INR");
    expect(menu.source).toEqual({ provider: "AI menu import", fetchedAt: "2026-12-16" });
    expect(menu.items.map((item) => item.id)).toEqual(["masala-chai", "paneer-tikka"]);

    const chai = menu.items[0]!;
    expect(chai.priceMinor).toBe(12000);
    expect(chai.available).toBe(true);
    expect(chai.description).toBe("Slow brewed with whole spices.");
    expect(chai.optionGroupIds).toEqual(["masala-chai--extras"]);

    const extras = menu.optionGroups.find((group) => group.id === "masala-chai--extras")!;
    expect(extras.min).toBe(0);
    expect(extras.max).toBe(2);
    expect(extras.defaultOptionId).toBeUndefined();
    expect(extras.options.map((option) => [option.id, option.name, option.priceDeltaMinor])).toEqual([
      ["masala-chai--extras--extra-ginger", "Extra Ginger", 2000],
      ["masala-chai--extras--cardamom", "Cardamom", 0],
    ]);

    const paneer = menu.items[1]!;
    expect(paneer.priceMinor).toBe(25000);
    expect(paneer.optionGroupIds).toEqual(["paneer-tikka--portion", "paneer-tikka--choice-of-dip"]);

    const portion = menu.optionGroups.find((group) => group.id === "paneer-tikka--portion")!;
    expect(portion.name).toBe("Portion");
    expect(portion.min).toBe(1);
    expect(portion.max).toBe(1);
    expect(portion.defaultOptionId).toBe("paneer-tikka--portion--half-6pcs");
    expect(portion.options.map((option) => [option.name, option.priceDeltaMinor])).toEqual([
      ["Half (6pcs)", 0],
      ["Full (12pcs)", 20000],
    ]);
    expect(portion.options[1]?.aliases).toContain("full");

    const dip = menu.optionGroups.find((group) => group.id === "paneer-tikka--choice-of-dip")!;
    expect(dip.options.map((option) => [option.name, option.priceDeltaMinor])).toEqual([
      ["Mint Chutney", 0],
      ["Tandoori Mayo", 3000],
    ]);
  });

  it("uses the first variant as default when none is marked and dedupes duplicate names", () => {
    const menu = buildMenuFromDraft({
      name: "Tiny",
      items: [
        {
          name: "Roll",
          priceMinor: 999,
          variants: [
            { name: "Single", priceMinor: 10000 },
            { name: "Double", priceMinor: 18000 },
          ],
        },
        { name: "Roll", category: "Specials", priceMinor: 12000 },
      ],
    });
    expect(menu.id).toBe("tiny");
    expect(menu.currency).toBe("INR");
    expect(menu.items.map((item) => item.id)).toEqual(["roll", "roll-2"]);
    expect(menu.items[1]?.category).toBe("Specials");
    const roll = menu.items[0]!;
    expect(roll.priceMinor).toBe(10000);
    expect(roll.optionGroupIds).toEqual(["roll--size"]);
    const size = menu.optionGroups[0]!;
    expect(size.defaultOptionId).toBe("roll--size--single");
    expect(size.options[1]?.priceDeltaMinor).toBe(8000);
  });

  it("keeps explicit name, currency, and id overrides", () => {
    const menu = buildMenuFromDraft(draft, { id: "cafe-blue-powai", name: "Cafe Blue Powai", currency: "USD" });
    expect(menu.id).toBe("cafe-blue-powai");
    expect(menu.name).toBe("Cafe Blue Powai");
    expect(menu.currency).toBe("USD");
  });

  it("reports clear validation errors for the drafter", () => {
    const missingPrice = cloneDraft();
    delete (missingPrice.items as Array<Record<string, unknown>>)[0]!.priceMinor;
    expect(() => buildMenuFromDraft(missingPrice)).toThrowError(/items\[0\]\.priceMinor: is required/);

    const negative = cloneDraft();
    (negative.items as Array<Record<string, unknown>>)[0]!.priceMinor = -100;
    expect(() => buildMenuFromDraft(negative)).toThrowError(/non-negative integer in minor units/);

    const duplicateVariant = cloneDraft();
    (duplicateVariant.items as Array<Record<string, unknown>>)[1]!.variants = [
      { name: "Half", priceMinor: 25000 },
      { name: "Half", priceMinor: 45000 },
    ];
    expect(() => buildMenuFromDraft(duplicateVariant)).toThrowError(/duplicate variant name "Half"/);

    const emptyAddon = cloneDraft();
    (emptyAddon.items as Array<Record<string, unknown>>)[0]!.addons = [{ name: "Extras", options: [] }];
    expect(() => buildMenuFromDraft(emptyAddon)).toThrowError(/addons\[0\]\.options: must be a non-empty array/);

    expect(() => buildMenuFromDraft({ name: "Bad", items: [] })).toThrowError(/at least one item/);
    expect(() => buildMenuFromDraft({ name: "Bad", items: [{ name: "Tea", priceMinor: 100 }] }, { id: "Bad ID" }))
      .toThrowError(/menuDraft\.id/);
    expect(() => buildMenuFromDraft({ name: "Bad", currency: "rupees", items: [{ name: "Tea", priceMinor: 100 }] }))
      .toThrowError(/three-letter currency code/);
  });
});

class ScriptedDrafter implements MenuDrafter {
  readonly calls: MenuDrafterInput[] = [];
  private readonly replies: Array<{ draft?: unknown; usage?: { inputTokens: number; outputTokens: number }; error?: Error }>;

  constructor(replies: Array<{ draft?: unknown; usage?: { inputTokens: number; outputTokens: number }; error?: Error }>) {
    this.replies = replies;
  }

  async draftMenu(input: MenuDrafterInput) {
    this.calls.push(input);
    const reply = this.replies[Math.min(this.calls.length - 1, this.replies.length - 1)];
    if (!reply) throw new Error("no reply");
    if (reply.error) throw reply.error;
    return { draft: reply.draft, usage: reply.usage ?? { inputTokens: 0, outputTokens: 0 } };
  }
}

describe("MenuImportService", () => {
  const fixedNow = () => new Date("2026-12-16T10:00:00Z");

  it("retries once with validation feedback and returns a validated menu", async () => {
    const invalid = cloneDraft();
    delete (invalid.items as Array<Record<string, unknown>>)[0]!.priceMinor;
    const drafter = new ScriptedDrafter([
      { draft: invalid, usage: { inputTokens: 120, outputTokens: 40 } },
      { draft, usage: { inputTokens: 140, outputTokens: 60 } },
    ]);
    const importer = new MenuImportService(drafter, fixedNow);
    const result = await importer.importMenu({
      text: "Masala Chai 120, Paneer Tikka Half 250 Full 450",
      outlet: "Indiranagar",
      sourceUrl: "https://example.com/menu",
      provider: "AI menu import",
    });
    expect(result.attempts).toBe(2);
    expect(result.menu.id).toBe("cafe-blue");
    expect(result.usage).toEqual({ inputTokens: 260, outputTokens: 100 });
    expect(result.menu.source).toEqual({
      provider: "AI menu import",
      url: "https://example.com/menu",
      outlet: "Indiranagar",
      fetchedAt: "2026-12-16",
    });
    expect(drafter.calls).toHaveLength(2);
    expect(drafter.calls[0]?.feedback).toBeUndefined();
    expect(drafter.calls[0]?.hint).toBeUndefined();
    expect(drafter.calls[1]?.feedback).toMatch(/priceMinor: is required/);
  });

  it("applies name, currency, id, and hint overrides", async () => {
    const drafter = new ScriptedDrafter([{ draft }]);
    const importer = new MenuImportService(drafter, fixedNow);
    const result = await importer.importMenu({
      text: "menu text",
      name: "Blue Tokai",
      currency: "usd",
      id: "blue-tokai",
      notes: "All prices include tax.",
    });
    expect(result.menu.id).toBe("blue-tokai");
    expect(result.menu.name).toBe("Blue Tokai");
    expect(result.menu.currency).toBe("USD");
    expect(drafter.calls[0]?.hint).toEqual({ name: "Blue Tokai", currency: "USD", notes: "All prices include tax." });
    expect(result.menu.source?.url).toBeUndefined();
  });

  it("retries once on unreadable JSON and then reports the failure", async () => {
    const drafter = new ScriptedDrafter([
      { error: new ModelOutputError("llm", "reply is not valid JSON") },
      { error: new ModelOutputError("llm", "reply is not valid JSON") },
    ]);
    const importer = new MenuImportService(drafter, fixedNow);
    await expect(importer.importMenu({ text: "menu" })).rejects.toThrowError(ModelOutputError);
    expect(drafter.calls).toHaveLength(2);
    expect(drafter.calls[1]?.feedback).toMatch(/complete JSON object/);
  });

  it("fails with ModelOutputError after two invalid drafts", async () => {
    const invalid = cloneDraft();
    (invalid.items as Array<Record<string, unknown>>)[0]!.priceMinor = "120";
    const drafter = new ScriptedDrafter([{ draft: invalid }]);
    const importer = new MenuImportService(drafter, fixedNow);
    await expect(importer.importMenu({ text: "menu" })).rejects.toThrowError(/menu draft failed validation: .*priceMinor/);
    expect(drafter.calls).toHaveLength(2);
  });

  it("passes images through and rejects invalid import inputs", async () => {
    const drafter = new ScriptedDrafter([{ draft }]);
    const importer = new MenuImportService(drafter, fixedNow);
    const image = { mediaType: "image/png", base64: "aGVsbG8=" };
    const result = await importer.importMenu({ images: [image] });
    expect(result.menu.id).toBe("cafe-blue");
    expect(drafter.calls[0]?.images).toEqual([image]);

    await expect(importer.importMenu({ text: "   " })).rejects.toThrowError(MenuValidationError);
    await expect(importer.importMenu({ text: "x".repeat(MAX_MENU_TEXT_LENGTH + 1) })).rejects.toThrowError(/too long/);
    await expect(importer.importMenu({ images: [{ mediaType: "image/gif", base64: "abc" }] })).rejects.toThrowError(
      /PNG, JPEG, or WebP/,
    );
    await expect(
      importer.importMenu({ images: Array.from({ length: MAX_IMPORTED_IMAGES + 1 }, () => image) }),
    ).rejects.toThrowError(/at most 6 images/);
    await expect(importer.importMenu({ text: "menu", currency: "rupees" })).rejects.toThrowError(/three-letter/);
    expect(drafter.calls).toHaveLength(1);
  });
});
