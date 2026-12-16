import { formatMoney, type CartView } from "@thela/core";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { Text } from "@astryxdesign/core/Text";
import { CheckIcon } from "./icons";

export type PlacedOrder = {
  externalId: string;
  totalMinor: number;
  currency: string;
};

type OrderPreviewProps = {
  cart: CartView;
  placedOrder: PlacedOrder | null;
  menuName: string;
  canConfirm: boolean;
  canClear: boolean;
  onConfirm: () => void;
  onClear: () => void;
};

/** The live order preview. It appears as soon as the order has a line or a placed order. */
export function OrderPreview({
  cart,
  placedOrder,
  menuName,
  canConfirm,
  canClear,
  onConfirm,
  onClear,
}: OrderPreviewProps) {
  const hasLines = cart.lines.length > 0;

  return (
    <section
      aria-labelledby="order-heading"
      className="thela-rise mx-auto w-full max-w-2xl overflow-hidden rounded-[var(--radius-page)] border border-[var(--color-line-bold)] bg-[var(--color-background-surface)] shadow-none"
    >
      <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-5 sm:px-8">
        <div className="min-w-0">
          <Text
            as="p"
            display="block"
            className="font-mono text-[11px]! font-medium uppercase tracking-[0.16em] text-[var(--color-text-accent)]"
          >
            Order slip — {menuName}
          </Text>
          <Heading level={2} id="order-heading" className="mt-1.5 text-2xl! leading-none tracking-[-0.035em]">
            Your order
          </Heading>
        </div>
        {hasLines ? (
          <Text size="sm" color="secondary" hasTabularNumbers className="shrink-0 font-mono text-xs!">
            {cart.itemCount} {cart.itemCount === 1 ? "item" : "items"}
          </Text>
        ) : null}
      </div>

      {placedOrder ? (
        <div className="thela-rise flex flex-col items-center border-t border-[var(--color-border)] px-6 py-10 text-center sm:px-8">
          <span className="flex h-12 w-12 items-center justify-center rounded-[10px] bg-[var(--color-success-muted)] text-[var(--color-text-success)]">
            <Icon icon={CheckIcon} size="lg" />
          </span>
          <Heading level={3} className="mt-5 text-2xl! tracking-[-0.035em]">
            Order placed
          </Heading>
          <Text
            as="p"
            display="block"
            className="mt-1.5 font-mono text-sm font-semibold tabular-nums"
          >
            Number {placedOrder.externalId} · Total {formatMoney(placedOrder.totalMinor, placedOrder.currency)}
          </Text>
          <Text as="p" display="block" size="sm" color="secondary" className="mt-2.5 max-w-sm text-balance">
            Show this number at the counter. Start your next order above whenever you are ready.
          </Text>
        </div>
      ) : null}

      {hasLines ? (
        <ul className="border-t border-[var(--color-line-bold)]">
          {cart.lines.map((line) => (
            <li
              key={line.id}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-4 border-b border-[var(--color-border)] px-6 py-4 last:border-b-0 sm:px-8"
            >
              <span className="pt-0.5 font-mono text-sm font-semibold leading-snug text-[var(--color-text-accent)] tabular-nums">
                {line.quantity}×
              </span>
              <div className="min-w-0">
                <Text as="p" display="block" weight="semibold" className="leading-snug">
                  {line.name}
                </Text>
                {line.options.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {line.options.map((option) => (
                      <span
                        key={option.id}
                        className="inline-flex items-center rounded-[4px] border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-0.5 font-mono text-[11px] font-medium leading-4 text-[var(--color-text-secondary)]"
                      >
                        {option.name}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="text-right">
                <Text as="p" display="block" weight="semibold" hasTabularNumbers className="font-mono text-sm leading-snug">
                  {formatMoney(line.lineTotalMinor, cart.currency)}
                </Text>
                {line.quantity > 1 ? (
                  <Text
                    as="p"
                    display="block"
                    hasTabularNumbers
                    className="mt-0.5 font-mono text-[11px] text-[var(--color-text-secondary)]"
                  >
                    {formatMoney(line.unitPriceMinor, cart.currency)} each
                  </Text>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {hasLines ? (
        <div className="border-t border-[var(--color-line-bold)] bg-[var(--color-background-muted)] px-6 py-5 sm:px-8">
          <div className="flex items-baseline justify-between gap-4">
            <Text size="sm" color="secondary">
              Subtotal
            </Text>
            <Text size="sm" color="secondary" hasTabularNumbers className="font-mono">
              {formatMoney(cart.subtotalMinor, cart.currency)}
            </Text>
          </div>
          <div className="mt-4 flex items-end justify-between gap-4 border-t border-[var(--color-border)] pt-4">
            <div>
              <Text
                as="p"
                display="block"
                className="font-mono text-[11px]! font-semibold uppercase tracking-[0.16em] text-[var(--color-text-secondary)]"
              >
                Total
              </Text>
              <Text as="p" display="block" size="xsm" color="secondary" className="mt-1">
                Taxes included where listed.
              </Text>
            </div>
            <span className="font-mono text-3xl font-semibold leading-none tracking-[-0.05em] text-[var(--color-text-primary)] tabular-nums sm:text-4xl">
              {formatMoney(cart.subtotalMinor, cart.currency)}
            </span>
          </div>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              label="Start over"
              variant="ghost"
              size="lg"
              onClick={onClear}
              isDisabled={!canClear}
              className="sm:w-auto"
            />
            <Button
              label="Confirm order"
              variant="primary"
              size="lg"
              onClick={onConfirm}
              isDisabled={!canConfirm}
              icon={<Icon icon={CheckIcon} />}
              className="flex-1"
            />
          </div>
          <p className="mt-4 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--color-text-secondary)]">
            Orders go to an in-memory POS stub in this demo. No payment is taken.
          </p>
        </div>
      ) : null}
    </section>
  );
}
