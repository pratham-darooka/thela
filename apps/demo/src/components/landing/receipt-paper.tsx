import { ArrowRight } from "lucide-react";
import { Barcode, TornTail } from "@/components/kiosk/receipt-parts";
import type { ShowcaseReceipt } from "@/lib/showcase";
import { cn } from "@/lib/utils";

/** The printed order slip shown in the landing scene. It shares the kiosk slip visual language. */
export function ReceiptPaper({ receipt, className }: { receipt: ShowcaseReceipt; className?: string }) {
  return (
    <div className={cn("relative", className)}>
      <div className="paper-grain relative overflow-hidden rounded-t-[4px] text-ink">
        <div className="px-5 pt-6 pb-5 sm:px-6">
          <div className="text-center">
            <p className="font-mono text-[13px] font-bold tracking-[0.34em] uppercase">Thela</p>
            <p className="mt-1 font-mono text-[9px] tracking-[0.22em] text-ink-muted uppercase">Voice order slip</p>
          </div>

          <div className="dashed-rule mt-4" />

          <div className="mt-3 flex items-start justify-between gap-4 font-mono text-[10px] leading-[1.7] tracking-[0.07em] uppercase">
            <div className="min-w-0">
              <p className="truncate font-bold">{receipt.menuName}</p>
              <p className="text-ink-muted">Counter · Kiosk 01</p>
            </div>
            <div className="shrink-0 text-right text-ink-muted">
              <p className="font-bold text-ink">Order #001</p>
              <p>Printed live</p>
              <p>No chat window</p>
            </div>
          </div>

          <div className="dashed-rule mt-3" />

          <ul className="flex flex-col divide-y divide-ink-rule/60">
            {receipt.lines.map((line) => (
              <li key={line.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-3">
                <div className="min-w-0">
                  <p className="font-mono text-[12.5px] leading-snug font-bold tracking-[0.02em] uppercase">
                    <span className="text-accent-ink">{line.quantity}×</span> {line.name}
                  </p>
                  {line.options.length > 0 ? (
                    <p className="mt-1 font-mono text-[10.5px] leading-relaxed tracking-[0.05em] text-ink-muted uppercase">
                      {line.options.join(" · ")}
                    </p>
                  ) : null}
                  {line.note ? (
                    <p className="mt-1 font-mono text-[10.5px] leading-relaxed tracking-[0.04em] text-accent-ink uppercase">
                      Note · {line.note}
                    </p>
                  ) : null}
                  {line.unitText ? (
                    <p className="mt-0.5 font-mono text-[10px] tracking-[0.05em] text-ink-muted uppercase">
                      {line.unitText} each
                    </p>
                  ) : null}
                </div>
                <p className="shrink-0 pt-0.5 font-mono text-[12.5px] font-bold tabular-nums">
                  {line.lineTotalText}
                </p>
              </li>
            ))}
          </ul>

          <div className="dashed-rule mt-2" />

          <div className="mt-3 flex items-baseline justify-between gap-4">
            <span className="font-mono text-[11px] tracking-[0.08em] text-ink-muted uppercase">
              Subtotal · {receipt.itemCount} {receipt.itemCount === 1 ? "item" : "items"}
            </span>
            <span className="font-mono text-[12px] font-bold tabular-nums">{receipt.subtotalText}</span>
          </div>

          <div className="mt-3 flex items-end justify-between gap-4">
            <div>
              <p className="eyebrow text-ink-muted">Total</p>
              <p className="mt-1 max-w-[18ch] font-mono text-[9.5px] leading-relaxed tracking-[0.06em] text-ink-muted uppercase">
                Taxes included where listed.
              </p>
            </div>
            <span className="font-mono text-[36px] leading-none font-bold tracking-[-0.045em] text-ink tabular-nums">
              {receipt.totalText}
            </span>
          </div>

          <div className="dashed-rule mt-5" />

          <div className="mt-4 flex items-start gap-4">
            <p className="flex-1 font-display text-[20px] leading-[1.06] font-bold tracking-[-0.02em] uppercase">
              Say it once.
              <br />
              Watch it print.
            </p>
            <div className="w-[124px] shrink-0 border-l border-ink/25 pl-3">
              <p className="font-mono text-[8px] leading-[1.65] tracking-[0.07em] text-ink-muted uppercase">
                One pad. One slip. Zero API keys.
              </p>
              <span className="mt-2 flex items-center justify-between gap-2 bg-ink px-2.5 py-1.5 font-mono text-[8px] font-bold tracking-[0.09em] text-paper uppercase">
                Confirm order
                <ArrowRight aria-hidden="true" className="size-2.5" />
              </span>
            </div>
          </div>

          <div className="mt-5 flex flex-col items-center">
            <Barcode seed={`showcase-${receipt.menuName}-${receipt.itemCount}-${receipt.totalText}`} className="h-9 w-full max-w-[280px] text-ink" />
            <p className="mt-1.5 font-mono text-[8.5px] tracking-[0.28em] text-ink-muted uppercase">
              001 · {receipt.menuName}
            </p>
            <p className="mt-3 font-mono text-[8.5px] tracking-[0.16em] text-ink-muted uppercase">
              Open-source voice ordering · thela-tawny.vercel.app
            </p>
          </div>
        </div>
      </div>
      <TornTail className="-mt-px" />
    </div>
  );
}
