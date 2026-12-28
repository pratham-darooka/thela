"use client";

import { formatMoney, type Menu, type MenuItem, type OptionGroup } from "@thela/core";
import { Minus, Plus } from "lucide-react";
import { useId, useState } from "react";
import { Price } from "@/components/coffee/price";
import { Button } from "@/components/ui/button";
import {
  buildCoffeePhrase,
  groupsForItem,
  initialSelections,
  selectedOptions,
  selectionsAreValid,
  selectionTotalMinor,
  type OptionSelections,
} from "@/lib/coffee";
import { cn } from "@/lib/utils";

type CoffeeMenuProps = {
  menu: Menu;
  /** Quantity of each menu item already on the draft, keyed by item id. */
  itemCounts: Record<string, number>;
  onAdd: (phrase: string) => void;
};

/**
 * Editorial menu. Each drink expands inline into real option controls.
 * Adding a drink writes a phrase into the order pad, which applies through the same
 * compose path as typing. There is no second pricing or ordering path.
 */
export function CoffeeMenu({ menu, itemCounts, onAdd }: CoffeeMenuProps) {
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 border-b border-ink-line-strong pb-3">
        <h3 className="font-display text-[1.85rem] leading-none font-medium tracking-[-0.025em]">Menu</h3>
        <span className="text-[12.5px] text-espresso-muted">{menu.items.length} drinks</span>
      </div>

      <ul>
        {menu.items.map((item, index) => {
          const open = openId === item.id;
          const groups = groupsForItem(menu, item);
          const count = itemCounts[item.id] ?? 0;
          const panelId = `drink-panel-${item.id}`;
          return (
            <li key={item.id} className="border-b border-ink-line">
              <h4>
                <button
                  id={`drink-toggle-${item.id}`}
                  type="button"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => setOpenId(open ? null : item.id)}
                  className="group flex w-full items-start gap-3 py-5 text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--focus)] sm:gap-4"
                >
                  <span className="mt-2 w-5 shrink-0 font-mono text-[11px] leading-none text-brass-ink">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="font-display text-[clamp(1.65rem,2.15vw,2rem)] leading-[1.05] font-medium tracking-[-0.02em] text-espresso">
                        {item.name}
                      </span>
                      {count > 0 ? (
                        <span className="text-[11.5px] font-medium text-brass-ink">
                          {count} in your order
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-1.5 block max-w-[38ch] text-[13.5px] leading-relaxed text-espresso-muted">
                      {item.description}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-start gap-3 pt-0.5 sm:gap-4">
                    <span className="hidden pt-1.5 text-[11.5px] whitespace-nowrap text-espresso-muted min-[420px]:inline-flex min-[420px]:items-baseline min-[420px]:gap-1">
                      <span>from</span>
                      <Price value={formatMoney(item.priceMinor, menu.currency)} />
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-8 items-center justify-center rounded-full border border-ink-line-strong text-espresso transition-colors duration-200 group-hover:border-espresso group-hover:bg-espresso group-hover:text-ivory",
                        open && "border-espresso bg-espresso text-ivory",
                      )}
                    >
                      {open ? <Minus className="size-3.5" /> : <Plus className="size-3.5" />}
                    </span>
                  </span>
                </button>
              </h4>

              {open ? (
                <div id={panelId} className="pb-6 sm:pl-9">
                  <CoffeeItemPanel
                    key={item.id}
                    item={item}
                    groups={groups}
                    currency={menu.currency}
                    onAdd={(phrase) => {
                      onAdd(phrase);
                      setOpenId(null);
                      // The Add button unmounts with the panel. Put keyboard focus back on the drink row.
                      window.requestAnimationFrame(() => {
                        document.getElementById(`drink-toggle-${item.id}`)?.focus();
                      });
                    }}
                  />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <p className="mt-5 font-display text-[15px] leading-relaxed text-espresso-muted">
        House blend. Cocoa, dried cherry, a little jaggery.
      </p>
    </div>
  );
}

function CoffeeItemPanel({
  item,
  groups,
  currency,
  onAdd,
}: {
  item: MenuItem;
  groups: OptionGroup[];
  currency: string;
  onAdd: (phrase: string) => void;
}) {
  const groupId = useId();
  const [selections, setSelections] = useState<OptionSelections>(() => initialSelections(groups));
  const [quantity, setQuantity] = useState(1);

  const valid = selectionsAreValid(groups, selections);
  const total = selectionTotalMinor(item, groups, selections, quantity);
  const phrase = buildCoffeePhrase(item, groups, selections, quantity);
  const showsPhrase = phrase !== `${quantity > 1 ? `${quantity} ` : ""}${item.name}`;

  function chooseSingle(group: OptionGroup, optionId: string): void {
    setSelections((current) => ({ ...current, [group.id]: [optionId] }));
  }

  function toggleMulti(group: OptionGroup, optionId: string, checked: boolean): void {
    setSelections((current) => {
      const chosen = new Set(selectedOptions(group, current[group.id]));
      if (checked && chosen.size < group.max) chosen.add(optionId);
      if (!checked) chosen.delete(optionId);
      const ordered = group.options.filter((option) => option.available && chosen.has(option.id)).map((option) => option.id);
      return { ...current, [group.id]: ordered };
    });
  }

  return (
    <div>
      <div className="flex flex-col gap-5">
        {groups.map((group) => {
          const chosen = selectedOptions(group, selections[group.id]);
          const chosenSet = new Set(chosen);
          const single = group.max === 1;
          const labelId = `${groupId}-${group.id}`;
          const atMax = !single && chosen.length >= group.max;
          return (
            <div
              key={group.id}
              role="group"
              aria-labelledby={labelId}
              className="grid grid-cols-1 gap-2 sm:grid-cols-[84px_minmax(0,1fr)] sm:gap-4"
            >
              <div className="flex items-baseline gap-2 sm:block sm:pt-2">
                <span id={labelId} className="text-[12.5px] font-semibold text-espresso">
                  {group.name}
                </span>
                {!single ? (
                  <span className="text-[11px] text-espresso-muted sm:mt-0.5 sm:block">Up to {group.max}</span>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {group.options.map((option) => {
                  const checked = chosenSet.has(option.id);
                  const disabled = !option.available || (!single && atMax && !checked);
                  const delta = option.priceDeltaMinor > 0 ? formatMoney(option.priceDeltaMinor, currency) : null;
                  return (
                    <label
                      key={option.id}
                      className={cn(
                        "relative inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border px-3 py-2 text-[13px] leading-none transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brass-ink",
                        checked
                          ? "border-espresso bg-espresso text-ivory"
                          : "border-ink-line-strong bg-transparent text-espresso hover:border-espresso/60",
                        disabled && "cursor-not-allowed opacity-40 hover:border-ink-line-strong",
                      )}
                    >
                      <input
                        type={single ? "radio" : "checkbox"}
                        name={`${groupId}-${group.id}`}
                        value={option.id}
                        checked={checked}
                        disabled={disabled}
                        onChange={(event) => {
                          if (single) chooseSingle(group, option.id);
                          else toggleMulti(group, option.id, event.target.checked);
                        }}
                        className="sr-only"
                      />
                      <span>{option.name}</span>
                      {delta ? (
                        <Price
                          value={`+${delta}`}
                          className={cn("text-[11px]", checked ? "text-ivory/75" : "text-espresso-muted")}
                        />
                      ) : null}
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {showsPhrase ? (
        <p className="mt-5 text-[12px] leading-relaxed text-espresso-muted">
          Writes to the pad:{" "}
          <span className="font-display text-[15px] leading-snug text-espresso">“{phrase}”</span>
        </p>
      ) : null}

      <div className="mt-5 flex max-w-[420px] flex-col gap-4 border-t border-ink-line pt-5">
        <div className="flex items-center gap-3">
          <span id={`${groupId}-qty`} className="text-[12.5px] font-semibold text-espresso">
            Quantity
          </span>
          <div
            role="group"
            aria-labelledby={`${groupId}-qty`}
            className="inline-flex items-center rounded-[6px] border border-ink-line-strong"
          >
            <button
              type="button"
              aria-label="Decrease quantity"
              disabled={quantity <= 1}
              onClick={() => setQuantity((value) => Math.max(1, value - 1))}
              className="flex size-10 items-center justify-center text-espresso transition-colors hover:bg-espresso/[0.06] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass-ink disabled:pointer-events-none disabled:opacity-35"
            >
              <Minus aria-hidden="true" className="size-3.5" />
            </button>
            <output
              aria-live="polite"
              className="w-8 text-center font-mono text-[13px] font-bold tabular-nums text-espresso"
            >
              {quantity}
            </output>
            <button
              type="button"
              aria-label="Increase quantity"
              disabled={quantity >= 9}
              onClick={() => setQuantity((value) => Math.min(9, value + 1))}
              className="flex size-10 items-center justify-center text-espresso transition-colors hover:bg-espresso/[0.06] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brass-ink disabled:pointer-events-none disabled:opacity-35"
            >
              <Plus aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        </div>

        <Button
          type="button"
          variant="ink"
          size="lg"
          disabled={!valid}
          onClick={() => onAdd(phrase)}
          className="h-12 w-full justify-between px-5"
        >
          <span>Add to order</span>
          <Price value={formatMoney(total, currency)} className="text-[13px] font-bold" />
        </Button>
      </div>
    </div>
  );
}
