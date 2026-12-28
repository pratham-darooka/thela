"use client";

import { animate, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const EASE = [0.16, 1, 0.3, 1] as const;
const CELL = "flex h-[1em] items-center justify-center leading-none";
/** Three full cycles of digits. One extra cycle lets a roll finish, then the strip resets invisibly. */
const STRIP = Array.from({ length: 30 }, (_, index) => index % 10);

/**
 * One odometer column. When the digit changes it rolls forward to the new value,
 * using the shortest forward path (9 to 0 takes one step, not nine).
 * The roll is driven imperatively, so typing and price updates never re-render per frame.
 */
function RollingDigit({ digit, delayMs }: { digit: number; delayMs: number }) {
  const reduce = useReducedMotion();
  const stripRef = useRef<HTMLSpanElement | null>(null);
  /** First-paint position. It is also the static React style, so re-renders never fight the animation. */
  const [initialPosition] = useState(digit);
  /** Absolute index in STRIP that the strip currently shows. position % 10 is the shown digit. */
  const positionRef = useRef(initialPosition);
  const digitRef = useRef(digit);
  const controlsRef = useRef<ReturnType<typeof animate> | null>(null);

  useEffect(() => {
    if (digit === digitRef.current) return;
    const strip = stripRef.current;
    const previousDigit = digitRef.current;
    digitRef.current = digit;
    if (!strip) return;
    if (reduce) {
      // Reduced motion: jump straight to the new digit, with no roll.
      positionRef.current = digit;
      strip.style.transform = `translateY(-${digit}em)`;
      return;
    }

    controlsRef.current?.stop();
    let start = positionRef.current;
    // If a previous roll was interrupted midway, restart from the nearest cell for the old digit.
    if (start % 10 !== previousDigit) start = previousDigit + (start >= 10 ? 10 : 0);
    const steps = (digit - previousDigit + 10) % 10;
    if (steps === 0) {
      positionRef.current = start;
      strip.style.transform = `translateY(-${start}em)`;
      return;
    }
    const target = start + steps;
    const controls = animate(
      strip,
      { y: [`-${start}em`, `-${target}em`] },
      { duration: 0.68, ease: EASE, delay: delayMs / 1000 },
    );
    controlsRef.current = controls;
    controls
      .then(() => {
        if (controlsRef.current !== controls) return;
        const settled = target >= 20 ? target - 20 : target;
        positionRef.current = settled;
        strip.style.transform = `translateY(-${settled}em)`;
      })
      .catch(() => undefined);
    return () => {
      controls.stop();
    };
  }, [digit, reduce, delayMs]);

  return (
    <span className="inline-flex h-[1em] w-[1ch] justify-center overflow-hidden align-baseline">
      <span
        ref={stripRef}
        className="flex flex-col will-change-transform"
        style={{ transform: `translateY(-${initialPosition}em)` }}
      >
        {STRIP.map((cell, index) => (
          <span key={index} className={CELL}>
            {cell}
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * A number whose digits roll like a counter. Non-digit characters stay put.
 * Pass a formatted string such as "₹1,505" or "001".
 */
export function RollingNumber({
  value,
  className,
  ariaLabel,
}: {
  value: string;
  className?: string;
  ariaLabel?: string;
}) {
  const chars = Array.from(value);
  const digitIndexes = chars.map((char, index) => (/\d/.test(char) ? index : -1)).filter((index) => index >= 0);
  const lastDigitIndex = digitIndexes[digitIndexes.length - 1] ?? -1;

  return (
    <span className={cn("inline-flex leading-none tabular-nums", className)}>
      <span className="sr-only">{ariaLabel ?? value}</span>
      <span aria-hidden="true" className="inline-flex items-baseline leading-none tabular-nums">
        {chars.map((char, index) => {
          if (!/\d/.test(char)) {
            const currency = /[₹$€£¥]/.test(char);
            return (
              <span
                key={index}
                className={cn(
                  "inline-flex h-[1em] items-center whitespace-pre align-baseline leading-none",
                  currency && "pr-[0.05em] font-sans text-[0.84em] font-semibold",
                )}
              >
                {char === " " ? "\u00a0" : char}
              </span>
            );
          }
          const fromRight = lastDigitIndex - index;
          return <RollingDigit key={index} digit={Number(char)} delayMs={fromRight * 45} />;
        })}
      </span>
    </span>
  );
}
