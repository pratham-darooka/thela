import { GithubIcon } from "@/components/icons";
import { REPO_URL } from "@/lib/site";

/** The closing dark band. One line, one source link, and honest credits. */
export function SiteFooter() {
  return (
    <footer className="relative bg-walnut text-ivory">
      <div className="mx-auto w-full max-w-[1320px] px-5 pt-16 pb-28 sm:px-8 sm:pt-20 lg:pb-20">
        <div className="grid gap-8 sm:grid-cols-12 sm:items-end">
          <div className="min-w-0 sm:col-span-8">
            <h2 className="max-w-[13ch] font-display text-[clamp(2.5rem,4.9vw,4.5rem)] leading-[0.98] font-medium tracking-[-0.032em] text-balance text-ivory">
              The whole counter is open source.
            </h2>
            <p className="mt-5 max-w-[48ch] text-[15px] leading-relaxed text-ivory-muted">
              Thela Coffee is a working demo of Thela, the open-source voice ordering layer. The counter, the
              slip, and the source are yours.
            </p>
          </div>
          <div className="sm:col-span-4 sm:justify-self-end">
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-[6px] border border-ivory-line-strong px-5 text-[14.5px] font-medium text-ivory transition-[background-color,border-color,transform] duration-200 ease-[var(--ease-out)] hover:border-ivory hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass active:scale-[0.99]"
            >
              <GithubIcon className="size-4" />
              View the repository
            </a>
            <p className="mt-3 text-[12px] text-ivory-muted sm:text-right">MIT licensed. No CLA.</p>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-3 border-t border-ivory-line pt-5 text-[11.5px] leading-relaxed text-ivory-muted sm:flex-row sm:items-start sm:justify-between sm:gap-10">
          <p className="shrink-0 font-medium text-ivory">Thela Coffee</p>
          <p className="max-w-[74ch] sm:text-right">
            Design pass guided by{" "}
            <a
              href="https://github.com/heydamir/unslop"
              target="_blank"
              rel="noreferrer"
              className="rounded-sm underline decoration-ivory-line-strong underline-offset-4 transition-colors hover:text-ivory focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
            >
              Unslop
            </a>{" "}
            by Damir Sokolovsky,{" "}
            <a
              href="https://github.com/Nutlope/hallmark"
              target="_blank"
              rel="noreferrer"
              className="rounded-sm underline decoration-ivory-line-strong underline-offset-4 transition-colors hover:text-ivory focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
            >
              Hallmark
            </a>{" "}
            by Together AI, and{" "}
            <a
              href="https://github.com/lucasmarkes/hairline"
              target="_blank"
              rel="noreferrer"
              className="rounded-sm underline decoration-ivory-line-strong underline-offset-4 transition-colors hover:text-ivory focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
            >
              Hairline
            </a>{" "}
            by Lucas Marques.
          </p>
        </div>
      </div>
    </footer>
  );
}
