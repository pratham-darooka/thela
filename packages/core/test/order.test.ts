import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  applyPatch,
  buildCartView,
  emptyCart,
  emptyDraft,
  formatMoney,
  matchPendingChoice,
  parseMenu,
  sameDraftLines,
  type ApplyResult,
  type Menu,
  type OrderDraft,
  type OrderPatch,
  type PatchOperation,
} from "../src";

const samplePath = fileURLToPath(new URL("../../../examples/menus/mocha-house.json", import.meta.url));
const sample = JSON.parse(readFileSync(samplePath, "utf8")) as unknown;
const menu: Menu = parseMenu(sample);

function unwrap(result: ApplyResult): OrderDraft {
  if (!result.ok) throw new Error(`Expected a valid patch, got ${result.error.code}: ${result.error.message}`);
  return result.draft;
}

function apply(draft: OrderDraft, ...operations: PatchOperation[]): ApplyResult {
  return applyPatch(menu, draft, { operations });
}

function addOp(itemId: string, optionIds: string[] = [], quantity = 1): PatchOperation {
  return { op: "addLine", itemId, quantity, optionIds };
}

function expectError(result: ApplyResult, code: string): void {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

describe("applyPatch addLine", () => {
  it("fills defaults for required and defaulted groups", () => {
    const draft = unwrap(apply(emptyDraft(), addOp("hot-latte")));
    expect(draft.lines).toEqual([{ id: "line-1", itemId: "hot-latte", quantity: 1, optionIds: ["medium", "whole"] }]);
    const cart = buildCartView(menu, draft);
    expect(cart.lines[0]?.unitPriceMinor).toBe(28000);
    expect(cart.lines[0]?.options.map((option) => option.name)).toEqual(["Medium", "Whole Milk"]);
    expect(cart.subtotalMinor).toBe(28000);
    expect(cart.itemCount).toBe(1);
  });

  it("adds option price deltas and normalizes option order", () => {
    const draft = unwrap(apply(emptyDraft(), addOp("hot-latte", ["extra-shot", "oat", "large"])));
    expect(draft.lines[0]?.optionIds).toEqual(["large", "oat", "extra-shot"]);
    const line = buildCartView(menu, draft).lines[0];
    expect(line?.unitPriceMinor).toBe(40000);
  });

  it("supports negative option deltas", () => {
    const draft = unwrap(apply(emptyDraft(), addOp("masala-chai", ["small"])));
    expect(buildCartView(menu, draft).subtotalMinor).toBe(13000);
  });

  it("merges lines with the same item and options", () => {
    const draft = unwrap(apply(emptyDraft(), addOp("chocolate-brownie"), addOp("chocolate-brownie")));
    expect(draft.lines).toHaveLength(1);
    expect(draft.lines[0]?.quantity).toBe(2);
    expect(draft.nextLineNumber).toBe(2);
  });

  it("keeps separate lines when options differ", () => {
    const draft = unwrap(apply(emptyDraft(), addOp("hot-latte", ["large"]), addOp("hot-latte", ["small"])));
    expect(draft.lines).toHaveLength(2);
    expect(draft.lines.map((line) => line.id)).toEqual(["line-1", "line-2"]);
  });

  it("rejects unknown, invalid, duplicate, and unavailable choices", () => {
    expectError(apply(emptyDraft(), addOp("pizza")), "UNKNOWN_ITEM");
    expectError(apply(emptyDraft(), addOp("hot-latte", ["soy"])), "UNKNOWN_OPTION");
    expectError(apply(emptyDraft(), addOp("masala-chai", ["oat"])), "INVALID_OPTIONS");
    expectError(apply(emptyDraft(), addOp("hot-latte", ["large", "large"])), "INVALID_OPTIONS");
    expectError(apply(emptyDraft(), addOp("hot-latte", ["small", "large"])), "INVALID_OPTIONS");
    expectError(
      apply(emptyDraft(), addOp("hot-latte", ["extra-shot", "vanilla", "caramel", "whipped-cream"])),
      "INVALID_OPTIONS",
    );
    expectError(apply(emptyDraft(), addOp("hot-latte", [], 0)), "INVALID_QUANTITY");
    expectError(apply(emptyDraft(), addOp("hot-latte", [], 21)), "INVALID_QUANTITY");
    expectError(apply(emptyDraft(), addOp("hot-latte", [], 1.5)), "INVALID_QUANTITY");
  });

  it("rejects a quantity overflow when merging", () => {
    const draft = unwrap(apply(emptyDraft(), addOp("chocolate-brownie", [], 15)));
    expectError(apply(draft, addOp("chocolate-brownie", [], 6)), "INVALID_QUANTITY");
  });

  it("rejects unavailable items, options, and defaults", () => {
    const withUnavailable = (mutate: (draft: Menu) => void): Menu => {
      const copy = structuredClone(menu);
      mutate(copy);
      return copy;
    };
    const noLatte = withUnavailable((copy) => {
      const item = copy.items.find((candidate) => candidate.id === "hot-latte");
      if (item) item.available = false;
    });
    expectError(applyPatch(noLatte, emptyDraft(), { operations: [addOp("hot-latte")] }), "ITEM_UNAVAILABLE");

    const noOat = withUnavailable((copy) => {
      const option = copy.optionGroups[1]?.options.find((candidate) => candidate.id === "oat");
      if (option) option.available = false;
    });
    expectError(applyPatch(noOat, emptyDraft(), { operations: [addOp("hot-latte", ["oat"])] }), "OPTION_UNAVAILABLE");

    const noWhole = withUnavailable((copy) => {
      const option = copy.optionGroups[1]?.options.find((candidate) => candidate.id === "whole");
      if (option) option.available = false;
    });
    expectError(applyPatch(noWhole, emptyDraft(), { operations: [addOp("hot-latte")] }), "OPTION_UNAVAILABLE");
  });
});

describe("applyPatch on existing lines", () => {
  it("replaces one selection in a single-select group", () => {
    const first = unwrap(apply(emptyDraft(), addOp("hot-latte")));
    const draft = unwrap(apply(first, { op: "setOptions", lineId: "line-1", groupId: "size", optionIds: ["large"] }));
    expect(draft.lines[0]?.optionIds).toEqual(["large", "whole"]);
    expect(buildCartView(menu, draft).subtotalMinor).toBe(32000);
  });

  it("replaces all selections in a multi-select group", () => {
    const first = unwrap(apply(emptyDraft(), addOp("mocha", ["vanilla"])));
    const draft = unwrap(
      apply(first, { op: "setOptions", lineId: "line-1", groupId: "extras", optionIds: ["vanilla", "caramel"] }),
    );
    expect(draft.lines[0]?.optionIds).toEqual(["medium", "whole", "vanilla", "caramel"]);
    expect(buildCartView(menu, draft).subtotalMinor).toBe(40000);
  });

  it("clears an optional group and recalculates the price", () => {
    const first = unwrap(apply(emptyDraft(), addOp("hot-latte", ["oat"])));
    const draft = unwrap(apply(first, { op: "setOptions", lineId: "line-1", groupId: "milk", optionIds: [] }));
    expect(draft.lines[0]?.optionIds).toEqual(["medium"]);
    expect(buildCartView(menu, draft).subtotalMinor).toBe(28000);
  });

  it("rejects an empty required group", () => {
    const first = unwrap(apply(emptyDraft(), addOp("hot-latte")));
    expectError(apply(first, { op: "setOptions", lineId: "line-1", groupId: "size", optionIds: [] }), "INVALID_OPTIONS");
  });

  it("rejects options from another group, unknown groups, and unknown lines", () => {
    const first = unwrap(apply(emptyDraft(), addOp("hot-latte")));
    expectError(apply(first, { op: "setOptions", lineId: "line-1", groupId: "size", optionIds: ["oat"] }), "INVALID_OPTIONS");
    expectError(apply(first, { op: "setOptions", lineId: "line-1", groupId: "toppings", optionIds: [] }), "INVALID_OPTIONS");
    expectError(apply(first, { op: "setOptions", lineId: "line-9", groupId: "size", optionIds: ["large"] }), "UNKNOWN_LINE");
  });

  it("rejects changing a group that the item does not have", () => {
    const first = unwrap(apply(emptyDraft(), addOp("masala-chai")));
    expectError(apply(first, { op: "setOptions", lineId: "line-1", groupId: "milk", optionIds: ["oat"] }), "INVALID_OPTIONS");
  });

  it("sets quantity and rejects invalid quantities", () => {
    const first = unwrap(apply(emptyDraft(), addOp("chocolate-brownie")));
    const draft = unwrap(apply(first, { op: "setQuantity", lineId: "line-1", quantity: 3 }));
    expect(draft.lines[0]?.quantity).toBe(3);
    expect(buildCartView(menu, draft).subtotalMinor).toBe(54000);
    expectError(apply(first, { op: "setQuantity", lineId: "line-1", quantity: 0 }), "INVALID_QUANTITY");
    expectError(apply(first, { op: "setQuantity", lineId: "line-1", quantity: 21 }), "INVALID_QUANTITY");
    expectError(apply(first, { op: "setQuantity", lineId: "line-2", quantity: 2 }), "UNKNOWN_LINE");
  });

  it("removes a line and keeps line numbers increasing", () => {
    const first = unwrap(apply(emptyDraft(), addOp("chocolate-brownie"), addOp("masala-chai", ["large"])));
    const removed = unwrap(apply(first, { op: "removeLine", lineId: "line-1" }));
    expect(removed.lines.map((line) => line.id)).toEqual(["line-2"]);
    const next = unwrap(apply(removed, addOp("almond-croissant")));
    expect(next.lines.map((line) => line.id)).toEqual(["line-2", "line-3"]);
    expectError(apply(removed, { op: "removeLine", lineId: "line-1" }), "UNKNOWN_LINE");
  });
});

describe("applyPatch general rules", () => {
  it("rejects an empty patch", () => {
    expectError(applyPatch(menu, emptyDraft(), { operations: [] }), "EMPTY_PATCH");
  });

  it("does not change the input draft and is atomic on failure", () => {
    const draft = unwrap(apply(emptyDraft(), addOp("chocolate-brownie")));
    const snapshot = structuredClone(draft);
    const patch: OrderPatch = { operations: [addOp("masala-chai"), addOp("pizza")] };
    const result = applyPatch(menu, draft, patch);
    expect(result.ok).toBe(false);
    expect(draft).toEqual(snapshot);
    const after = unwrap(applyPatch(menu, draft, { operations: [addOp("masala-chai")] }));
    expect(draft.lines).toHaveLength(1);
    expect(after.lines).toHaveLength(2);
  });
});

describe("applyPatch kitchen notes", () => {
  it("stores a cleaned note on the line and shows it in the cart without changing the price", () => {
    const draft = unwrap(apply(emptyDraft(), { op: "addLine", itemId: "hot-latte", quantity: 1, optionIds: [], note: "  extra   spicy\tplease " }));
    expect(draft.lines[0]?.note).toBe("extra spicy please");
    const cart = buildCartView(menu, draft);
    expect(cart.lines[0]?.note).toBe("extra spicy please");
    expect(cart.subtotalMinor).toBe(28000);
  });

  it("merges lines only when the note matches", () => {
    const merged = unwrap(
      apply(
        emptyDraft(),
        { op: "addLine", itemId: "hot-latte", quantity: 1, optionIds: [], note: "less sugar" },
        { op: "addLine", itemId: "hot-latte", quantity: 1, optionIds: [], note: "less sugar" },
      ),
    );
    expect(merged.lines).toHaveLength(1);
    expect(merged.lines[0]?.quantity).toBe(2);

    const separate = unwrap(
      apply(
        emptyDraft(),
        { op: "addLine", itemId: "hot-latte", quantity: 1, optionIds: [], note: "less sugar" },
        { op: "addLine", itemId: "hot-latte", quantity: 1, optionIds: [], note: "extra hot" },
      ),
    );
    expect(separate.lines.map((line) => line.note)).toEqual(["less sugar", "extra hot"]);
  });

  it("sets, replaces, and clears a note on an open line", () => {
    const started = unwrap(apply(emptyDraft(), addOp("masala-chai")));
    const added = unwrap(apply(started, { op: "setNote", lineId: "line-1", note: "no sugar" }));
    expect(added.lines[0]?.note).toBe("no sugar");
    const replaced = unwrap(apply(added, { op: "setNote", lineId: "line-1", note: "less ginger" }));
    expect(replaced.lines[0]?.note).toBe("less ginger");
    const cleared = unwrap(apply(replaced, { op: "setNote", lineId: "line-1", note: "   " }));
    expect(cleared.lines[0]?.note).toBeUndefined();
    expect(buildCartView(menu, cleared).lines[0]?.note).toBeUndefined();
  });

  it("rejects notes that are too long or target a missing line", () => {
    expectError(apply(emptyDraft(), { op: "addLine", itemId: "hot-latte", quantity: 1, optionIds: [], note: "a".repeat(121) }), "INVALID_NOTE");
    const started = unwrap(apply(emptyDraft(), addOp("hot-latte")));
    expectError(apply(started, { op: "setNote", lineId: "line-9", note: "extra hot" }), "UNKNOWN_LINE");
    const tooLong = apply(started, { op: "setNote", lineId: "line-1", note: "a".repeat(121) });
    expectError(tooLong, "INVALID_NOTE");
    expect(started.lines[0]?.note).toBeUndefined();
  });
});

describe("buildCartView and money", () => {
  it("computes totals for several lines", () => {
    const draft = unwrap(
      apply(emptyDraft(), addOp("hot-latte", ["large", "oat"], 2), addOp("chocolate-brownie")),
    );
    const cart = buildCartView(menu, draft);
    expect(cart.itemCount).toBe(3);
    expect(cart.lines[0]?.unitPriceMinor).toBe(36000);
    expect(cart.lines[0]?.lineTotalMinor).toBe(72000);
    expect(cart.lines[1]?.lineTotalMinor).toBe(18000);
    expect(cart.subtotalMinor).toBe(90000);
    expect(cart.currency).toBe("INR");
    expect(formatMoney(cart.subtotalMinor, cart.currency)).toBe("₹900");
    expect(formatMoney(36000, "INR")).toBe("₹360");
  });

  it("builds an empty cart", () => {
    expect(emptyCart("INR")).toEqual({ lines: [], itemCount: 0, subtotalMinor: 0, currency: "INR" });
  });
});

describe("draft focus and pending choices", () => {
  it("focuses the line most recently added, changed, or referenced", () => {
    const added = unwrap(apply(emptyDraft(), addOp("hot-latte", ["large"]), addOp("chocolate-brownie")));
    expect(added.focusLineId).toBe("line-2");
    expect(buildCartView(menu, added).focusLineId).toBe("line-2");

    const changedFirst = unwrap(apply(added, { op: "setQuantity", lineId: "line-1", quantity: 2 }));
    expect(changedFirst.focusLineId).toBe("line-1");

    const both = unwrap(
      apply(
        changedFirst,
        { op: "setOptions", lineId: "line-1", groupId: "milk", optionIds: ["oat"] },
        { op: "setNote", lineId: "line-2", note: "warm" },
      ),
    );
    expect(both.focusLineId).toBe("line-2");
  });

  it("repairs focus after removing the focused line", () => {
    const draft = unwrap(
      apply(emptyDraft(), addOp("hot-latte"), addOp("chocolate-brownie"), addOp("masala-chai")),
    );
    const removedLast = unwrap(apply(draft, { op: "removeLine", lineId: "line-3" }));
    expect(removedLast.focusLineId).toBe("line-2");

    const removedFirst = unwrap(apply(removedLast, { op: "removeLine", lineId: "line-1" }));
    expect(removedFirst.focusLineId).toBe("line-2");

    const emptied = unwrap(apply(removedFirst, { op: "removeLine", lineId: "line-2" }));
    expect(emptied.focusLineId).toBeUndefined();
    expect(buildCartView(menu, emptied).focusLineId).toBeUndefined();
  });

  it("keeps focus when a different line is removed and leaves the input draft unchanged", () => {
    const draft = unwrap(apply(emptyDraft(), addOp("hot-latte"), addOp("chocolate-brownie")));
    const before = structuredClone(draft);
    const removed = unwrap(apply(draft, { op: "removeLine", lineId: "line-1" }));
    expect(removed.focusLineId).toBe("line-2");
    expect(draft).toEqual(before);
  });

  it("does not move focus on a failed patch", () => {
    const draft = unwrap(apply(emptyDraft(), addOp("hot-latte"), addOp("chocolate-brownie")));
    const failed = apply(draft, { op: "setQuantity", lineId: "line-1", quantity: 2 }, { op: "setQuantity", lineId: "line-9", quantity: 1 });
    expectError(failed, "UNKNOWN_LINE");
    expect(draft.focusLineId).toBe("line-2");
  });

  it("detects whether two drafts show the same lines", () => {
    const draft = unwrap(apply(emptyDraft(), addOp("hot-latte", ["large"])));
    const same = unwrap(apply(draft, { op: "setQuantity", lineId: "line-1", quantity: 1 }));
    const changed = unwrap(apply(draft, { op: "setQuantity", lineId: "line-1", quantity: 2 }));
    expect(sameDraftLines(draft, same)).toBe(true);
    expect(sameDraftLines(draft, changed)).toBe(false);
  });

  it("matches short answers to pending line choices", () => {
    const choices = [
      { lineId: "line-1", label: "Flat White with Oat Milk", phrase: "Remove the first one" },
      { lineId: "line-2", label: "Flat White", phrase: "Remove the second one" },
    ];
    expect(matchPendingChoice(choices, "the first one")?.lineId).toBe("line-1");
    expect(matchPendingChoice(choices, "The second one.")?.lineId).toBe("line-2");
    expect(matchPendingChoice(choices, "remove the second one")?.lineId).toBe("line-2");
    expect(matchPendingChoice(choices, "the second flat white")?.lineId).toBe("line-2");
    expect(matchPendingChoice(choices, "number 1")?.lineId).toBe("line-1");
    expect(matchPendingChoice(choices, "Flat White with Oat Milk")?.lineId).toBe("line-1");
    expect(matchPendingChoice(choices, "the third one")).toBeUndefined();
    expect(matchPendingChoice(choices, "make it two")).toBeUndefined();
  });
});
