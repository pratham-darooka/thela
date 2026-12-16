import { formatMoney, type CartView } from "@thela/core";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { Text } from "@astryxdesign/core/Text";
import { CheckIcon, ReceiptIcon } from "./icons";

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
      className="thela-rise mx-auto w-full max-w-2xl overflow-hidden rounded-[var(--radius-page)] border border-[var(--color-border)] bg-[var(--color-background-surface)] shadow-[var(--shadow-high)]"
    >
      <div className="flex items-center justify-between gap-4 px-6 pt-6 pb-1 sm:px-7">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--color-accent-muted)] text-[var(--color-icon-accent)]">
            <Icon icon={ReceiptIcon} size="sm" />
          </span>
          <div>
            <Heading level={2} id="order-heading" className="text-xl! leading-tight tracking-tight">
              Your order
            </Heading>
            <Text as="p" display="block" size="xsm" color="secondary">
              {menuName}
            </Text>
          </div>
        </div>
        {hasLines ? (
          <Text size="sm" color="secondary" hasTabularNumbers>
            {cart.itemCount} {cart.itemCount === 1 ? "item" : "items"}
          </Text>
        ) : null}
      </div>

      {placedOrder ? (
        <div className="thela-rise flex flex-col items-center px-6 py-9 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--color-success-muted)] text-[var(--color-text-success)]">
            <Icon icon={CheckIcon} size="lg" />
          </span>
          <Heading level={3} className="mt-4 text-2xl! tracking-tight">
            Order placed
          </Heading>
          <Text as="p" display="block" className="mt-1 text-base" weight="semibold" hasTabularNumbers>
            Number {placedOrder.externalId} · Total {formatMoney(placedOrder.totalMinor, placedOrder.currency)}
          </Text>
          <Text as="p" display="block" size="sm" color="secondary" className="mt-2 max-w-sm text-balance">
            Show this number at the counter. Start your next order above whenever you are ready.
          </Text>
        </div>
      ) : null}

      {hasLines ? (
        <ul className="mt-4 divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
          {cart.lines.map((line) => (
            <li key={line.id} className="flex items-start gap-4 px-6 py-4 sm:px-7">
              <span className="mt-0.5 inline-flex min-w-9 items-center justify-center rounded-full bg-[var(--color-accent-muted)] px-2 py-1 text-sm font-semibold text-[var(--color-text-accent)] tabular-nums">
                {line.quantity}×
              </span>
              <div className="min-w-0 flex-1">
                <Text as="p" weight="semibold" className="leading-snug">
                  {line.name}
                </Text>
                {line.options.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {line.options.map((option) => (
                      <span
                        key={option.id}
                        className="inline-flex items-center rounded-full bg-[var(--color-background-muted)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-text-secondary)]"
                      >
                        {option.name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <Text as="p" display="block" size="xsm" color="secondary" className="mt-0.5">
                    No extras
                  </Text>
                )}
              </div>
              <div className="text-right">
                <Text as="p" weight="semibold" hasTabularNumbers className="leading-snug">
                  {formatMoney(line.lineTotalMinor, cart.currency)}
                </Text>
                {line.quantity > 1 ? (
                  <Text as="p" display="block" size="xsm" color="secondary" hasTabularNumbers>
                    {formatMoney(line.unitPriceMinor, cart.currency)} each
                  </Text>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {hasLines ? (
        <div className="border-t border-[var(--color-border)] bg-[var(--color-background-muted)]/40 px-6 py-5 sm:px-7">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <Text size="sm" color="secondary">
                Subtotal
              </Text>
              <Text as="p" display="block" size="xsm" color="secondary" className="mt-0.5">
                Taxes included where listed.
              </Text>
            </div>
            <Text size="sm" color="secondary" hasTabularNumbers>
              {formatMoney(cart.subtotalMinor, cart.currency)}
            </Text>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-4">
            <Heading level={3} className="text-lg! tracking-tight">
              Total
            </Heading>
            <span className="font-heading text-3xl font-bold tracking-tight text-[var(--color-text-primary)] tabular-nums">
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
          <p className="mt-3 text-center text-xs text-[var(--color-text-secondary)]">
            Orders go to an in-memory POS stub in this demo. No payment is taken.
          </p>
        </div>
      ) : null}
    </section>
  );
}
