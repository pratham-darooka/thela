import { FadeIn, Reveal } from "@/components/motion/reveal";
import { StatCounter } from "@/components/motion/stat-counter";
import { PROVIDERS } from "@/lib/site";

const STATS = [
  { value: "192", label: "Unit and contract tests" },
  { value: "26/26", label: "Exact cart match · local evals" },
  { value: "0", label: "API keys needed to run" },
  { value: "MIT", label: "License, no CLA" },
];

export function ProofSection() {
  return (
    <section
      id="proof"
      aria-labelledby="proof-heading"
      className="relative scroll-mt-16 border-t border-line bg-[#070707] py-24 sm:py-32"
    >
      <div className="mx-auto w-full max-w-[1320px] px-5 sm:px-8">
        <p className="eyebrow text-center text-accent">{"// 04 · The proof"}</p>
        <h2
          id="proof-heading"
          className="mx-auto mt-6 max-w-[1120px] text-center text-[clamp(2.45rem,6.2vw,5.9rem)]"
        >
          <Reveal className="display-xl text-fg">Not a chatbot.</Reveal>
          <Reveal delay={0.08}>
            <span className="display-xl flex flex-wrap items-baseline justify-center gap-x-4 text-fg">
              <span>A waiter with an</span>
              <span className="font-script text-[1.24em] leading-[0.55] font-normal tracking-normal text-accent normal-case">
                order pad.
              </span>
            </span>
          </Reveal>
        </h2>
        <FadeIn delay={0.2}>
          <p className="mx-auto mt-7 max-w-[60ch] text-center text-[16px] leading-relaxed text-fg-muted sm:text-[17px]">
            Ports and adapters keep the core pure. Swap speech, routing, parsing, or voice output without touching
            the order logic. With no keys at all, the local rules run the whole demo.
          </p>
        </FadeIn>

        <dl className="mt-16 grid grid-cols-2 border-t border-line lg:grid-cols-4">
          {STATS.map((stat) => (
            <div
              key={stat.label}
              className="flex flex-col-reverse border-b border-line px-3 py-8 sm:px-6 lg:border-b-0 lg:border-l lg:first:border-l-0"
            >
              <dt className="mt-3 font-mono text-[10px] font-bold tracking-[0.14em] text-fg-subtle uppercase">
                {stat.label}
              </dt>
              <dd className="display-xl text-[clamp(2.5rem,5vw,4.6rem)] text-fg">
                <StatCounter value={stat.value} />
              </dd>
            </div>
          ))}
        </dl>

        <div className="mt-14 border-t border-line pt-6">
          <p className="eyebrow text-fg-subtle">Runs with</p>
          <ul className="mt-5 flex flex-wrap gap-x-10 gap-y-4">
            {PROVIDERS.map((provider) => (
              <li key={provider.name}>
                <p className="font-display text-[17px] font-bold tracking-[-0.01em] text-fg uppercase">
                  {provider.name}
                </p>
                <p className="mt-1 font-mono text-[9.5px] font-bold tracking-[0.12em] text-fg-subtle uppercase">
                  {provider.role}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
