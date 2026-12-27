import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

const STEPS = [
  {
    index: "01",
    title: "Paste the menu",
    body: "Drop in plain text from a menu card, a delivery listing, or a notes app. Aliases, sizes, and add-ons come along.",
    format: "TXT · MD · PASTE",
  },
  {
    index: "02",
    title: "Drop a PDF",
    body: "Text PDFs are read page by page. A scanned PDF that has no text layer asks for page photos instead.",
    format: "PDF",
  },
  {
    index: "03",
    title: "Snap a photo",
    body: "A vision model reads dishes, variants, prices, and add-ons from a phone photo of the printed menu.",
    format: "PNG · JPG · WEBP",
  },
  {
    index: "04",
    title: "Validate and serve",
    body: "Core assigns ids, derives speech aliases, checks every price and rule, then switches the live kiosk to the new menu.",
    format: "THELA JSON · NO KEY",
  },
];

export function MenuSection() {
  return (
    <section id="menu" aria-labelledby="menu-heading" className="relative scroll-mt-16 border-t border-line bg-[#070707] py-24 sm:py-32">
      <div className="mx-auto w-full max-w-[1320px] px-5 sm:px-8">
        <div className="grid gap-6 lg:grid-cols-12 lg:items-end lg:gap-8">
          <div className="lg:col-span-8">
            <p className="eyebrow text-accent">{"// 03 · Any menu"}</p>
            <h2 id="menu-heading" className="display-xl mt-4 text-[clamp(2.3rem,5.3vw,4.6rem)] text-fg">
              Paste it. Snap it.
              <br />
              <span className="text-fg-subtle">Import it.</span>
            </h2>
          </div>
          <div className="lg:col-span-4 lg:justify-self-end">
            <p className="max-w-[36ch] text-[15px] leading-relaxed text-fg-muted">
              Menus are data. Thela reads text, PDFs, and photos into its own format. The model drafts. Core checks
              every rule before the menu goes live.
            </p>
            <p className="mt-3 font-mono text-[10px] font-bold tracking-[0.14em] text-fg-subtle uppercase">
              AI drafts · Core validates · JSON stays local
            </p>
          </div>
        </div>

        <ol className="mt-14 border-t border-line">
          {STEPS.map((step) => (
            <li
              key={step.index}
              className="group grid items-baseline gap-x-6 gap-y-2 border-b border-line py-8 transition-colors duration-300 hover:bg-white/[0.02] lg:grid-cols-[64px_minmax(0,1.15fr)_minmax(0,1fr)_auto] lg:py-10"
            >
              <span className="font-mono text-[11px] font-bold tracking-[0.12em] text-fg-subtle transition-colors group-hover:text-accent">
                {step.index}
              </span>
              <h3 className="display-xl text-[clamp(1.6rem,2.9vw,2.5rem)] text-fg transition-colors duration-300 group-hover:text-accent">
                {step.title}
              </h3>
              <p className="max-w-[46ch] text-[14.5px] leading-relaxed text-fg-muted">{step.body}</p>
              <span className="font-mono text-[10px] font-bold tracking-[0.14em] text-fg-subtle uppercase lg:justify-self-end">
                {step.format}
              </span>
            </li>
          ))}
        </ol>

        <div className="mt-8 flex items-center justify-between gap-4">
          <p className="font-mono text-[10px] font-bold tracking-[0.14em] text-fg-subtle uppercase">
            The Sadak Chaap menu is seed data. Bring your own.
          </p>
          <Link
            href="/kiosk"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-sm font-mono text-[10.5px] font-bold tracking-[0.13em] text-accent uppercase underline-offset-4 transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
          >
            Open the kiosk
            <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      </div>
    </section>
  );
}
