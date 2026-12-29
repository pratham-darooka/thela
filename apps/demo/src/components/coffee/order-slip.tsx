"use client";

import { formatMoney, type CartView } from "@thela/core";
import { ArrowRight, Check } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { Barcode, TornTail } from "@/components/coffee/receipt-parts";
import { RollingNumber } from "@/components/motion/rolling-number";
import { Price } from "@/components/coffee/price";
import { Button } from "@/components/ui/button";
import { formatOrderNumber } from "@/lib/coffee";
import { cn } from "@/lib/utils";

export type PlacedOrder = {
  externalId: string;
  totalMinor: number;
  currency: string;
};

type OrderSlipProps = {
  cart: CartView;
  /** True while the slip shows a dry-run cart from a live partial transcript. */
  previewing?: boolean;
  placedOrder: PlacedOrder | null;
  menuName: string;
  canConfirm: boolean;
  canClear: boolean;
  confirming?: boolean;
  onConfirm: () => void;
  onClear: () => void;
  onStartNext: () => void;
};

const EASE = [0.16, 1, 0.3, 1] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function useClock(): { date: string; time: string } {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    // The server renders a placeholder date, so the first real read waits for mount.
    const first = window.setTimeout(() => setNow(new Date()), 0);
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);
  if (!now) return { date: "—", time: "—" };
  return {
    date: `${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`,
    time: `${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
  };
}

/**
 * The live paper slip. It is a receipt in every state: empty, building, live preview, and placed.
 * It is the only raised object on the site.
 */
export function OrderSlip({
  cart,
  previewing = false,
  placedOrder,
  menuName,
  canConfirm,
  canClear,
  confirming = false,
  onConfirm,
  onClear,
  onStartNext,
}: OrderSlipProps) {
  const titleId = useId();
  const reduce = useReducedMotion();
  const { date, time } = useClock();
  const hasLines = cart.lines.length > 0;
  const placed = placedOrder !== null;

  const totalMinor = placed ? placedOrder.totalMinor : cart.subtotalMinor;
  const currency = placed ? placedOrder.currency : cart.currency;
  const totalText = formatMoney(totalMinor, currency);
  const barcodeSeed = placed
    ? `${placedOrder.externalId}-${placedOrder.totalMinor}`
    : `draft-${cart.itemCount}-${cart.subtotalMinor}-${cart.lines.map((line) => line.id).join(".")}`;

  return (
    <section aria-labelledby={titleId} className="relative w-full">
      <h2 id={titleId} className="sr-only">
        Your order slip
      </h2>
      <div className="relative">
        <div className="paper-slip relative overflow-hidden rounded-t-[3px] shadow-[var(--shadow-slip)]">
          <div
            aria-hidden="true"
            className={cn(
              "absolute inset-x-0 top-0 h-[3px] bg-brass transition-opacity duration-200",
              previewing && !placed ? "opacity-100" : "opacity-0",
            )}
          />
          <div className="relative px-5 pt-6 pb-5 sm:px-6">
            <div className="text-center">
              <p className="font-display text-[2rem] leading-none font-medium tracking-[-0.025em]">Thela</p>
              <p className="mt-1.5 text-[11.5px] text-ink-muted">Coffee counter</p>
            </div>

            <div className="dashed-rule mt-4" />

            <div className="mt-3 flex items-start justify-between gap-4 text-[11.5px] leading-[1.65]">
              <div className="min-w-0">
                <p className="font-semibold">Counter 01</p>
                <p className="truncate text-ink-muted">{menuName}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className={cn("font-semibold", previewing && !placed ? "text-brass-ink" : "text-ink")}>
                  {placed ? formatOrderNumber(placedOrder.externalId) : previewing ? "Live preview" : "Draft"}
                </p>
                <p className="font-mono text-[11px] text-ink-muted">
                  {date}, {time}
                </p>
              </div>
            </div>

            <div className="dashed-rule mt-3" />

            {placed ? (
              <div className="pb-2">
                {/* Caption and stamp share a row, so the tilted stamp never covers "Order placed". */}
                <div className="flex items-start justify-between gap-4">
                  <p className="pt-1.5 text-[12.5px] leading-none text-ink-muted">Order placed</p>
                  <motion.div
                    aria-hidden="true"
                    className="pointer-events-none relative z-10 shrink-0 rounded-[4px] border-2 border-brass-ink/80 bg-paper/80 px-2.5 py-1.5 text-center text-brass-ink select-none"
                    initial={reduce ? false : { opacity: 0, scale: 1.4, rotate: -14 }}
                    animate={{ opacity: 1, scale: 1, rotate: -6 }}
                    transition={{ duration: 0.4, ease: EASE, delay: 0.12 }}
                  >
                    <span className="block font-display text-[19px] leading-none font-medium">Confirmed</span>
                    <span className="mt-1 block font-mono text-[11px] leading-none">{date}</span>
                  </motion.div>
                </div>

                <div className="text-center">
                  <RollingNumber
                    value={formatOrderNumber(placedOrder.externalId)}
                    ariaLabel={`Order number ${formatOrderNumber(placedOrder.externalId)}`}
                    className="mt-3 font-mono text-[48px] font-bold tracking-[-0.055em] text-ink"
                  />
                  <p className="mx-auto mt-2 max-w-[28ch] text-[13.5px] leading-relaxed text-ink-muted">
                    Show this number at the counter. Your cup is next.
                  </p>

                  <div className="dashed-rule mt-5" />
                  <div className="mt-3 flex items-baseline justify-between gap-4">
                    <span className="text-[12.5px] text-ink-muted">Total paid</span>
                    <RollingNumber
                      value={formatMoney(placedOrder.totalMinor, placedOrder.currency)}
                      className="font-mono text-[27px] font-bold tracking-[-0.045em]"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outlineInk"
                    size="md"
                    className="mt-5 h-12 w-full justify-between px-4"
                    onClick={onStartNext}
                  >
                    <span>Start next order</span>
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </Button>
                </div>
              </div>
            ) : hasLines ? (
              <>
                <ul className="flex flex-col">
                  <AnimatePresence initial={false}>
                    {cart.lines.map((line) => (
                      <motion.li
                        key={line.id}
                        layout={!reduce}
                        initial={reduce ? false : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduce ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: 0.24, ease: EASE }}
                        className="flex items-start justify-between gap-3 border-b border-ink-line/70 py-3.5 last:border-b-0"
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span className="w-5 shrink-0 pt-[5px] font-mono text-[11px] font-bold text-brass-ink tabular-nums">
                            {line.quantity}×
                          </span>
                          <div className="min-w-0">
                            <p className="font-display text-[19px] leading-tight font-medium tracking-[-0.015em] text-ink">
                              {line.name}
                            </p>
                            {line.options.length > 0 ? (
                              <p className="mt-1 text-[12px] leading-relaxed text-ink-muted">
                                {line.options.map((option) => option.name).join(", ")}
                              </p>
                            ) : null}
                            {line.note ? (
                              <p className="mt-1 text-[11.5px] leading-relaxed text-brass-ink">Note: {line.note}</p>
                            ) : null}
                            {line.quantity > 1 ? (
                              <p className="mt-0.5 text-[11px] text-ink-muted">
                                <Price value={formatMoney(line.unitPriceMinor, cart.currency)} /> each
                              </p>
                            ) : null}
                          </div>
                        </div>
                        <Price
                          value={formatMoney(line.lineTotalMinor, cart.currency)}
                          className="shrink-0 pt-1.5 text-[12.5px] font-bold"
                        />
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>

                <div className="dashed-rule mt-1" />

                <div className="mt-3 flex items-baseline justify-between gap-4">
                  <span className="text-[12px] text-ink-muted">
                    {cart.itemCount} {cart.itemCount === 1 ? "drink" : "drinks"}
                  </span>
                  <Price value={formatMoney(cart.subtotalMinor, cart.currency)} className="text-[12px] font-bold" />
                </div>

                <div className="mt-4 flex items-baseline justify-between gap-4">
                  <p className="text-[13px] font-semibold">Total</p>
                  <RollingNumber
                    value={totalText}
                    className="font-mono text-[36px] font-bold tracking-[-0.05em] text-ink"
                  />
                </div>
              </>
            ) : (
              <div className="py-8">
                <p className="font-display text-[1.55rem] leading-snug font-medium tracking-[-0.02em]">
                  Nothing on the slip yet.
                </p>
                <p className="mt-2 max-w-[31ch] text-[13.5px] leading-relaxed text-ink-muted">
                  Say or choose a drink. It prints here as you go, with the total keeping up.
                </p>
              </div>
            )}

            {!placed && hasLines ? (
              <div className="mt-5">
                <button
                  type="button"
                  onClick={onConfirm}
                  disabled={!canConfirm || confirming}
                  className="group flex h-12 w-full items-center justify-between rounded-[6px] bg-espresso px-4 text-[14px] font-medium text-ivory transition-[background-color,transform,opacity] duration-200 ease-[var(--ease-out)] hover:bg-espresso-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-ink active:scale-[0.99] disabled:pointer-events-none disabled:bg-ink/10 disabled:text-ink/35"
                >
                  <span className="flex items-center gap-2">
                    {confirming ? (
                      <span aria-hidden="true" className="spin-slow size-3.5 rounded-full border-2 border-ivory/35 border-t-ivory" />
                    ) : (
                      <Check aria-hidden="true" className="size-4" />
                    )}
                    {confirming ? "Placing order" : "Confirm order"}
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-4 transition-transform duration-300 ease-[var(--ease-out)] group-hover:translate-x-0.5"
                  />
                </button>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="text-[11px] text-ink-muted">Demo counter, no payment</p>
                  <button
                    type="button"
                    onClick={onClear}
                    disabled={!canClear}
                    className="rounded-sm text-[11.5px] font-medium text-ink-muted underline decoration-ink/25 underline-offset-4 transition-colors hover:text-ink hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-ink disabled:pointer-events-none disabled:opacity-40"
                  >
                    Start over
                  </button>
                </div>
              </div>
            ) : null}

            {!placed && !hasLines ? <div className="dashed-rule mt-4" /> : null}

            <div className="mt-5 flex flex-col items-center">
              <Barcode seed={barcodeSeed} className="h-7 w-full max-w-[220px] text-ink opacity-85" />
              <p className="mt-2 text-center text-[11px] text-ink-muted">
                Open-source demo. thela-tawny.vercel.app
              </p>
            </div>
          </div>
        </div>
        <TornTail className="-mt-px" />
      </div>
    </section>
  );
}
