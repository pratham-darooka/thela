"use client";

import { useEffect, useRef, type RefObject } from "react";
import { cn } from "@/lib/utils";

/** Relative bar heights that echo the five-bar canopy in the Thela mark. */
const IDLE = [0.34, 0.58, 0.86, 0.66, 0.4];

/**
 * The canopy as a live voice meter. It reads a shared ref each frame, so the voice
 * activity loop never triggers React renders while listening.
 */
export function CanopyMeter({
  active,
  levelRef,
  className,
}: {
  active: boolean;
  levelRef: RefObject<number>;
  className?: string;
}) {
  const barsRef = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    const bars = barsRef.current;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!active || reduce) {
      bars.forEach((bar, index) => {
        if (!bar) return;
        bar.style.transform = `scaleY(${IDLE[index] ?? 0.5})`;
        bar.style.opacity = active ? "1" : "0.55";
      });
      return;
    }

    let frame = 0;
    const tick = (now: number) => {
      const level = Math.min(1, Math.max(0.1, (levelRef.current ?? 0) * 8.5));
      bars.forEach((bar, index) => {
        if (!bar) return;
        const base = IDLE[index] ?? 0.5;
        const wobble = 0.5 + 0.5 * Math.abs(Math.sin(now / (240 + index * 80) + index * 1.7));
        const scale = Math.min(1, Math.max(0.2, base * 0.45 + level * wobble));
        bar.style.transform = `scaleY(${scale.toFixed(3)})`;
        bar.style.opacity = "1";
      });
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [active, levelRef]);

  return (
    <span aria-hidden="true" className={cn("inline-flex h-5 items-end gap-[3px]", className)}>
      {IDLE.map((height, index) => (
        <span
          key={index}
          ref={(node) => {
            barsRef.current[index] = node;
          }}
          className="block h-full w-[5px] origin-bottom rounded-full bg-marigold transition-opacity duration-300"
          style={{ transform: `scaleY(${height})`, opacity: 0.55 }}
        />
      ))}
    </span>
  );
}
