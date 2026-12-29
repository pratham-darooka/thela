<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/wordmark-dark.svg">
    <img src="brand/wordmark.svg" alt="Thela Coffee" width="380">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/pratham-darooka/thela/actions/workflows/ci.yml"><img src="https://github.com/pratham-darooka/thela/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1B1410" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-1B1410" alt="Node 22 or later">
  <img src="https://img.shields.io/badge/evals-38%2F38%20exact%20cart-C6975A" alt="Local evals: 38 of 38 cases with an exact cart match">
  <img src="https://img.shields.io/badge/tests-236%20passing-1B1410" alt="236 unit and contract tests">
</p>

<h1 align="center">Coffee, ordered out loud.</h1>

<p align="center">
  Thela Coffee is a small, high-end coffee counter and a working demo of Thela.<br>
  Five drinks, real customisations, one order pad, and one paper slip that prints as you speak or tap.
</p>

<p align="center">
  <a href="https://thela-tawny.vercel.app"><strong>Live demo</strong></a> · <a href="https://thela-tawny.vercel.app/kiosk">Full-screen counter</a> · <a href="https://github.com/pratham-darooka/thela">Source</a>
</p>

<p align="center">
  <img src="docs/media/order-pad.png" alt="Thela Coffee counter with a five-drink menu, a live order pad, and a paper slip showing two Flat Whites with oat milk for ₹620" width="860">
</p>

## Why Thela

Thela is the open-source voice layer for ordering counters. The demo shows one use case from end to end: a guest orders coffee at a quiet counter, and the slip keeps up.

- **One counter, not a chat window.** The menu, the order pad, and the paper slip share one state. There are no chat bubbles, no bot avatar, and no second pricing path.
- **The menu is the interface.** Each of the five drinks expands inline into real radio and checkbox controls. Every option shows its price delta. Add writes a valid phrase, such as `2 Flat White with Oat Milk, Extra Shot, Light Sugar`, into the same pad that accepts typing and voice.
- **Real-time voice.** With `SARVAM_API_KEY`, the mic streams one utterance at a time through Sarvam Realtime Streaming. Partial transcripts write into the pad, a throttled dry-run parse marks the slip `Live preview`, and Confirm stays off until the final transcript applies once. A failed or stalled stream falls back to the recorded REST clip.
- **It understands how people order coffee.** Short names, typos, Hinglish numbers, and follow-ups work. `2 flat whites with oat milk`, `cold brew with no ice`, `make it one`, `without oat milk`, and `remove the cold brew` all update the same slip. `no sugar` and `no ice` act as choices when the menu names those options. The order tracks its focused line, so `no sugar in the first`, `make it four`, and `remove it` change the right line. When two lines match a name, Thela asks which line and takes `the first one` as the answer.
- **Any menu stays data.** The web demo opens Thela Coffee by default. The menu import CLI and API remain in the repo for other menus, including the Mocha House sample and the Sadak Chaap seed menu.
- **Tested like a product.** 236 unit and contract tests and 38 deterministic evals cover menu-to-phrase round trips, the coffee menu, live previews, voice stream relay and fallback, destructive corrections, focus and ordinal follow-ups, fuzzy and Hinglish matching, clarifications, provider contracts, and menu import. All three menus pass with a 100% exact cart match.

## Quick start

Requires Node.js 22 or later and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000 for the editorial page and live counter, or http://localhost:3000/kiosk for the full-screen kiosk. The demo loads Thela Coffee. It works without API keys: the local rule-based router and parser handle every order. To open another seed menu, run `MENU_ID=mocha-house npm run dev` or `MENU_ID=sadak-chaap npm run dev`.

```text
Try the counter
├── Type "2 flat whites with oat milk"              → 2× Flat White, Oat Milk            ₹620
├── Add ", make it one"                             → 1× Flat White, Oat Milk            ₹310
├── Add ", add a cold brew with less ice"           → + Cold Brew, Less Ice              ₹580
├── Open Cold Brew, change the ice and milk, Add    → the phrase writes into the pad
├── Confirm order                                   → Order placed · order-001 · slip stamped
└── Try "a mocha with white chocolate and no sugar"  → Caffè Mocha, White Chocolate, No Sugar
```

The counter shows `Live preview` on the slip while a live voice partial is parsed. Confirm stays disabled until the final transcript agrees with the pad.

