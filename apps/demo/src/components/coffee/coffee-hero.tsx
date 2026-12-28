import { Sieve } from "@lucasmarkes/hairline/react";
import { GithubIcon } from "@/components/icons";
import { REPO_URL } from "@/lib/site";

/**
 * The dark room. Quiet copy on the left, one pointer-reactive Hairline brewer on the right.
 * The headline, sentence, and both actions sit above the fold at 1280 x 800.
 */
export function CoffeeHero() {
  return (
    <section aria-labelledby="hero-title" className="relative">
      <div className="mx-auto grid w-full max-w-[1320px] items-center gap-10 px-5 pt-8 pb-16 sm:px-8 sm:pt-12 lg:min-h-[calc(100svh-80px)] lg:grid-cols-12 lg:content-center lg:gap-8 lg:pt-8 lg:pb-12">
        <div className="min-w-0 lg:col-span-8">
          <h1
            id="hero-title"
            className="font-display text-[clamp(3.5rem,7.6vw,7rem)] leading-[0.93] font-medium tracking-[-0.038em] text-balance text-ivory"
          >
            Coffee, ordered out loud.
          </h1>
          <p className="mt-6 max-w-[34ch] text-[17px] leading-[1.6] text-ivory-muted sm:mt-7 sm:text-[19px]">
            A small coffee counter. Speak or tap, and the slip prints.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-4 sm:mt-9">
            <a
              href="#order"
              className="inline-flex h-12 items-center justify-center rounded-[6px] bg-ivory px-6 text-[15px] font-medium text-walnut transition-[background-color,transform] duration-200 ease-[var(--ease-out)] hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass active:scale-[0.99]"
            >
              Order at the counter
            </a>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 text-[14.5px] font-medium text-ivory underline decoration-ivory-line-strong decoration-1 underline-offset-[6px] transition-colors duration-150 hover:text-brass hover:decoration-brass focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass"
            >
              <GithubIcon className="size-4" />
              View source on GitHub
            </a>
          </div>
        </div>

        <div className="min-w-0 lg:col-span-4">
          <figure className="m-0">
            <div className="relative overflow-hidden rounded-[10px] border border-ivory-line bg-walnut-deep">
              <Sieve
                intensity={0.72}
                theme="dark"
                play={false}
                label="A brewer drawn in isometric hairlines. Moving the pointer through the stack lifts one ring clear."
                className="brewer-figure -my-[5%] w-[126%] max-w-none -translate-x-[13%]"
              />
            </div>
            <figcaption className="mt-3 px-1 text-[12px] leading-relaxed text-ivory-muted">
              The brewer, in hairlines. Move through the stack to lift a ring.
            </figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
