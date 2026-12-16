"use client";

import { useMemo, useState } from "react";
import { formatMoney, type Menu, type MenuItem, type MenuOption } from "@thela/core";
import { Collapsible, CollapsibleGroup } from "@astryxdesign/core/Collapsible";
import { Drawer } from "@astryxdesign/core/Drawer";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { PlusIcon } from "./icons";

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

/** A collapsible, searchable menu drawer. Pick an item to append it to the order pad. */
export function MenuDrawer({ menu, isOpen, onOpenChange, onPickItem }: MenuDrawerProps) {
  const [query, setQuery] = useState("");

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
  const groupKey = normalizedQuery === "" ? `browse-${menu.id}` : `search-${normalizedQuery}`;
  const defaultOpen = normalizedQuery === "" ? categoryNames.slice(0, 1) : categories.map((category) => category.name);

  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      label={`${menu.name} menu`}
      width={500}
      padding={0}
      experimental={{ isFullWidthOnMobile: true }}
    >
      <div className="sticky top-0 z-10 border-b border-[var(--color-line-bold)] bg-[var(--color-background-surface)] px-6 pt-6 pb-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <Text
              as="p"
              display="block"
              size="xsm"
              color="accent"
              className="font-mono text-[10px]! font-semibold uppercase tracking-[0.18em]"
            >
              Menu index
            </Text>
            <Heading level={2} className="mt-1.5 truncate text-2xl! leading-none tracking-[-0.035em]">
              {menu.name}
            </Heading>
            <Text as="p" display="block" size="xsm" color="secondary" className="mt-2 font-mono text-[11px]!">
              {menu.items.length} items · {menu.optionGroups.length} customisations
            </Text>
          </div>
          <IconButton
            label="Close menu"
            icon={<Icon icon="close" />}
            variant="ghost"
            size="sm"
            onClick={() => handleOpenChange(false)}
          />
        </div>
        <div className="mt-4">
          <TextInput
            label="Search the menu"
            isLabelHidden
            value={query}
            onChange={setQuery}
            placeholder="Search dishes, drinks, or add-ons"
            startIcon="search"
            size="md"
            hasClear
          />
        </div>
      </div>

      <div className="px-6 py-5">
        {categories.length === 0 ? (
          <div className="rounded-[10px] border border-dashed border-[var(--color-border-emphasized)] px-5 py-10 text-center">
            <Text as="p" display="block" weight="semibold">
              No dishes match “{query.trim()}”
            </Text>
            <Text as="p" display="block" size="sm" color="secondary" className="mt-1">
              Try a shorter word, or clear the search to see the whole menu.
            </Text>
          </div>
        ) : (
          <CollapsibleGroup
            key={groupKey}
            type="multiple"
            defaultValue={defaultOpen}
            hasDividers
            density="compact"
            chevronPosition="end"
          >
            {categories.map((category) => (
              <Collapsible
                key={category.name}
                value={category.name}
                trigger={
                  <span className="flex w-full items-center justify-between gap-3 pe-2">
                    <span className="text-sm font-semibold tracking-[-0.01em] text-[var(--color-text-primary)]">
                      {category.name}
                    </span>
                    <span className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--color-text-secondary)] tabular-nums">
                      {category.items.length} {category.items.length === 1 ? "item" : "items"}
                    </span>
                  </span>
                }
              >
                <ul className="flex flex-col gap-1 pb-2">
                  {category.items.map((item) => {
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
                          className="group flex w-full items-start justify-between gap-3 rounded-[8px] px-3 py-3 text-left transition-colors hover:bg-[var(--color-background-muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="text-sm font-semibold leading-snug text-[var(--color-text-primary)]">
                                {item.name}
                              </span>
                              {item.available ? null : (
                                <span className="rounded-[4px] border border-[var(--color-border)] bg-[var(--color-background-muted)] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--color-text-secondary)]">
                                  Sold out
                                </span>
                              )}
                            </span>
                            {item.description ? (
                              <span className="mt-0.5 block text-xs leading-relaxed text-[var(--color-text-secondary)]">
                                {item.description}
                              </span>
                            ) : null}
                            {customisations.length > 0 ? (
                              <span className="mt-1 block space-y-0.5">
                                {customisations.map((group) => (
                                  <span key={group.id} className="block text-[11px] leading-relaxed text-[var(--color-text-secondary)]">
                                    <span className="font-medium text-[var(--color-text-primary)]">{group.name}:</span>{" "}
                                    {group.options
                                      .filter((option) => option.available)
                                      .map((option) => formatOption(option, menu.currency))
                                      .join(" · ")}
                                  </span>
                                ))}
                              </span>
                            ) : null}
                          </span>
                          <span className="flex shrink-0 items-center gap-2 pt-0.5">
                            <span className="font-mono text-sm font-semibold text-[var(--color-text-primary)] tabular-nums">
                              {formatMoney(item.priceMinor, menu.currency)}
                            </span>
                            <span
                              aria-hidden="true"
                              className="flex h-6 w-6 items-center justify-center rounded-[5px] border border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] text-[var(--color-text-primary)] transition-colors group-hover:border-[var(--color-accent)] group-hover:bg-[var(--color-accent)] group-hover:text-[var(--color-on-accent)] group-disabled:hidden"
                            >
                              <Icon icon={PlusIcon} size="xsm" />
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Collapsible>
            ))}
          </CollapsibleGroup>
        )}

        {menu.source ? (
          <div className="mt-6 border-t border-[var(--color-line-bold)] pt-4">
            <Text as="p" size="xsm" color="secondary" className="leading-relaxed">
              Menu data: {menu.source.provider}
              {menu.source.outlet ? `, ${menu.source.outlet}` : ""} · fetched {menu.source.fetchedAt}.
              {menu.source.note ? ` ${menu.source.note}` : ""}
            </Text>
            {menu.source.url ? (
              <a
                href={menu.source.url}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[var(--color-text-accent)] underline-offset-4 hover:underline"
              >
                View source
                <Icon icon="externalLink" size="xsm" />
              </a>
            ) : null}
          </div>
        ) : null}
      </div>
    </Drawer>
  );
}
