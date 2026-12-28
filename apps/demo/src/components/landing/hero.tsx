import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { GithubIcon } from "@/components/icons";
import { FadeIn, Reveal } from "@/components/motion/reveal";
import { CartScene } from "@/components/three/cart-scene";
import { Button } from "@/components/ui/button";
import { REPO_URL } from "@/lib/site";

const FACTS = ["Local router · ready", "0 API keys needed", "26 local evals", "192 tests", "MIT licensed"];

export function Hero() {
  return (
    <section aria-label="Thela introduction" className="stage-light grain relative overflow-hidden">
      <div className="relative z-10 mx-auto flex min-h-[100svh] w-full max-w-[1320px] flex-col px-5 pt-24 pb-6 sm:px-8 sm:pt-28">
        <div className="grid flex-1 content-center gap-x-8 gap-y-6 lg:grid-cols-12">
          <div className="relative z-20 lg:col-span-12">
            <p className="eyebrow flex items-center gap-2.5 text-fg-muted">
              <span aria-hidden="true" className="live-dot size-1.5 rounded-full bg-marigold" />
              {"// Open-source voice ordering"}
            </p>
            <h1 className="display-xl mt-6 text-[clamp(2.8rem,7.6vw,7.25rem)] text-fg">
              <Reveal>Say it once.</Reveal>
              <Reveal delay={0.09}>
                <span className="flex flex-wrap items-baseline gap-x-5 gap-y-0">
                  <span>Watch the order</span>
                  <span className="font-script text-[1.24em] leading-[0.55] font-normal tracking-normal text-accent normal-case">
                    build.
                  </span>
                </span>
              </Reveal>
            </h1>
          </div>

          <div className="relative z-20 lg:col-span-6 lg:row-start-2 lg:pt-4">
            <FadeIn delay={0.3}>
              <p className="max-w-[44ch] text-[17px] leading-[1.6] text-fg-muted sm:text-[18px]">
                One order pad. One live order slip. Type or speak the whole order, then correct it in place.{" "}
                <span className="text-fg">No chat window. No API keys needed.</span>
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Button asChild variant="primary" size="lg">
                  <a href="#kiosk">
                    Try the live kiosk
                    <ArrowRight aria-hidden="true" className="size-4" />
                  </a>
                </Button>
                <Button asChild variant="secondary" size="lg">
                  <a href={REPO_URL} target="_blank" rel="noreferrer">
                    <GithubIcon className="size-4" />
                    Read the source
                  </a>
                </Button>
              </div>
            </FadeIn>
          </div>

          <div className="relative lg:col-span-6 lg:col-start-7 lg:row-start-2 lg:-mt-16">
            <div
              aria-hidden="true"
              className="absolute inset-x-[16%] bottom-[7%] h-[15%] rounded-[100%] bg-black/70 blur-2xl"
            />
            <FadeIn delay={0.18} y={24}>
              <CartScene className="mx-auto h-[320px] w-full max-w-[400px] sm:h-[420px] sm:max-w-[470px] lg:h-[460px] lg:max-w-[540px]" />
            </FadeIn>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-2.5 border-t border-line pt-4">
          <ul aria-label="Thela facts" className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {FACTS.map((fact, index) => (
              <li
                key={fact}
                className="inline-flex items-center gap-2 font-mono text-[10px] font-bold tracking-[0.14em] text-fg-muted uppercase"
              >
                {index === 0 ? <span aria-hidden="true" className="live-dot size-1.5 rounded-full bg-marigold" /> : null}
                {fact}
              </li>
            ))}
          </ul>
          <Link
            href="#kiosk"
            className="hidden font-mono text-[10px] font-bold tracking-[0.14em] text-fg-subtle uppercase underline-offset-4 transition-colors hover:text-fg hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)] lg:inline"
          >
            Scroll to order ↓
          </Link>
        </div>
      </div>
    </section>
  );
}
