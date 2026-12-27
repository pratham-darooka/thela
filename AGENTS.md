# AGENTS.md

Project guidance for AI coding agents working on Thela.

## Read first

- `README.md` for the product, commands, and providers.
- `docs/architecture.md` for the turn flow, patch rules, and demo routes.
- `ROADMAP.md` and `VISION.md` for direction.

Run every command from the repository root. The project needs Node.js 22 or later.

## Stack

- npm workspaces: `packages/core` (pure TypeScript, zero runtime dependencies), `packages/adapters`, `packages/evals`, `apps/demo`.
- `apps/demo` is Next.js 16 (App Router), React 19, and Tailwind v4.
- UI primitives live in `apps/demo/src/components/ui` and follow the shadcn/ui pattern on Radix. Motion (`motion/react`) drives animation. Icons come from `lucide-react`.
- Design tokens live in `apps/demo/src/app/globals.css`. Fonts load through `next/font` in `apps/demo/src/app/layout.tsx`: Geist for display, Onest for body, Space Mono for labels and receipts, Allura for one script word.
- The 3D hero cart uses `three` and `@react-three/fiber` in `apps/demo/src/components/three`. It is lazy-loaded and falls back to a flat SVG cart for reduced motion, data saver, and missing WebGL.

## Night Counter design rules

- Dark-first. Canvas `#070707`, surface `#111111`, text `#FFFFFF`, accent marigold `#FFB43A`, paper `#F2F0EA` with ink `#111111`. Cobalt is retired.
- Marigold is a fill and signal color. Never use it as text on paper. On paper, accent text uses `--accent-ink` (`#8A5316`).
- Headlines use Geist 700 uppercase with tight tracking. Money, quantities, labels, and receipt lines use Space Mono. Use at most one Allura word per surface.
- Prefer theme utilities and tokens (`bg-canvas`, `text-fg`, `bg-marigold`, `text-ink`, `border-line`, `paper-grain`) over raw hex values in components.
- Respect `prefers-reduced-motion` in every animation. Keep keyboard focus visible.
- Do not invent customers, testimonials, prices, or availability. Use measured facts and menu data only.

## Core rules

- `packages/core` has zero runtime dependencies. Outside services arrive through ports in `packages/core/src/ports`.
- Prices come only from core and menu data. Parsed patches never carry prices.
- `applyPatch` is atomic. Clear operations in a patch with a `clarification` are applied first, and the turn returns status `clarified` with `clarification.partial`.
- The local `RuleBasedLanguageModel` must work with zero API keys. Provider keys only add speech, model routing, model parsing, and menu drafting.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the demo on port 3000 |
| `npm run typecheck` | Type-check packages, tests, and the demo |
| `npm run lint` | Run ESLint |
| `npm test` | Run Vitest unit and contract tests |
| `npm run eval` | Run local evals for both seed menus |
| `npm run build` | Build the demo for production |
| `npm run import-menu -- --help` | Import a menu to Thela JSON |

Run typecheck, lint, test, eval, and build before you commit.
