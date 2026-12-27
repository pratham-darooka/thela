"use client";

import { useInView, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { RollingNumber } from "@/components/motion/rolling-number";

/**
 * A proof number that rolls from zeros when it scrolls into view.
 * The server renders the final value, so the page reads correctly without JavaScript.
 */
export function StatCounter({ value, className }: { value: string; className?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const reduce = useReducedMotion();
  const inView = useInView(ref, { once: true, margin: "-12% 0px" });
  const zeros = useMemo(() => value.replace(/\d/g, "0"), [value]);
  const [display, setDisplay] = useState(value);

  // Arm at zero after hydration so the first appearance in the viewport rolls up.
  useEffect(() => {
    if (reduce) return;
    const frame = window.requestAnimationFrame(() => setDisplay(zeros));
    return () => window.cancelAnimationFrame(frame);
  }, [reduce, zeros]);

  useEffect(() => {
    if (!inView || reduce) return;
    const timer = window.setTimeout(() => setDisplay(value), 220);
    return () => window.clearTimeout(timer);
  }, [inView, reduce, value]);

  return (
    <span ref={ref} className={className}>
      <RollingNumber value={display} ariaLabel={value} />
    </span>
  );
}
