import type { Menu } from "@thela/core";
import { MotionConfig } from "motion/react";
import type { ShowcaseReceipt } from "@/lib/showcase";
import type { MenuSummary, ProviderStatus } from "@/lib/types";
import { CtaSection } from "./cta-section";
import { Hero } from "./hero";
import { KioskSection } from "./kiosk-section";
import { MenuSection } from "./menu-section";
import { ProofSection } from "./proof-section";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { SlipSection } from "./slip-section";
import { TickerBand } from "./ticker-band";

export function Landing({
  initialMenu,
  initialMenus,
  providers,
  receipt,
}: {
  initialMenu: Menu;
  initialMenus: MenuSummary[];
  providers: ProviderStatus;
  receipt: ShowcaseReceipt;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <a
        href="#main"
        className="sr-only rounded-full bg-marigold px-4 py-2 font-mono text-xs font-bold text-on-marigold uppercase focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <Hero />
        <TickerBand />
        <KioskSection initialMenu={initialMenu} initialMenus={initialMenus} providers={providers} />
        <SlipSection receipt={receipt} />
        <MenuSection />
        <ProofSection />
        <CtaSection />
      </main>
      <SiteFooter />
    </MotionConfig>
  );
}
