import { cn } from "@/lib/utils";

/**
 * Space Mono has no rupee glyph, so the fallback symbol sits high and small.
 * Draw the currency mark in Hanken Grotesk and keep every digit in Space Mono.
 */
export function Price({ value, className }: { value: string; className?: string }) {
  const match = /^(\+?)([₹$€£¥])([\d,.-]+)$/.exec(value.trim());
  if (!match) return <span className={cn("font-mono tabular-nums", className)}>{value}</span>;
  return (
    <span className={cn("inline-flex items-baseline whitespace-nowrap tabular-nums", className)}>
      {match[1] ? <span className="font-mono">{match[1]}</span> : null}
      <span className="font-sans">{match[2]}</span>
      <span className="ml-[0.06em] font-mono">{match[3]}</span>
    </span>
  );
}
