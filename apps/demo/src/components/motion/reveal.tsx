"use client";

import { motion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * Masked line reveal. The visible outer box is what the viewport observer watches.
 * The inner line rises from behind its own clip edge, because a clipped element
 * would never register as visible to an IntersectionObserver.
 *
 * Reduced motion is handled by the surrounding MotionConfig, so the server and client
 * always render the same markup.
 */
export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.span
      className={cn("block overflow-hidden pb-[0.08em]", className)}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, margin: "-6% 0px -6% 0px" }}
    >
      <motion.span
        className="block will-change-transform"
        variants={{ hidden: { y: "110%" }, visible: { y: "0%" } }}
        transition={{ duration: 0.85, ease: EASE, delay }}
      >
        {children}
      </motion.span>
    </motion.span>
  );
}

/** Quiet rise for ledes, controls, and cards. */
export function FadeIn({
  children,
  delay = 0,
  y = 18,
  className,
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-6% 0px -6% 0px" }}
      transition={{ duration: 0.7, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/** Staggered lines for short statements. Each line rises from its own mask. */
export function WordReveal({
  lines,
  className,
  lineClassName,
  delay = 0,
}: {
  lines: string[];
  className?: string;
  lineClassName?: string;
  delay?: number;
}) {
  return (
    <span className={className}>
      {lines.map((line, lineIndex) => (
        <Reveal key={`${line}-${lineIndex}`} delay={delay + lineIndex * 0.08} className={lineClassName}>
          {line}
        </Reveal>
      ))}
    </span>
  );
}
