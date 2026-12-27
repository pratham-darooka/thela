import type { CSSProperties } from "react";
import { CanopyGlyph } from "@/components/brand";

const PHRASES = [
  "Say it once.",
  "Watch the order build.",
  "One pad. One slip.",
  "No chat window.",
  "Any menu imports.",
  "MIT licensed.",
];

/** Endless statement strip. The track holds two identical halves for a seamless loop. */
export function TickerBand() {
  const half = [...PHRASES, ...PHRASES];
  return (
    <div
      aria-hidden="true"
      className="marquee-paused relative overflow-hidden border-y border-line bg-[#070707] py-5 select-none"
    >
      <div className="marquee-track items-center" style={{ "--marquee-duration": "46s" } as CSSProperties}>
        {[0, 1].map((copy) => (
          <div key={copy} className="flex shrink-0 items-center">
            {half.map((phrase, index) => (
              <span
                key={`${copy}-${index}`}
                className="flex shrink-0 items-center gap-10 pr-10 font-display text-[clamp(1.7rem,3.2vw,2.75rem)] leading-none font-bold tracking-[-0.02em] text-fg uppercase"
              >
                {phrase}
                <CanopyGlyph className="h-5 w-auto text-accent" />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
