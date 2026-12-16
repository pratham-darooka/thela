# Contributing to Thela

Thank you for helping build the open voice layer for restaurant kiosks.

By contributing, you agree that your work is released under the MIT License. There is no CLA.

## Set up the project

You need Node.js 22 or later and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000. The demo works without API keys. The local rule-based router and parser handle every order. Add keys later in `apps/demo/.env.local` when you want live providers.

Read [AGENTS.md](AGENTS.md) before you change the demo UI. It lists the Astryx design system rules that the CLI installs.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the demo on port 3000 |
| `npm run build` | Build the demo for production |
| `npm run start` | Serve the production build |
| `npm run typecheck` | Type-check packages, tests, and the demo |
| `npm run lint` | Run ESLint |
| `npm test` | Run Vitest contract and unit tests |
| `npm run eval` | Run local utterance evals for every menu file |
| `npm run import-menu -- --help` | Import a restaurant menu into Thela format |

## Architecture rules

- `packages/core` is pure TypeScript with zero runtime dependencies. Domain rules, ports, and use cases live there.
- Outside services arrive through outbound ports. Speech to text, intent routing, order parsing, speech output, storage, and POS integration are adapters.
- Prices are integers in minor units. A model returns ids and operations, never prices. Core calculates every total from the menu.
- Validate every external input at the boundary. Do not trust model output.
- Drivers, such as the demo routes and the CLI, call inbound ports and adapters. They do not hold order rules.

## Tests and evals

- Add a unit test for every new parser rule, patch rule, and adapter behavior.
- Fake HTTP responses in adapter tests. Do not call paid providers from `npm test`.
- Add utterance cases to `packages/evals/utterances/` when you change how orders are read. The local evals must keep a 100% exact cart match.
- Run the full gate before you open a pull request: `typecheck`, `lint`, `test`, `eval`, and `build`.

## Menus

The Sadak Chaap menu is seed data for the demo. It is not part of the product.

To import any restaurant menu, use the dialog in the demo or the CLI:

```bash
npm run import-menu -- --file menu.pdf --name "Cafe Tara" --outlet Indiranagar --url https://example.com/menu
npm run import-menu -- --text "Masala Chai Rs 120" --name "Cafe Tara" --currency INR
npm run import-menu -- --file my-menu.json
```

AI import needs `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL`. The adapter accepts OpenAI-compatible chat completions endpoints, including vision models for menu photos. A Thela `.json` menu skips AI and validates locally.

Do not commit private menus, customer data, or provider keys. `data/` is ignored so local imports stay untracked.

## Demo UI

The demo uses the [Astryx](https://astryx.atmeta.com) design system with a custom theme named Thela.

- Theme tokens live in `apps/demo/src/themes/thela/thelaTheme.ts`. Change color, radius, or type tokens there. Do not add raw colors in components.
- After a theme edit, rebuild the theme files: `npm run astryx -- theme build apps/demo/src/themes/thela/thelaTheme.ts`.
- Do not edit the generated `thela.js`, `thela.css`, and `.d.ts` files by hand.
- Use Astryx components for buttons, fields, dialogs, drawers, banners, and type. Use theme tokens for spacing and color.
- Keep the kiosk to one order pad and one order preview. Do not turn it into a chat transcript.
- Check the UI at 1440px and 390px widths, in light and dark mode, with a keyboard and the console open.
- Respect `prefers-reduced-motion`.

## Add a provider or POS adapter

1. Define the port in `packages/core/src/ports/outbound.ts`. Add a small contract test.
2. Implement the adapter in `packages/adapters/src/<provider>/`. Map provider mistakes to `ProviderError` or `ModelOutputError` with safe messages.
3. Wire it in `apps/demo/src/server/runtime.ts` behind an environment variable. Keep the local fallback when the key is absent.
4. Add a test with a fake fetch, a live check note in [docs/adapters.md](docs/adapters.md), and the new variable in `.env.example`.

## Commits and pull requests

- Use sentence case and the imperative mood. Example: `Fix quantity updates after a pad edit`.
- Keep one logical change per commit.
- Do not use a Conventional Commits prefix.
- Describe what changed, how you tested it, and what remains open.
- Keep diffs focused. Do not reformat unrelated code.

## Reporting bugs and ideas

Open an issue with the forms in the repository. Report vulnerabilities privately through [SECURITY.md](SECURITY.md). Be kind and follow the [Code of Conduct](CODE_OF_CONDUCT.md).
