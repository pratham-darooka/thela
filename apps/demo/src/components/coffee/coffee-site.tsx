import type { Menu } from "@thela/core";
import type { ProviderStatus } from "@/lib/types";
import { CoffeeCounter } from "./coffee-counter";
import { CoffeeHero } from "./coffee-hero";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

/** The public page: dark room, lit stone counter, dark closing band. */
export function CoffeeSite({ menu, providers }: { menu: Menu; providers: ProviderStatus }) {
  return (
    <div className="min-h-dvh bg-walnut text-ivory">
      <a
        href="#order"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-[6px] focus:bg-ivory focus:px-4 focus:py-2 focus:text-[13px] focus:font-medium focus:text-walnut focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
      >
        Skip to the counter
      </a>
      <SiteHeader />
      <main id="main">
        <CoffeeHero />
        <section
          id="order"
          aria-labelledby="counter-title"
          className="counter-light relative rounded-t-[28px] bg-limestone pb-16 sm:pb-20"
        >
          <div className="mx-auto w-full max-w-[1320px] px-5 pt-12 sm:px-8 sm:pt-16">
            <div className="mb-9 grid gap-4 sm:mb-11 sm:grid-cols-12 sm:items-end">
              <div className="min-w-0 sm:col-span-7">
                <h2
                  id="counter-title"
                  className="font-display text-[clamp(2.4rem,4.2vw,3.75rem)] leading-[0.98] font-medium tracking-[-0.03em] text-espresso"
                >
                  At the counter
                </h2>
              </div>
              <p className="max-w-[40ch] text-[14.5px] leading-relaxed text-espresso-muted sm:col-span-5 sm:justify-self-end">
                Five drinks, made to order. Pick one below, or just say what you feel like. Every change writes
                into the same slip.
              </p>
            </div>
            <CoffeeCounter menu={menu} providers={providers} />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
