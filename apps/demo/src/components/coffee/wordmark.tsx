import { cn } from "@/lib/utils";

/** Flat editorial wordmark. No icon, no badge. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-baseline gap-2 text-current", className)}>
      <span className="font-display text-[1.7rem] leading-none font-medium tracking-[-0.025em]">Thela</span>
      <span className="font-sans text-[12px] leading-none font-medium tracking-[0.01em] opacity-60">Coffee</span>
    </span>
  );
}
