"use client";

import { motion, useScroll, useTransform } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { TornTail } from "@/components/kiosk/receipt-parts";
import type { ShowcaseReceipt } from "@/lib/showcase";
import { ReceiptPaper } from "./receipt-paper";

const NOTES = [
  {
    index: "01",
    title: "Corrections work in the pad",
    body: "Make it one. Remove the lassi. The slip reprints and the total keeps up.",
  },
  {
    index: "02",
    title: "Clarifications sit under the field",
    body: "Partial words never flash errors. A prompt waits for a quiet beat.",
  },
  {
    index: "03",
    title: "Confirm stamps the slip",
    body: "One tap places the order, clears the pad, and rolls the counter number.",
  },
];

function CopyColumn() {
  return (
    <div className="max-w-[30rem]">
      <p className="eyebrow text-accent">{"// 02 · The slip"}</p>
      <h2 className="display-xl mt-4 text-[clamp(2.4rem,4.8vw,4.25rem)] text-fg">
        It prints as
        <br />
        you <span className="font-script text-[1.22em] leading-[0.6] font-normal tracking-normal text-accent normal-case">speak.</span>
      </h2>
      <p className="mt-5 max-w-[42ch] text-[15px] leading-relaxed text-fg-muted sm:text-base">
        The order does not live in a chat log. It lives on a slip. Every line, option, and rupee prints as the guest
        talks, and the total rolls up to match.
      </p>
      <ul className="mt-8 border-t border-line">
        {NOTES.map((note) => (
          <li key={note.index} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-3 border-b border-line py-4">
            <span className="font-mono text-[10px] font-bold tracking-[0.1em] text-accent">{note.index}</span>
            <div>
              <p className="font-mono text-[11px] font-bold tracking-[0.12em] text-fg uppercase">{note.title}</p>
              <p className="mt-1 text-[13.5px] leading-relaxed text-fg-muted">{note.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PrinterHead() {
  return (
    <div className="relative z-20">
      <div className="relative h-[56px] w-full rounded-[16px] border border-white/12 bg-gradient-to-b from-[#292925] via-[#1a1a18] to-[#111110] shadow-[0_22px_50px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.16)]">
        <div className="absolute top-1/2 left-4 flex -translate-y-1/2 items-center gap-2">
          <span className="live-dot size-1.5 rounded-full bg-marigold" />
          <span className="font-mono text-[8.5px] font-bold tracking-[0.18em] text-white/50 uppercase">Thela</span>
        </div>
        <div className="absolute top-1/2 right-4 flex -translate-y-1/2 items-center gap-1.5">
          {[0, 1, 2].map((dot) => (
            <span key={dot} className="size-1 rounded-full bg-white/15" />
          ))}
          <span className="ml-1 font-mono text-[8px] tracking-[0.16em] text-white/35 uppercase">Thermal 01</span>
        </div>
      </div>
      <div className="absolute inset-x-[7%] -bottom-[6px] h-[12px] rounded-full bg-[#050505] shadow-[inset_0_3px_4px_rgba(0,0,0,0.95),0_1px_0_rgba(255,255,255,0.16)]" />
    </div>
  );
}

/**
 * Sticky receipt-printer scene. On large screens the section pins while scroll feeds the
 * paper out of the printer. On phones, reduced motion, and static rendering, the slip prints in full.
 */
export function SlipSection({ receipt }: { receipt: ShowcaseReceipt }) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const [paperHeight, setPaperHeight] = useState(680);
  // Hydration-safe reduced-motion check: the server snapshot is false, so markup matches,
  // then a reduced-motion client shows the slip fully printed instead of scroll-fed.
  const reduce = useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia("(prefers-reduced-motion: reduce)");
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );

  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ["start start", "end end"] });
  const clipHeight = useTransform(scrollYProgress, [0.04, 0.84], [0, paperHeight]);

  useEffect(() => {
    const node = paperRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setPaperHeight(Math.ceil(entry.contentRect.height));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      id="slip"
      ref={sectionRef}
      aria-label="The slip prints as you speak"
      className="relative scroll-mt-16 border-t border-line bg-[#070707]"
    >
      {/* Desktop: pinned counter scene with scroll-fed printing */}
      <div className="hidden lg:block lg:h-[250vh]">
        <div className="counter-light grain sticky top-0 flex h-[100svh] items-center overflow-hidden">
          <div className="relative z-10 mx-auto grid w-full max-w-[1320px] grid-cols-12 items-center gap-10 px-8">
            <div className="col-span-5">
              <CopyColumn />
            </div>
            <div className="col-span-7 flex justify-center">
              <div className="relative w-[352px]">
                <PrinterHead />
                <motion.div
                  className="relative z-10 -mt-[4px] overflow-hidden rounded-b-[2px]"
                  style={reduce ? undefined : { height: clipHeight }}
                >
                  <div ref={paperRef}>
                    <ReceiptPaper receipt={receipt} />
                  </div>
                  <TornTail className="pointer-events-none absolute inset-x-0 bottom-0 z-10" />
                </motion.div>
              </div>
            </div>
          </div>
          <p className="pointer-events-none absolute right-8 bottom-6 z-10 font-mono text-[10px] font-bold tracking-[0.16em] text-fg-subtle uppercase">
            Scroll to print ↓
          </p>
        </div>
      </div>

      {/* Mobile and no-JS fallback: the same scene, fully printed */}
      <div className="counter-light relative lg:hidden">
        <div className="relative z-10 mx-auto flex max-w-[560px] flex-col items-center gap-10 px-5 py-20 sm:px-8">
          <CopyColumn />
          <div className="relative w-full max-w-[352px]">
            <PrinterHead />
            <div className="relative z-10 -mt-[4px] overflow-hidden rounded-b-[2px]">
              <ReceiptPaper receipt={receipt} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
