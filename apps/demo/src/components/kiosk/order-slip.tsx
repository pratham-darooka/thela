"use client";

import { formatMoney, type CartView } from "@thela/core";
import { ArrowRight, Check } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useState } from "react";
import { CanopyGlyph } from "@/components/brand";
import { Barcode, TornTail } from "@/components/kiosk/receipt-parts";
import { RollingNumber } from "@/components/motion/rolling-number";
import { Button } from "@/components/ui/button";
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

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function useClock(): { date: string; time: string } {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    // The server renders a placeholder time, so the first real read waits for mount.
    const first = window.setTimeout(() => setNow(new Date()), 0);
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);
  if (!now) return { date: "—", time: "—" };
  return {
    date: `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()}`,
    time: `${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
  };
}

function orderNumber(externalId: string): string {
  const digits = externalId.replace(/\D+/g, "");
  return digits === "" ? externalId : `#${digits.padStart(3, "0")}`;
}

/**
 * The live order slip. It is a paper receipt in every state: empty, building, and confirmed.
 * All actions are real buttons on the paper, printed like a counter slip.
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
  const stampDate = placed && date !== "—" ? date : "";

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
        <div className="paper-grain relative overflow-hidden rounded-t-[4px] text-ink shadow-[0_30px_80px_rgba(0,0,0,0.5)]">
          <div className="relative px-5 pt-6 pb-5 sm:px-6">
            {/* Receipt masthead */}
            <div className="text-center">
              <p className="font-mono text-[13px] font-bold tracking-[0.34em] uppercase">Thela</p>
              <p className="mt-1 font-mono text-[9px] tracking-[0.22em] text-ink-muted uppercase">
                Voice order slip
              </p>
            </div>

            <div className="dashed-rule mt-4" />

            <div className="mt-3 flex items-start justify-between gap-4 font-mono text-[10px] leading-[1.7] tracking-[0.07em] uppercase">
              <div className="min-w-0">
                <p className="truncate font-bold">{menuName}</p>
                <p className="text-ink-muted">Counter order</p>
              </div>
              <div className="shrink-0 text-right text-ink-muted">
                <p className="font-bold text-ink">
                  {placed ? orderNumber(placedOrder.externalId) : previewing ? "Live preview" : "Draft"}
                </p>
                <p>{date}</p>
                <p>{time}</p>
              </div>
            </div>

            <div className="dashed-rule mt-3" />

            {/* Confirmed state */}
            {placed ? (
              <div className="relative pt-7 pb-2 text-center">
                <motion.div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 right-0 z-10 rounded-[6px] border-[3px] border-accent-ink/80 px-2.5 py-1 font-mono text-[11px] font-bold tracking-[0.16em] text-accent-ink/90 uppercase select-none"
                  initial={reduce ? false : { opacity: 0, scale: 1.5, rotate: -16 }}
                  animate={{ opacity: 1, scale: 1, rotate: -8 }}
                  transition={{ duration: 0.4, ease: EASE, delay: 0.15 }}
                >
                  <span className="block border border-accent-ink/60 px-1.5 py-0.5">Confirmed</span>
                  {stampDate ? <span className="mt-0.5 block text-center text-[8px] tracking-[0.14em]">{stampDate}</span> : null}
                </motion.div>

                <p className="eyebrow text-ink-muted">Order placed</p>
                <RollingNumber
                  value={orderNumber(placedOrder.externalId)}
                  ariaLabel={`Order number ${orderNumber(placedOrder.externalId)}`}
                  className="mt-2 font-mono text-[46px] font-bold tracking-[-0.05em] text-ink"
                />
                <p className="mt-1 font-script text-[38px] leading-none text-accent-ink">Thank you!</p>
                <p className="mx-auto mt-2 max-w-[26ch] text-[13px] leading-relaxed text-ink-muted">
                  Show this number at the counter. Your order is in the kitchen queue.
                </p>

                <div className="dashed-rule mt-5" />
                <div className="mt-3 flex items-baseline justify-between gap-4">
                  <span className="font-mono text-[11px] tracking-[0.08em] text-ink-muted uppercase">Total paid</span>
                  <RollingNumber
                    value={formatMoney(placedOrder.totalMinor, placedOrder.currency)}
                    className="font-mono text-[26px] font-bold tracking-[-0.04em] text-ink"
                  />
                </div>
                <Button
                  type="button"
                  variant="paperOutline"
                  size="md"
                  className="mt-5 h-12 w-full rounded-[6px] justify-between px-4"
                  onClick={onStartNext}
                >
                  <span>Start next order</span>
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Button>
              </div>
            ) : hasLines ? (
              <>
                <ul className="flex flex-col divide-y divide-ink-rule/60">
                  <AnimatePresence initial={false}>
                    {cart.lines.map((line) => (
                      <motion.li
                        key={line.id}
                        layout={!reduce}
                        initial={reduce ? false : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduce ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: 0.24, ease: EASE }}
                        className="flex items-start justify-between gap-3 py-2.5 first:pt-3"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-[12.5px] leading-snug font-bold tracking-[0.02em] uppercase">
                            <span className="text-accent-ink">{line.quantity}×</span> {line.name}
                          </p>
                          {line.options.length > 0 ? (
                            <p className="mt-1 font-mono text-[10.5px] leading-relaxed tracking-[0.05em] text-ink-muted uppercase">
                              {line.options.map((option) => option.name).join(" · ")}
                            </p>
                          ) : null}
                          {line.note ? (
                            <p className="mt-1 font-mono text-[10.5px] leading-relaxed tracking-[0.04em] text-accent-ink uppercase">
                              Note · {line.note}
                            </p>
                          ) : null}
                          {line.quantity > 1 ? (
                            <p className="mt-0.5 font-mono text-[10px] tracking-[0.05em] text-ink-muted uppercase">
                              {formatMoney(line.unitPriceMinor, cart.currency)} each
                            </p>
                          ) : null}
                        </div>
                        <p className="shrink-0 pt-0.5 font-mono text-[12.5px] font-bold tabular-nums">
                          {formatMoney(line.lineTotalMinor, cart.currency)}
                        </p>
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>

                <div className="dashed-rule mt-2" />

                <div className="mt-3 flex items-baseline justify-between gap-4">
                  <span className="font-mono text-[11px] tracking-[0.08em] text-ink-muted uppercase">
                    Subtotal · {cart.itemCount} {cart.itemCount === 1 ? "item" : "items"}
                  </span>
                  <span className="font-mono text-[12px] font-bold tabular-nums">
                    {formatMoney(cart.subtotalMinor, cart.currency)}
                  </span>
                </div>

                <div className="mt-3 flex items-end justify-between gap-4">
                  <div>
                    <p className="eyebrow text-ink-muted">Total</p>
                    <p className="mt-1 max-w-[18ch] font-mono text-[9.5px] leading-relaxed tracking-[0.06em] text-ink-muted uppercase">
                      Taxes included where listed.
                    </p>
                  </div>
                  <RollingNumber
                    value={totalText}
                    className="font-mono text-[36px] font-bold tracking-[-0.045em] text-ink"
                  />
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center px-2 py-7 text-center">
                <CanopyGlyph className="h-10 w-auto text-ink/15" />
                <p className="mt-4 font-mono text-[11px] font-bold tracking-[0.16em] uppercase">
                  Your slip is empty
                </p>
                <p className="mt-1.5 max-w-[28ch] text-[13px] leading-relaxed text-ink-muted">
                  Say or type your order. Items print here as you go, and the total keeps up.
                </p>
              </div>
            )}

            {/* Printed action */}
            {!placed && hasLines ? (
              <div className="mt-5">
                <button
                  type="button"
                  onClick={onConfirm}
                  disabled={!canConfirm || confirming}
                  className={cn(
                    "group flex h-12 w-full items-center justify-between rounded-[6px] bg-ink px-4 font-mono text-[11px] font-bold tracking-[0.16em] text-paper uppercase transition-[background-color,transform,opacity] duration-200 ease-[var(--ease-out)] hover:bg-[#262624] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink active:scale-[0.99] disabled:pointer-events-none disabled:bg-ink/12 disabled:text-ink/40",
                  )}
                >
                  <span className="flex items-center gap-2">
                    {confirming ? (
                      <span aria-hidden="true" className="spin-slow size-3.5 rounded-full border-2 border-paper/35 border-t-paper" />
                    ) : (
                      <Check aria-hidden="true" className="size-4" />
                    )}
                    {confirming ? "Placing order" : "Confirm order"}
                  </span>
                  <ArrowRight
                    aria-hidden="true"
                    className="size-4 transition-transform duration-300 ease-[var(--ease-out)] group-hover:translate-x-1"
                  />
                </button>
                <div className="mt-2.5 flex items-center justify-between gap-3">
                  <p className="font-mono text-[9px] tracking-[0.08em] text-ink-muted uppercase">
                    In-memory POS stub · no payment
                  </p>
                  <button
                    type="button"
                    onClick={onClear}
                    disabled={!canClear}
                    className="rounded-sm font-mono text-[9.5px] font-bold tracking-[0.12em] text-ink-muted uppercase underline decoration-ink/30 underline-offset-4 transition-colors hover:text-ink hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:pointer-events-none disabled:opacity-40"
                  >
                    Start over
                  </button>
                </div>
              </div>
            ) : null}

            {!placed && !hasLines ? (
              <div className="dashed-rule mt-5" />
            ) : null}

            {/* Receipt footer */}
            <div className="mt-5 flex flex-col items-center">
              <Barcode seed={barcodeSeed} className="h-9 w-full max-w-[280px] text-ink" />
              <p className="mt-1.5 font-mono text-[8.5px] tracking-[0.28em] text-ink-muted uppercase">
                {placed ? orderNumber(placedOrder.externalId).replace("#", "") : "Thela"} · {menuName}
              </p>
              <p className="mt-3 font-mono text-[8.5px] tracking-[0.16em] text-ink-muted uppercase">
                Open-source voice ordering · thela-tawny.vercel.app
              </p>
            </div>
          </div>
        </div>
        <TornTail className="-mt-px" />
      </div>
    </section>
  );
}
