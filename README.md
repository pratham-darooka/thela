<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/wordmark-dark.svg">
    <img src="brand/wordmark.svg" alt="Thela — voice ordering for restaurant kiosks" width="440">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/pratham-darooka/thela/actions/workflows/ci.yml"><img src="https://github.com/pratham-darooka/thela/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1B1613" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-1B1613" alt="Node 22 or later">
  <img src="https://img.shields.io/badge/evals-17%2F17%20exact%20cart-FF7A1A" alt="Local evals: 17 of 17 cases with an exact cart match">
  <a href="https://astryx.atmeta.com"><img src="https://img.shields.io/badge/UI-Astryx-1B1613" alt="Astryx design system"></a>
</p>

<h1 align="center">Say it once. Watch the order build.</h1>

<p align="center">
  Thela is the open-source voice layer for restaurant kiosks.<br>
  A guest types or speaks an order. One live order pad updates the bill as they go, and one key places it at the POS.
</p>

<p align="center">
  <a href="docs/media/walkthrough.mp4">
    <img src="docs/media/walkthrough.gif" alt="28-second walkthrough: typing an order, correcting it, removing an add-on, browsing the menu, and placing the order" width="820">
  </a>
</p>

<p align="center">
  <sub><a href="docs/media/walkthrough.mp4">Watch the walkthrough (MP4, 500 KB)</a> · Recorded locally with no API keys</sub><br>
  <sub><strong>Live demo:</strong> <a href="https://thela-phi.vercel.app">thela-phi.vercel.app</a> · voice input on</sub>
</p>

## Why Thela

- **A waiter with an order pad, not a chatbot.** The kiosk is a neo-Swiss layout on Astryx: porcelain paper, ink type, one cobalt accent, hairline rules, one text field, and one order preview. There is no chat window. The pad keeps the guest's text and the preview updates as they type or speak.
- **Add and remove like a waiter.** Edits are live and destructive. Delete words to drop an item, or write `make it one`, `no sweet lassi`, `remove it`, or `reduce it to one`. Correction fillers such as `actually`, `wait`, and `no` still read.
- **Clarifications appear right there.** An unreadable pad shows a prompt directly under the field. Partial words never flash errors, and the prompt waits for a 650 ms quiet beat before it appears. The order preview stays accurate.
- **Any menu can be imported.** Paste text or upload a PDF, menu photo, text file, or Thela JSON. AI reads items, prices, sizes, and add-ons into Thela format. Core then checks every rule and price before the menu goes live. The Sadak Chaap menu is only demo seed data.
- **Swap any provider.** Speech in, intent routing, order parsing, speech out, menus, sessions, orders, and menu drafting all arrive through ports. Local rule-based adapters keep the demo working with zero keys.
- **Tested like a product.** 137 unit and contract tests and 17 deterministic evals cover the turn flow, destructive corrections, provider contracts, and menu import. Both seed menus pass with a 100% exact cart match.

## Quick start

Requires Node.js 22 or later and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000. The demo loads the Sadak Chaap seed menu by default. The demo works without API keys: the local rule-based router and parser handle every order. To use the fictional sample menu, run `MENU_ID=mocha-house npm run dev`.

```text
Start / try
├── Type "2 full afghani chaap with sweet lassi"      → 2× Afghani Chaap + Sweet Lassi   ₹1,196
├── Add ", make it one"                               → 1× Afghani Chaap + Sweet Lassi     ₹598
├── Add ", no sweet lassi"                            → 1× Afghani Chaap (Full)            ₹459
├── Add ", add a chaap tikka roll with roomali"       → + Chaap Tikka Roll (Roomali)       ₹768
└── Confirm order                                     → Order placed · order-001 · pad clears
```

<p align="center">
  <img src="docs/media/order-pad.png" alt="Thela kiosk with a live order pad and an order preview showing two Full Afghani Chaap with Sweet Lassi and one Chaap Tikka Roll with Roomali for ₹1,505" width="820">
</p>

## Import any menu

Menus are data. The Sadak Chaap file is a Swiggy snapshot for testing. Bring your own menu through the `Import menu` dialog or the CLI.

<p align="center">
  <img src="docs/media/import-menu.png" alt="Import a menu dialog with a file drop zone, pasted menu text, menu name, and currency fields" width="720">
</p>

```bash
# Paste text, a PDF, a menu photo, or a .txt/.md file. AI reads it into Thela format.
npm run import-menu -- --file menu.pdf --name "Cafe Tara" --outlet Indiranagar --url https://example.com/menu

# Thela JSON menus skip AI and validate locally.
npm run import-menu -- --file my-menu.json
```

| Input | How Thela reads it |
| --- | --- |
| Pasted text, `.txt`, `.md` | AI menu drafter |
| `.pdf` | Text extracted with `unpdf`, then AI menu drafter. Scanned PDFs ask for page images. |
| `.png`, `.jpg`, `.webp` | Vision-capable LLM reads items, variants, and add-ons from the photo |
| Thela `.json` | `parseMenu` validates locally. No key needed. |

The AI returns a draft. Core `buildMenuFromDraft` assigns ids, derives speech aliases, turns absolute variant prices into deltas from the default variant, and clamps add-on limits. `parseMenu` validates the result. If validation fails, the reason goes back to the model once. The demo saves imported menus to `data/menus` when the disk is writable, and switches the kiosk to the new menu.

AI import uses the same `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL` as the order parser. Any OpenAI-compatible chat completions endpoint works. See [docs/menus.md](docs/menus.md) for the format and limits.

