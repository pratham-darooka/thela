"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowUpRight, Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ThelaMark, ThelaWordmark } from "@/components/brand";
import { GithubIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { REPO_URL, SECTION_LINKS } from "@/lib/site";
import { cn } from "@/lib/utils";

const LINKS = SECTION_LINKS;

export function SiteHeader() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-40 transition-[background-color,border-color,backdrop-filter] duration-300",
        scrolled ? "border-b border-line bg-[#070707]/85 backdrop-blur-md" : "border-b border-transparent bg-transparent",
      )}
    >
      <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between gap-4 px-5 sm:px-8">
        <Link
          href="/"
          aria-label="Thela home"
          className="flex shrink-0 items-center gap-2.5 rounded-full py-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
        >
          <ThelaMark size={30} />
          <ThelaWordmark className="text-[19px]" />
        </Link>

        <nav aria-label="Sections" className="hidden items-center gap-8 lg:flex">
          {LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="group inline-flex items-baseline gap-1.5 rounded-sm py-1 font-mono text-[10.5px] font-bold tracking-[0.14em] text-fg-muted uppercase transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
            >
              <span className="text-[9px] text-fg-subtle transition-colors group-hover:text-accent">{link.index}</span>
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            aria-label="Thela on GitHub"
            className="hidden size-10 items-center justify-center rounded-full border border-line text-fg-muted transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] sm:inline-flex"
          >
            <GithubIcon className="size-4" />
          </a>
          <Button asChild variant="primary" size="sm" className="hidden h-10 sm:inline-flex">
            <Link href="/kiosk">
              Try live
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </Link>
          </Button>
          <button
            type="button"
            aria-label="Open site menu"
            onClick={() => setMenuOpen(true)}
            className="flex size-10 items-center justify-center rounded-full border border-line text-fg transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] lg:hidden"
          >
            <Menu aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>

      <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="dialog-overlay fixed inset-0 z-50 bg-[#070707]" />
          <DialogPrimitive.Content className="dialog-content fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[#070707] px-5 pt-4 pb-8 outline-none sm:px-8">
            <DialogPrimitive.Title className="sr-only">Site menu</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">
              Jump to a section of the Thela site.
            </DialogPrimitive.Description>
            <div className="flex h-12 items-center justify-between">
              <span className="flex items-center gap-2.5">
                <ThelaMark size={30} />
                <ThelaWordmark className="text-[19px]" />
              </span>
              <DialogPrimitive.Close
                aria-label="Close site menu"
                className="flex size-10 items-center justify-center rounded-full border border-line text-fg transition-colors hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <X aria-hidden="true" className="size-4" />
              </DialogPrimitive.Close>
            </div>

            <nav aria-label="Sections" className="mt-10 flex flex-col border-t border-line">
              {LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  className="group flex items-baseline justify-between gap-4 border-b border-line py-5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent)]"
                >
                  <span className="display-xl text-[clamp(2rem,10vw,3rem)] text-fg transition-colors group-active:text-accent">
                    {link.label}
                  </span>
                  <span className="font-mono text-[11px] tracking-[0.14em] text-fg-subtle">{link.index}</span>
                </a>
              ))}
            </nav>

            <div className="mt-auto flex flex-col gap-3 pt-10">
              <Button asChild variant="primary" size="lg" className="w-full justify-between px-5">
                <Link href="/kiosk" onClick={() => setMenuOpen(false)}>
                  Open the live kiosk
                  <ArrowUpRight aria-hidden="true" className="size-4" />
                </Link>
              </Button>
              <Button asChild variant="secondary" size="lg" className="w-full justify-between px-5">
                <a href={REPO_URL} target="_blank" rel="noreferrer">
                  <span className="inline-flex items-center gap-2">
                    <GithubIcon className="size-4" />
                    Read the source
                  </span>
                  <span className="font-mono text-[10px] text-fg-subtle">MIT</span>
                </a>
              </Button>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </header>
  );
}
