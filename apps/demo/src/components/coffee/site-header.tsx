import Link from "next/link";
import { GithubIcon } from "@/components/icons";
import { REPO_URL } from "@/lib/site";
import { Wordmark } from "./wordmark";

/**
 * Quiet masthead. On the home page it sits in the dark room above the hero.
 * On /kiosk it gives a single way back and a source link.
 */
export function SiteHeader({ kiosk = false }: { kiosk?: boolean }) {
  return (
    <header className="relative z-20 mx-auto w-full max-w-[1320px] px-5 sm:px-8">
      <div className="flex h-20 items-center justify-between gap-4">
        <Link
          href="/"
          aria-label="Thela Coffee home"
          className="rounded-sm text-ivory focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass"
        >
          <Wordmark />
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-6 text-[13.5px] leading-none">
          {kiosk ? (
            <Link
              href="/"
              className="text-ivory-muted transition-colors duration-150 hover:text-ivory focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass"
            >
              Home
            </Link>
          ) : (
            <>
              <a
                href="#menu"
                className="hidden text-ivory-muted transition-colors duration-150 hover:text-ivory focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass sm:inline"
              >
                Menu
              </a>
              <a
                href="#order"
                className="hidden text-ivory-muted transition-colors duration-150 hover:text-ivory focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass sm:inline"
              >
                Order
              </a>
            </>
          )}
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-ivory transition-colors duration-150 hover:text-brass focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass"
          >
            <GithubIcon className="size-4" />
            GitHub
          </a>
        </nav>
      </div>
    </header>
  );
}