<p align="center">
  <img src="docs/media/menu-drawer.png" alt="Searchable collapsible menu drawer showing Mango Lassi and Sweet Lassi search results" width="820">
</p>

## Architecture

The core has zero runtime dependencies. Every outside service goes through a port. Swap a provider, or run offline with the local adapters.

```mermaid
flowchart LR
  subgraph Driving["Driving adapters"]
    Web["Next.js demo routes and UI"]
    CLI["import-menu CLI"]
  end
  subgraph Core["packages/core (pure TypeScript)"]
    In["Inbound ports"]
    UC["KioskSessionService + MenuImportService"]
    Dom["Domain: menu, order draft, patch rules, cart, menu builder"]
    Out["Outbound ports"]
    In --> UC --> Dom
    UC --> Out
  end
  subgraph Driven["Driven adapters"]
    STT["Sarvam speech to text"]
    Jev["TypeSafe Jev intent router"]
    LLM["OpenAI-compatible parser and menu drafter"]
    TTS["ElevenLabs text to speech"]
    Menu["Menu catalog"]
    Mem["Session store and order sink"]
    Local["Local rule-based router and parser"]
  end
  Web --> In
  CLI --> In
  Out --> STT
  Out --> Jev
  Out --> LLM
  Out --> TTS
  Out --> Menu
  Out --> Mem
  Out --> Local
```

| Package | Role |
| --- | --- |
| [`packages/core`](packages/core) | Domain, ports, `KioskSessionService`, `MenuImportService`, `buildMenuFromDraft` |
| [`packages/adapters`](packages/adapters) | Sarvam, Jev, ElevenLabs, LLM parser and menu drafter, file catalog, in-memory store and sink, rule-based router and parser, menu file reader, CLI |
| [`packages/evals`](packages/evals) | Utterance files, runner, report formatter, CLI |
| [`apps/demo`](apps/demo) | Next.js 16 kiosk UI, API routes, runtime wiring, Thela Astryx theme |

Read [docs/architecture.md](docs/architecture.md) for the turn flow, the live compose pipeline, order patch operations, and routes.

## Providers

| Variable | Provider | Effect when set | Default when absent |
| --- | --- | --- | --- |
| `SARVAM_API_KEY` | Sarvam | Hands-free voice input. Sarvam STT `saaras:v4`. | Mic off. Typing works. |
| `JEV_API_KEY` | TypeSafe Jev | Intent routing for spoken turns | Local rule-based router |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Any OpenAI-compatible endpoint | Order parsing and AI menu import | Local parser; AI import off |
| `ELEVENLABS_API_KEY` | ElevenLabs | Spoken replies | Text replies only |
| `MENU_ID`, `MENU_DIR` | Demo | Menu to load and menu directory | `sadak-chaap`, repo `examples/menus` |

Copy [.env.example](.env.example) to `apps/demo/.env.local` and restart the dev server. Keys are server-side only. See [docs/adapters.md](docs/adapters.md) for endpoint shapes and live test status.

## Evals

```bash
npm run eval
```

| Menu | Cases | Cart exact match | Clarification rate | Latency p50 / p95 |
| --- | --- | --- | --- | --- |
| Mocha House | 10/10 | 100.0% | 9.1% | 0 ms / 2 ms |
| Sadak Chaap | 7/7 | 100.0% | 11.1% | 5 ms / 11 ms |

Local runs use zero tokens. `npm run eval -- --mode live` runs the same cases through Jev and the LLM parser. Cases and reports live in [docs/evals.md](docs/evals.md) and [packages/evals](packages/evals).

## Documentation

| Guide | Contents |
| --- | --- |
| [Quick start](docs/quickstart.md) | Demo flow, environment variables, commands |
| [Architecture](docs/architecture.md) | Ports, turn flow, live compose, patch rules, routes |
| [Menus and import](docs/menus.md) | Import from PDF, photo, text, or JSON. Thela menu format. Seed data notes. |
| [Adapters](docs/adapters.md) | Provider endpoints, local parser rules, live verification notes |
| [Evals](docs/evals.md) | How to run and add eval cases |
| [Deploy](docs/deploy.md) | Production build, Vercel, production checklist |
| [Vision](VISION.md) | Business model, KPI catalogue, event schema plan, build sequence |
| [Launch playbook](MARKETING.md) | Positioning, channel plan, launch posts, outreach scripts |

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the demo on port 3000 |
| `npm run build` | Build the demo for production |
| `npm run start` | Serve the production build |
| `npm run typecheck` | Type-check packages, tests, and the demo |
| `npm run lint` | Run ESLint |
| `npm test` | Run Vitest unit and contract tests |
| `npm run eval` | Run local evals for both menus |
| `npm run import-menu -- --help` | Import a menu to Thela JSON |
| `npm run astryx -- <command>` | Run the Astryx design system CLI |

## Contributing

Thela is open source under the MIT License. Contributions are welcome and there is no CLA.

- Read [CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request.
- Read [VISION.md](VISION.md) for the business model and analytics direction.
- Pick an item from [ROADMAP.md](ROADMAP.md), or open an issue with the forms.
- Follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- Report vulnerabilities privately through [SECURITY.md](SECURITY.md).
- Read [GOVERNANCE.md](GOVERNANCE.md) for roles, decisions, and releases.

The UI uses the [Astryx](https://astryx.atmeta.com) design system with a Thela theme. Brand assets live in [brand/](brand): the rising soundwave canopy over a street cart.

## License

[MIT](LICENSE) © Thela contributors.
