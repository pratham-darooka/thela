import type { Metadata } from "next";
import { CoffeeCounter } from "@/components/coffee/coffee-counter";
import { SiteHeader } from "@/components/coffee/site-header";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "The coffee counter",
  description: "The full-screen Thela Coffee counter. Choose a drink, speak or type, and confirm at the slip.",
};

export default async function KioskPage() {
  const runtime = await getRuntime();
  return (
    <div className="counter-light min-h-dvh bg-limestone text-espresso">
      <div className="bg-walnut text-ivory">
        <SiteHeader kiosk />
      </div>
      <main className="mx-auto w-full max-w-[1320px] px-5 py-8 sm:px-8 sm:py-10">
        <div className="mb-8 sm:mb-10">
          <h1 className="font-display text-[clamp(2.3rem,4vw,3.5rem)] leading-[0.98] font-medium tracking-[-0.03em]">
            Thela Coffee
          </h1>
          <p className="mt-2.5 max-w-[42ch] text-[14.5px] leading-relaxed text-espresso-muted">
            Say or choose your order. The slip prints as you go.
          </p>
        </div>
        <CoffeeCounter menu={runtime.menu} providers={runtime.providers} />
      </main>
    </div>
  );
}
