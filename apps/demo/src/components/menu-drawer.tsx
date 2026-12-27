"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Plus, Search, X } from "lucide-react";
import { formatMoney, type Menu, type MenuItem, type MenuOption } from "@thela/core";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type MenuDrawerProps = {
  menu: Menu;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onPickItem: (itemName: string) => void;
};

type Category = {
  name: string;
  items: MenuItem[];
};

function formatOption(option: MenuOption, currency: string): string {
  if (option.priceDeltaMinor === 0) return option.name;
  const sign = option.priceDeltaMinor > 0 ? "+" : "−";
  return `${option.name} ${sign}${formatMoney(Math.abs(option.priceDeltaMinor), currency)}`;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** A searchable, collapsible menu sheet. Pick an item to append it to the order pad. */
export function MenuDrawer({ menu, isOpen, onOpenChange, onPickItem }: MenuDrawerProps) {
  const [query, setQuery] = useState("");
  /** Open groups remember which query they belong to, so a new search resets to all matches. */
  const [openState, setOpenState] = useState<{ query: string; open: string[] }>({ query: "", open: [] });

  function handleOpenChange(open: boolean): void {
    if (!open) setQuery("");
    onOpenChange(open);
  }

  const groupById = useMemo(() => new Map(menu.optionGroups.map((group) => [group.id, group])), [menu.optionGroups]);

  const categories = useMemo<Category[]>(() => {
    const needle = query.trim().toLowerCase();
    const result: Category[] = [];
    for (const item of menu.items) {
      if (needle !== "") {
        const haystack = [item.name, item.category, item.description ?? "", ...(item.aliases ?? [])].join(" ").toLowerCase();
        const words = haystack.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
        const tokens = needle.split(/\s+/).filter(Boolean);
        // Match the start of words, so "lassi" finds Sweet Lassi and not "classic".
        if (!tokens.every((token) => words.some((word) => word.startsWith(token)))) continue;
      }
      const last = result[result.length - 1];
      if (last && last.name === item.category) last.items.push(item);
      else result.push({ name: item.category, items: [item] });
    }
    return result;
  }, [menu.items, query]);

  const categoryNames = useMemo(() => {
    const names: string[] = [];
    for (const item of menu.items) if (!names.includes(item.category)) names.push(item.category);
    return names;
  }, [menu.items]);

  const normalizedQuery = query.trim().toLowerCase();
  const defaultOpen =
    normalizedQuery === "" ? categoryNames.slice(0, 1) : categories.map((category) => category.name);
  const openCategories = openState.query === normalizedQuery ? openState.open : defaultOpen;

  function toggleCategory(name: string, open: boolean): void {
    const next = open
      ? [...new Set([...openCategories, name])]
      : openCategories.filter((entry) => entry !== name);
    setOpenState({ query: normalizedQuery, open: next });
  }

  let runningIndex = 0;

  return (
    <Sheet open={isOpen} onOpenChange={handleOpenChange}>
      <SheetContent title={`${menu.name} menu`} className="p-0">
        <div className="shrink-0 border-b border-line px-5 pt-5 pb-4 sm:px-6">
          <div className="pr-12">
            <p className="eyebrow text-accent">{"// Menu index"}</p>
            <h2 className="display-xl mt-2 truncate text-[26px] text-fg sm:text-[30px]">{menu.name}</h2>
            <p className="mt-2 font-mono text-[10.5px] tracking-[0.08em] text-fg-subtle uppercase">
              {menu.items.length} items · {menu.optionGroups.length} customisations
            </p>
          </div>

          <div className="relative mt-4">
            <label htmlFor="menu-search" className="sr-only">
              Search the menu
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-fg-subtle"
            />
            <input
              id="menu-search"
              type="search"
              inputMode="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search dishes, drinks, or add-ons"
              className="h-11 w-full rounded-full border border-line bg-white/[0.04] pr-11 pl-11 font-mono text-[12px] tracking-[0.03em] text-fg outline-none transition-colors placeholder:text-fg-subtle hover:border-line-strong focus:border-marigold/80 [&::-webkit-search-cancel-button]:hidden"
            />
            {query !== "" ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="absolute top-1/2 right-2.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-white/10 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          {categories.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center">
              <p className="font-mono text-[11px] font-bold tracking-[0.14em] text-fg uppercase">
                No dishes match “{query.trim()}”
              </p>
              <p className="mt-2 text-sm text-fg-muted">Try a shorter word, or clear the search to see the whole menu.</p>
            </div>
          ) : (
            <div className="flex flex-col">
              {categories.map((category) => {
                const open = openCategories.includes(category.name);
                return (
                  <Collapsible
                    key={category.name}
                    open={open}
                    onOpenChange={(next) => toggleCategory(category.name, next)}
                    className="border-b border-line last:border-b-0"
                  >
                    <CollapsibleTrigger className="group flex w-full items-center justify-between gap-3 py-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">
                      <span className="flex min-w-0 items-baseline gap-3">
                        <span className="font-display text-[15px] font-bold tracking-[0.01em] text-fg uppercase">
                          {category.name}
                        </span>
                        <span className="font-mono text-[10px] tracking-[0.08em] text-fg-subtle tabular-nums">
                          {category.items.length}
                        </span>
                      </span>
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0 text-fg-subtle transition-transform duration-300 ease-[var(--ease-out)] group-hover:text-fg",
                          open && "rotate-180",
                        )}
                      />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <ul className="flex flex-col gap-0.5 pb-3">
                        {category.items.map((item) => {
                          runningIndex += 1;
                          const index = runningIndex;
                          const customisations = item.optionGroupIds
                            .map((groupId) => groupById.get(groupId))
                            .filter((group): group is NonNullable<typeof group> => group !== undefined);
                          return (
                            <li key={item.id}>
                              <button
                                type="button"
                                disabled={!item.available}
                                onClick={() => {
                                  onPickItem(item.name);
                                  handleOpenChange(false);
                                }}
                                className="group grid w-full grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-3 rounded-xl px-2 py-3 text-left transition-colors hover:bg-white/[0.05] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                              >
                                <span className="pt-0.5 font-mono text-[10px] tracking-[0.06em] text-fg-subtle tabular-nums">
                                  {pad2(index)}
                                </span>
                                <span className="min-w-0">
                                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <span className="text-[15px] leading-snug font-semibold text-fg">{item.name}</span>
                                    {item.available ? null : (
                                      <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[9px] font-bold tracking-[0.1em] text-fg-muted uppercase">
                                        Sold out
                                      </span>
                                    )}
                                  </span>
                                  {item.description ? (
                                    <span className="mt-0.5 block text-[12.5px] leading-relaxed text-fg-muted">
                                      {item.description}
                                    </span>
                                  ) : null}
                                  {customisations.length > 0 ? (
                                    <span className="mt-1.5 block space-y-0.5">
                                      {customisations.map((group) => (
                                        <span
                                          key={group.id}
                                          className="block font-mono text-[10px] leading-relaxed tracking-[0.03em] text-fg-subtle"
                                        >
                                          <span className="text-fg-muted uppercase">{group.name}:</span>{" "}
                                          {group.options
                                            .filter((option) => option.available)
                                            .map((option) => formatOption(option, menu.currency))
                                            .join(" · ")}
                                        </span>
                                      ))}
                                    </span>
                                  ) : null}
                                </span>
                                <span className="flex shrink-0 items-center gap-2.5 pt-0.5">
                                  <span className="font-mono text-[12.5px] font-bold text-fg tabular-nums">
                                    {formatMoney(item.priceMinor, menu.currency)}
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className="flex size-7 items-center justify-center rounded-full border border-line-strong text-fg transition-colors group-hover:border-marigold group-hover:bg-marigold group-hover:text-on-marigold group-disabled:hidden"
                                  >
                                    <Plus className="size-3.5" strokeWidth={2} />
                                  </span>
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </CollapsibleContent>
                  </Collapsible>
                );
              })}
            </div>
          )}

          {menu.source ? (
            <div className="mt-4 border-t border-line px-2 pt-4 pb-2">
              <p className="font-mono text-[10px] leading-relaxed tracking-[0.04em] text-fg-subtle">
                Menu data: {menu.source.provider}
                {menu.source.outlet ? `, ${menu.source.outlet}` : ""} · fetched {menu.source.fetchedAt}.
                {menu.source.note ? ` ${menu.source.note}` : ""}
              </p>
              {menu.source.url ? (
                <a
                  href={menu.source.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 font-mono text-[10px] font-bold tracking-[0.1em] text-accent uppercase underline-offset-4 hover:underline"
                >
                  View source
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