## Thela Coffee

| Drink | Base | Customisations |
| --- | --- | --- |
| Espresso | ₹160 | Doppio or Ristretto. |
| Flat White | ₹260 | 8 oz or 12 oz +₹60. Whole, oat +₹50, or skim milk. No, light, or regular sugar. Extra shot +₹50, vanilla +₹40, cinnamon +₹20. |
| Cappuccino | ₹240 | Size, milk, sugar, and extras. |
| Caffè Mocha | ₹290 | Size, milk, dark or white chocolate +₹20, and sugar. |
| Cold Brew | ₹270 | 300 ml or 450 ml +₹80. Regular, less, or no ice. No, whole +₹30, or oat +₹50 milk. Sugar. Cold foam +₹60 or extra shot +₹50. |

The page and `/kiosk` share `apps/demo/src/components/coffee/coffee-counter.tsx`. Presentation lives in `coffee-menu.tsx`, `order-slip.tsx`, and `coffee-hero.tsx`. The hero uses Hairline's `Sieve` figure, themed through six CSS variables in `globals.css`.

## Import any menu

The web demo focuses on the coffee counter. Menu import stays available through the CLI and `/api/menus/import`.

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

The AI returns a draft. Core `buildMenuFromDraft` assigns ids, derives speech aliases, turns absolute variant prices into deltas from the default variant, and clamps add-on limits. `parseMenu` validates the result. The CLI saves a validated Thela JSON file. See [docs/menus.md](docs/menus.md) for the format and limits.

## Architecture

The core has zero runtime dependencies. Every outside service goes through a port. Swap a provider, or run offline with the local adapters.

```mermaid
flowchart LR
  subgraph Driving["Driving adapters"]
    Web["Next.js editorial page, /kiosk, and API routes"]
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
    STT["Sarvam speech to text (realtime + REST)"]
    TTS["ElevenLabs or Sarvam text to speech"]
    Jev["TypeSafe Jev intent router"]
    LLM["OpenAI-compatible parser and menu drafter"]
    Menu["Menu catalog"]
    Mem["Session store and order sink"]
    Local["Local rule-based router and parser"]
  end
  Web --> In
  CLI --> In
  Out --> STT
  Out --> TTS
  Out --> Jev
  Out --> LLM
  Out --> Menu
  Out --> Mem
  Out --> Local
```

| Package | Role |
| --- | --- |
| [`packages/core`](packages/core) | Domain, ports, `applyPatch`, `KioskSessionService` (with dry-run `previewText`), `MenuImportService`, `buildMenuFromDraft` |
| [`packages/adapters`](packages/adapters) | Sarvam REST and realtime speech to text, voice stream relay, text to speech, Jev, ElevenLabs, LLM parser and menu drafter, file catalog, in-memory store and sink, rule-based router and parser, menu file reader, CLI |
| [`packages/evals`](packages/evals) | Utterance files, runner with clarification checks, report formatter, CLI |
| [`apps/demo`](apps/demo) | Next.js 16 editorial coffee counter, `/kiosk`, API routes, local WebSocket server, runtime wiring, Thela Coffee UI |

Read [docs/architecture.md](docs/architecture.md) for the turn flow, real-time voice, clarifications, patch rules, and routes.

## Providers

| Variable | Provider | Effect when set | Default when absent |
| --- | --- | --- | --- |
| `SARVAM_API_KEY` | Sarvam | Live voice input with Realtime Streaming `saaras:v4` partials and a REST clip fallback. Also enables Sarvam TTS when `SARVAM_TTS=on` and no ElevenLabs key is set. | Mic off. Typing works. |
| `SARVAM_STT_MODEL`, `SARVAM_STT_LANGUAGE` | Sarvam | Realtime model and language. Streaming needs `saaras:v4`. Language is `auto` or a realtime code such as `en-IN`, `hi-IN`, or `or-IN`. | `saaras:v4`, `auto` |
| `JEV_API_KEY` | TypeSafe Jev | Intent routing for spoken turns | Local rule-based router |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Any OpenAI-compatible endpoint | Order parsing, kitchen notes, LLM clarifications, and AI menu import | Local parser; AI import off |
| `ELEVENLABS_API_KEY` | ElevenLabs | Spoken replies. Takes priority over Sarvam TTS. | Sarvam TTS when on, else text only |
| `SARVAM_TTS`, `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER`, `SARVAM_TTS_LANGUAGE` | Sarvam TTS | Bulbul replies when `SARVAM_TTS=on` and ElevenLabs is absent. | Off |
| `MENU_ID`, `MENU_DIR` | Demo | Menu to load and menu directory | `thela-coffee`, repo `examples/menus` |

