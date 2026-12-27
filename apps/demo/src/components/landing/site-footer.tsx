import Link from "next/link";
import { ThelaMark, ThelaWordmark } from "@/components/brand";
import { GithubIcon } from "@/components/icons";
import { PROVIDERS, REPO_URL } from "@/lib/site";

const COLUMNS: Array<{ title: string; links: Array<{ label: string; href: string; external?: boolean }> }> = [
  {
    title: "Product",
    links: [
      { label: "Live kiosk", href: "/kiosk" },
      { label: "The pad", href: "/#kiosk" },
      { label: "The slip", href: "/#slip" },
      { label: "Any menu", href: "/#menu" },
      { label: "The proof", href: "/#proof" },
    ],
  },
  {
    title: "Source",
    links: [
      { label: "GitHub", href: REPO_URL, external: true },
      { label: "Quick start", href: `${REPO_URL}/blob/main/docs/quickstart.md`, external: true },
      { label: "Architecture", href: `${REPO_URL}/blob/main/docs/architecture.md`, external: true },
      { label: "Evals", href: `${REPO_URL}/blob/main/docs/evals.md`, external: true },
      { label: "License", href: `${REPO_URL}/blob/main/LICENSE`, external: true },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="relative overflow-hidden bg-[#070707] pt-20">
      <div className="relative z-10 mx-auto w-full max-w-[1320px] px-5 sm:px-8">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Link
              href="/"
              aria-label="Thela home"
              className="inline-flex items-center gap-2.5 rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
            >
              <ThelaMark size={34} />
              <ThelaWordmark className="text-[21px]" />
            </Link>
            <p className="mt-5 max-w-[28ch] text-[15px] leading-relaxed text-fg-muted">
              Say it once. Watch the order build. The open-source voice layer for restaurant kiosks.
            </p>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="mt-6 inline-flex h-10 items-center gap-2 rounded-full border border-line px-4 font-mono text-[10px] font-bold tracking-[0.14em] text-fg uppercase transition-colors hover:border-line-strong hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <GithubIcon className="size-3.5" />
              Star on GitHub
            </a>
          </div>

          <nav aria-label="Footer" className="grid grid-cols-2 gap-8 sm:grid-cols-3 lg:col-span-8">
            {COLUMNS.map((column) => (
              <div key={column.title}>
                <p className="eyebrow text-fg-subtle">{column.title}</p>
                <ul className="mt-4 flex flex-col gap-2.5">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      {link.external ? (
                        <a
                          href={link.href}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-sm font-mono text-[11px] font-bold tracking-[0.08em] text-fg-muted uppercase transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                        >
                          {link.label}
                        </a>
                      ) : (
                        <Link
                          href={link.href}
                          className="rounded-sm font-mono text-[11px] font-bold tracking-[0.08em] text-fg-muted uppercase transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                        >
                          {link.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div>
              <p className="eyebrow text-fg-subtle">Providers</p>
              <ul className="mt-4 flex flex-col gap-2.5">
                {PROVIDERS.map((provider) => (
                  <li key={provider.name}>
                    <span className="font-mono text-[11px] font-bold tracking-[0.08em] text-fg-muted uppercase">
                      {provider.name}
                    </span>
                    <span className="block font-mono text-[9.5px] tracking-[0.08em] text-fg-subtle uppercase">
                      {provider.role}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </nav>
        </div>

        <div className="mt-16 flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-t border-line py-5">
          <p className="font-mono text-[10px] font-bold tracking-[0.14em] text-fg-subtle uppercase">
            MIT © 2026 Thela contributors
          </p>
          <p className="font-mono text-[10px] font-bold tracking-[0.14em] text-fg-subtle uppercase">
            Built for restaurant counters
          </p>
        </div>
      </div>

      <div aria-hidden="true" className="pointer-events-none relative mt-2 flex justify-center overflow-hidden select-none">
        <span className="display-xl block translate-y-[0.14em] bg-gradient-to-b from-white/16 to-white/[0.02] bg-clip-text text-[clamp(6rem,25.5vw,26rem)] leading-[0.78] text-transparent">
          Thela
        </span>
      </div>
    </footer>
  );
}
