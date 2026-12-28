# AGENTS.md

Project guidance for AI coding agents working on Thela.

## Read first

- `README.md` for the product, commands, and providers.
- `docs/architecture.md` for the turn flow, real-time voice, patch rules, and demo routes.
- `ROADMAP.md` and `VISION.md` for direction.

Run every command from the repository root. The project needs Node.js 22 or later.

## Stack

- npm workspaces: `packages/core` (pure TypeScript, zero runtime dependencies), `packages/adapters`, `packages/evals`, `apps/demo`.
- `apps/demo` is Next.js 16 (App Router), React 19, and Tailwind v4.
- Thela Coffee lives in `apps/demo/src/components/coffee`. The editorial page and `/kiosk` share `coffee-counter.tsx`. The menu is `coffee-menu.tsx`, the paper slip is `order-slip.tsx`, and the hero is `coffee-hero.tsx`.
- The hero uses `@lucasmarkes/hairline` (`Sieve`) themed through six CSS variables in `apps/demo/src/app/globals.css`. Do not add a second illustration system.
- Fonts load through `next/font/google` in `apps/demo/src/app/layout.tsx`: Fraunces for display and drink names, Hanken Grotesk for UI, Space Mono for prices and receipt data.
- UI primitives live in `apps/demo/src/components/ui` and follow the Radix pattern. Icons come from `lucide-react`.
- Local `npm run dev` and `npm run start` run `apps/demo/server.ts`, which serves Next.js and the `/api/voice/stream` WebSocket relay. Vercel uses `upgradeWebSocket` on the same route.

## Thela Coffee design rules

- Warm editorial counter. Room: walnut `#1B1410` and `#15100C`. Lit counter: limestone `#EAE0D1`. Ink: espresso `#221913`. Text on dark: ivory `#F3E9DA`. Accent: brass `#C6975A`, with `#7A5326` for text on light. Paper slip: `#FBF5EB`.
- Fraunces sets headlines and drink names. Hanken Grotesk carries controls and body copy. Space Mono is only for prices, receipt metadata, and order numbers.
- Sentence case everywhere. No tracked capitals, eyebrows, gradients, glows, emoji icons, or italic accent words.
- The menu is the interface. Adding a drink writes a phrase into the single order pad. Never add a second pricing or ordering path. Prices come only from core and menu data.
- The paper slip is the only raised object. Controls use 6px corners. The slip uses 3px corners and a quiet neutral shadow.
- The hero headline, sentence, and actions must fit at 1280×800 without scrolling. Keep the container capped at 1320px.
- Brass is a signal, not decoration: live voice, focus, selection, and the live preview line.
- Respect `prefers-reduced-motion` in every animation. Keep keyboard focus visible. Never use `transition-all`.
- Do not invent customers, testimonials, prices, or availability. Use menu data only.

## Core rules

- `packages/core` has zero runtime dependencies. Outside services arrive through ports in `packages/core/src/ports`.
- Prices come only from core and menu data. Parsed patches never carry prices.
- `applyPatch` is atomic. Clear operations in a patch with a `clarification` are applied first, and the turn returns status `clarified` with `clarification.partial`.
- The local `RuleBasedLanguageModel` must work with zero API keys. Provider keys only add speech, model routing, model parsing, and menu drafting.
- The default demo menu is `examples/menus/thela-coffee.json`. `mocha-house` and `sadak-chaap` remain for examples and evals.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the editorial page and counter on port 3000 |
| `npm run typecheck` | Type-check packages, tests, and the demo |
| `npm run lint` | Run ESLint |
| `npm test` | Run Vitest unit and contract tests |
| `npm run eval` | Run local evals for all three seed menus |
| `npm run build` | Build the demo for production |
| `npm run import-menu -- --help` | Import a menu to Thela JSON |

Run typecheck, lint, test, eval, and build before you commit.