Copy [.env.example](.env.example) to `apps/demo/.env.local` and restart the dev server. Keys are server-side only. See [docs/adapters.md](docs/adapters.md) for endpoint shapes and live test status.

## Evals

```bash
npm run eval
```

| Menu | Cases | Cart exact match | Clarification rate | Latency p50 / p95 |
| --- | --- | --- | --- | --- |
| Thela Coffee | 12/12 | 100.0% | 8.0% (2/25 turns) | 1 ms / 2 ms |
| Mocha House | 14/14 | 100.0% | 10.0% (3/30 turns) | 1 ms / 3 ms |
| Sadak Chaap | 12/12 | 100.0% | 12.5% (4/32 turns) | 7 ms / 16 ms |

Local runs use zero tokens. `npm run eval -- --mode live` runs the same cases through Jev and the LLM parser. Cases and reports live in [docs/evals.md](docs/evals.md) and [packages/evals](packages/evals).

## Documentation

| Guide | Contents |
| --- | --- |
| [Quick start](docs/quickstart.md) | Demo flow, environment variables, commands |
| [Architecture](docs/architecture.md) | Ports, turn flow, clarifications, real-time voice, live compose, patch rules, routes, Thela Coffee UI |
| [Menus and import](docs/menus.md) | Import from PDF, photo, text, or JSON. Thela menu format. Seed menus. |
| [Adapters](docs/adapters.md) | Provider endpoints, local parser rules, LLM behaviour, live verification notes |
| [Evals](docs/evals.md) | How to run and add eval cases, clarification checks |
| [Deploy](docs/deploy.md) | Production build, Vercel, WebSockets, production checklist |
| [Vision](VISION.md) | Business model, KPI catalogue, event schema plan, build sequence |
| [Launch playbook](MARKETING.md) | Positioning, channel plan, launch posts, outreach scripts |

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the editorial page and counter on port 3000 |
| `npm run build` | Build the demo for production |
| `npm run start` | Serve the production build with the local WebSocket relay |
| `npm run typecheck` | Type-check packages, tests, and the demo |
| `npm run lint` | Run ESLint |
| `npm test` | Run Vitest unit and contract tests |
| `npm run eval` | Run local evals for all three menus |
| `npm run import-menu -- --help` | Import a menu to Thela JSON |

## Design

Thela Coffee uses a warm editorial counter system. A dark walnut room (`#1B1410`) holds the hero and closing band. A lit limestone counter (`#EAE0D1`) holds the menu, order pad, and the only raised object, an ivory paper slip (`#FBF5EB`). Espresso ink (`#221913`) carries text. Brass (`#C6975A`, and `#7A5326` on light) marks live voice, focus, and selection. Fraunces sets display and drink names, Hanken Grotesk carries UI copy, and Space Mono prints prices and receipt data. Labels stay sentence case. There are no gradients, glows, emoji icons, or tracked capitals.

The hero figure is [`@lucasmarkes/hairline`](https://github.com/lucasmarkes/hairline) by Lucas Marques. The design pass followed [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0) and [Hallmark](https://github.com/Nutlope/hallmark) by Together AI. Component references came from [21st.dev](https://21st.dev) listings for quantity steppers, accordions, and radio groups, and `21st check` reviewed the changed UI files. The design rules for contributors are in [AGENTS.md](AGENTS.md).

## Contributing

Thela is open source under the MIT License. Contributions are welcome and there is no CLA.

- Read [CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request.
- Read [VISION.md](VISION.md) for the business model and analytics direction.
- Pick an item from [ROADMAP.md](ROADMAP.md), or open an issue with the forms.
- Follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- Report vulnerabilities privately through [SECURITY.md](SECURITY.md).
- Read [GOVERNANCE.md](GOVERNANCE.md) for roles, decisions, and releases.

## License

[MIT](LICENSE) © Thela contributors. Hairline is MIT © Lucas Marques. Unslop is CC BY 4.0 © Damir Sokolovsky. Hallmark is MIT © Together AI.
