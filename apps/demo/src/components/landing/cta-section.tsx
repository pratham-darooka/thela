import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { GithubIcon } from "@/components/icons";
import { TornTail, TornTop } from "@/components/kiosk/receipt-parts";
import { FadeIn, Reveal } from "@/components/motion/reveal";

import { Button } from "@/components/ui/button";
import { REPO_URL } from "@/lib/site";
import { CopyCommand } from "./copy-command";

const COMMANDS = [
  "git clone https://github.com/pratham-darooka/thela.git",
  "cd thela && npm install",
  "npm run dev",
];
const SNIPPET = COMMANDS.join("\n");

export function CtaSection() {
  return (
    <section id="start" aria-labelledby="start-heading" className="relative bg-paper text-ink">
      <div className="absolute inset-x-0 -top-3 h-3">
        <TornTop fill="#f2f0ea" className="h-3" />
      </div>

      <div className="relative mx-auto w-full max-w-[1320px] px-5 pt-24 pb-20 sm:px-8 sm:pt-32 sm:pb-24">
        <div className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-10">
          <div className="lg:col-span-7">
            <p className="eyebrow text-accent-ink">{"// 05 · Your turn"}</p>
            <h2
              id="start-heading"
              className="display-xl mt-5 text-[clamp(2.6rem,6.4vw,6rem)] text-ink"
            >
              <Reveal>The counter</Reveal>
              <Reveal delay={0.08}>
                is <span className="font-script text-[1.24em] leading-[0.55] font-normal tracking-normal text-accent-ink normal-case">open.</span>
              </Reveal>
            </h2>
            <p className="mt-6 max-w-[48ch] text-[16px] leading-relaxed text-ink-muted sm:text-[17px]">
              Order from the live kiosk, read the source, or run the whole stack on your laptop without a single API
              key. Bring a real menu when you are ready.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild variant="paper" size="lg">
                <Link href="/kiosk">
                  Open the live kiosk
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
              </Button>
              <Button asChild variant="paperOutline" size="lg">
                <a href={REPO_URL} target="_blank" rel="noreferrer">
                  <GithubIcon className="size-4" />
                  Read the source
                </a>
              </Button>
            </div>
            <p className="mt-10 font-script text-[clamp(2rem,3.4vw,2.9rem)] leading-none text-accent-ink">
              See you at the counter.
            </p>
          </div>

          <FadeIn delay={0.15} className="min-w-0 lg:col-span-5">
            <div className="overflow-hidden rounded-[22px] border border-ink/10 bg-[#0c0c0b] text-paper shadow-[0_30px_80px_rgba(17,17,17,0.22)]">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" className="flex gap-1.5">
                    <span className="size-2 rounded-full bg-white/20" />
                    <span className="size-2 rounded-full bg-white/20" />
                    <span className="size-2 rounded-full bg-marigold/80" />
                  </span>
                  <span className="font-mono text-[9.5px] font-bold tracking-[0.16em] text-white/50 uppercase">
                    {"// Run locally · Node 22+"}
                  </span>
                </div>
                <CopyCommand text={SNIPPET} />
              </div>
              <div
                role="region"
                aria-label="Install commands"
                tabIndex={0}
                className="overflow-x-auto px-5 py-6 font-mono text-[12px] leading-[2.1] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-marigold sm:text-[13px]"
              >
                <pre className="m-0 font-[inherit] whitespace-pre">
                  {COMMANDS.map((command, index) => (
                    <div key={command} className="whitespace-pre">
                      <span className="mr-2 text-marigold select-none">$</span>
                      <span className={index === 1 ? "text-white" : "text-white/85"}>{command}</span>
                    </div>
                  ))}
                </pre>
              </div>
              <div className="border-t border-white/10 px-5 py-4 font-mono text-[10px] leading-relaxed tracking-[0.06em] text-white/45 uppercase">
                Opens on localhost:3000 · no keys required · MIT
              </div>
            </div>
          </FadeIn>
        </div>
      </div>

      <TornTail className="-mt-px" />
    </section>
  );
}
