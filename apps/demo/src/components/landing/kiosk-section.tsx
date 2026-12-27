import { Kiosk } from "@/components/kiosk";
import type { MenuSummary, ProviderStatus } from "@/lib/types";
import type { Menu } from "@thela/core";

/** Section 01 of the landing: the real kiosk, fully interactive, in embedded mode. */
export function KioskSection({
  initialMenu,
  initialMenus,
  providers,
}: {
  initialMenu: Menu;
  initialMenus: MenuSummary[];
  providers: ProviderStatus;
}) {
  return (
    <section id="kiosk" aria-labelledby="kiosk-heading" className="relative scroll-mt-16 bg-[#070707] py-24 sm:py-32">
      <div className="mx-auto w-full max-w-[1320px] px-5 sm:px-8">
        <div className="grid gap-6 lg:grid-cols-12 lg:items-end lg:gap-8">
          <div className="lg:col-span-8">
            <p className="eyebrow text-accent">{"// 01 · The pad"}</p>
            <h2 id="kiosk-heading" className="display-xl mt-4 text-[clamp(2.3rem,5.2vw,4.5rem)] text-fg">
              <span className="block">One pad. One slip.</span>
              <span className="block text-fg-subtle">No chat.</span>
            </h2>
          </div>
          <p className="max-w-[38ch] text-[15px] leading-relaxed text-fg-muted lg:col-span-4 lg:justify-self-end">
            Speak or type the whole order. Correct it in the same field. Every change prints on the slip and reprices
            the bill.
          </p>
        </div>

        <div className="mt-11 sm:mt-14">
          <Kiosk initialMenu={initialMenu} initialMenus={initialMenus} providers={providers} embedded />
        </div>
      </div>
    </section>
  );
}
