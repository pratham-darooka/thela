import { cn } from "@/lib/utils";

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function makeRandom(seed: number): () => number {
  let value = seed || 1;
  return () => {
    value += 0x6d2b79f5;
    let next = value;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

/** Decorative barcode. The bar pattern is deterministic for a given seed. */
export function Barcode({ seed, className }: { seed: string; className?: string }) {
  const random = makeRandom(hashSeed(seed));
  const bars: Array<{ x: number; w: number }> = [];
  let x = 0;
  for (let index = 0; index < 44; index += 1) {
    const width = random() > 0.72 ? 3 : random() > 0.4 ? 2 : 1;
    const gap = random() > 0.55 ? 2 : 1;
    bars.push({ x, w: width });
    x += width + gap;
  }
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox={`0 0 ${x} 40`}
      preserveAspectRatio="none"
      className={className}
    >
      {bars.map((bar, index) => (
        <rect key={index} x={bar.x} y="0" width={bar.w} height="40" fill="currentColor" />
      ))}
    </svg>
  );
}

const TEAR_PATH = "M0 0h120v3l-6 4-7-2-6 3-7-3-6 2-7-4-6 3-7-1-6 4-7-2-6 2-7-4-6 3-7-1-6 4-7-2-6 2-7-3-6 3-7-2-6 1-7-3z";

/** Torn paper edge below a paper surface. */
export function TornTail({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 120 8"
      preserveAspectRatio="none"
      className={cn("block h-2 w-full text-paper", className)}
    >
      <path fill="currentColor" d={TEAR_PATH} />
    </svg>
  );
}

/** Torn paper edge above a paper surface. The teeth point up into the previous section. */
export function TornTop({ className, fill = "currentColor" }: { className?: string; fill?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 120 8"
      preserveAspectRatio="none"
      className={cn("block h-3 w-full", className)}
    >
      <path fill={fill} d="M0 8h120V4l-6-4-7 3-6-2-7 3-6-4-7 2-6-3-7 4-6-2-7 3-6-4-7 3-6-1-7 3-6-4-7 3-6-2-7 3-6-3-7 2-6-2-7 3z" />
    </svg>
  );
}
