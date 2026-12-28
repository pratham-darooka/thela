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
  <img src="https://img.shields.io/badge/evals-26%2F26%20exact%20cart-FF7A1A" alt="Local evals: 26 of 26 cases with an exact cart match">
  <img src="https://img.shields.io/badge/UI-Radix%20%2B%20Motion-1B1613" alt="Radix primitives and Motion">
</p>

<h1 align="center">Say it once. Watch the order build.</h1>

<p align="center">
  Thela is the open-source voice layer for restaurant kiosks.<br>
  A guest types or speaks an order. One live order pad updates the bill as they go, and one tap confirms it at the POS.
</p>

<p align="center">
  <a href="docs/media/walkthrough.mp4">
    <img src="docs/media/walkthrough.gif" alt="22-second walkthrough: typing an order, correcting it in place, adding a roll, and placing the order" width="820">
  </a>
</p>

<p align="center">
  <sub><a href="docs/media/walkthrough.mp4">Watch the walkthrough (MP4, 420 KB)</a> · Recorded locally with no API keys</sub><br>
  <sub><strong>Live demo:</strong> <a href="https://thela-tawny.vercel.app">thela-tawny.vercel.app</a> · <strong>Kiosk:</strong> <a href="https://thela-tawny.vercel.app/kiosk">/kiosk</a></sub>
</p>

## Why Thela

- **A waiter with an order pad, not a chatbot.** The kiosk is a street-cart counter at night: black canvas, a live order pad, and a paper slip that prints itself as the guest talks. The slip shows line items, options, kitchen notes, a rolling total, and a stamped confirmation. There is no chat window.
- **Real-time voice, not a clip at the end.** Sarvam Realtime Streaming writes partial transcripts into the order pad while the guest speaks. A throttled dry-run parse labels the slip `Live preview` and disables Confirm until the final transcript applies once through the authoritative turn path. If the stream drops or stalls, the recorded clip falls back to REST speech to text automatically.
- **It understands how guests really order.** Small spelling errors ("afghani chap") and short names ("lassi") resolve. "Ek", "do", and Devanagari numbers count as quantities. Two items in one spoken sentence work. When a name fits two dishes, Thela asks with tappable candidates, and any clear items in the same request are applied first. "Remove one lassi" lowers the quantity instead of dropping the line.
- **Clarifications sit right under the pad.** An unreadable phrase never flashes errors while the guest types. A prompt waits for a 650 ms quiet beat, names the unclear words, and offers real menu candidates. A check on the pad or a tap on a candidate resolves it.
- **Any menu can be imported.** Paste text or upload a PDF, menu photo, text file, or Thela JSON. AI reads items, prices, sizes, and add-ons into Thela format. Core then checks every rule and price before the menu goes live. The Sadak Chaap menu is only demo seed data.
- **Swap any provider.** Speech in, speech out, intent routing, order parsing, menus, sessions, orders, and menu drafting all arrive through ports. Sarvam can cover speech in and out with one key. Local rule-based adapters keep the demo working with zero keys.
- **Tested like a product.** 192 unit and contract tests and 26 deterministic evals cover the turn flow, real-time previews, voice stream relay and fallback, destructive corrections, fuzzy and Hinglish matching, clarification candidates, partial orders, provider contracts, and menu import. Both seed menus pass with a 100% exact cart match.

## Quick start

Requires Node.js 22 or later and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000 for the landing page and the embedded live kiosk, or http://localhost:3000/kiosk for the full-screen kiosk. The demo loads the Sadak Chaap seed menu by default. It works without API keys: the local rule-based router and parser handle every order. To use the fictional sample menu, run `MENU_ID=mocha-house npm run dev`.

```text
Start / try
├── Type "2 full afghani chaap with sweet lassi"      → 2× Afghani Chaap + Sweet Lassi   ₹1,196
├── Add ", make it one"                               → 1× Afghani Chaap + Sweet Lassi     ₹598
├── Add ", no sweet lassi"                            → 1× Afghani Chaap (Full)            ₹459
├── Add ", add a chaap tikka roll with roomali"       → + Chaap Tikka Roll (Roomali)       ₹768
├── Confirm order                                     → Order placed · order-001 · slip stamped
└── Try "I'd like a lassi"                            → asks Mango Lassi or Sweet Lassi
```

<p align="center">
  <img src="docs/media/order-pad.png" alt="Thela kiosk with a live order pad and a paper order slip showing two Full Afghani Chaap with Sweet Lassi and one Chaap Tikka Roll with Roomali for ₹1,505" width="820">
</p>

## Smarter order taking

| Input | What Thela does |
| --- | --- |
| `malai chap` | Fuzzy alias match resolves to Malai Chaap when one dish fits. |
| `do full afghani chap` | Hinglish quantity plus a typo: 2× Full Afghani Chaap. |
| `ek large oat milk latte` | 1× large oat milk latte with every option kept. |
| `I'll take a chaap tikka roll and a sweet lassi` | One spoken sentence adds both items in order. |
| `I'd like a lassi` | Asks Mango Lassi or Sweet Lassi with tappable candidates. Removal prefers a lassi already in the order. |
| `one full afghani chaap and a pepsi` | Adds the chaap, keeps the draft, and asks about the pepsi. |
| `remove one afghani chaap` | Lowers the line quantity by one when more than one is on the slip. |
| `paneer tikka, extra spicy` | With an LLM key, adds a kitchen note to the line (`setNote`, `addLine.note`). Notes print on the slip and never change the price. |

The local parser and the LLM parser return the same structured clarifications (`reason`, `sourceText`, `candidates`) and the same audit-friendly patch contract. The LLM path adds kitchen notes, one self-repair round for malformed output, one feedback retry for a rejected patch, and a menu shortlist for large menus.

## Import any menu

Menus are data. The Sadak Chaap file is a Swiggy snapshot for testing. Bring your own menu through the `Import menu` dialog or the CLI.

<p align="center">
  <img src="docs/media/import-menu.png" alt="Import a menu dialog with a file drop zone, AI status note, and Validate and import button" width="720">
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
    Web["Next.js landing, kiosk routes, and UI"]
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
| [`packages/core`](packages/core) | Domain, ports, `applyPatch` (including notes and clarification-aware turns), `KioskSessionService` (with dry-run `previewText`), `MenuImportService`, `buildMenuFromDraft` |
| [`packages/adapters`](packages/adapters) | Sarvam REST and realtime speech to text, text to speech, voice stream relay, Jev, ElevenLabs, LLM parser and menu drafter, file catalog, in-memory store and sink, rule-based router and parser, menu file reader, CLI |
| [`packages/evals`](packages/evals) | Utterance files, runner with clarification checks, report formatter, CLI |
| [`apps/demo`](apps/demo) | Next.js 16 landing page and kiosk, API routes, runtime wiring, Night Counter UI |

Read [docs/architecture.md](docs/architecture.md) for the turn flow, the live compose pipeline, clarification handling, order patch operations, and routes.

## Providers

| Variable | Provider | Effect when set | Default when absent |
| --- | --- | --- | --- |
| `SARVAM_API_KEY` | Sarvam | Hands-free live voice input. Realtime Streaming with `saaras:v4` partials, plus a REST clip fallback. `SARVAM_STT_LANGUAGE` defaults to `auto`. | Mic off. Typing works. |
| `SARVAM_TTS` + `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER`, `SARVAM_TTS_LANGUAGE` | Sarvam TTS | Spoken replies with Bulbul when `SARVAM_TTS=on` and no ElevenLabs key is set. `bulbul:v4-flash` by default. | Text replies only. |
| `JEV_API_KEY` | TypeSafe Jev | Intent routing for spoken turns | Local rule-based router |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Any OpenAI-compatible endpoint | Order parsing, kitchen notes, LLM clarifications, and AI menu import | Local parser; AI import off |
| `ELEVENLABS_API_KEY` | ElevenLabs | Spoken replies. Takes priority over Sarvam TTS. | Sarvam TTS when on, else text only. |
| `MENU_ID`, `MENU_DIR` | Demo | Menu to load and menu directory | `sadak-chaap`, repo `examples/menus` |

Copy [.env.example](.env.example) to `apps/demo/.env.local` and restart the dev server. Keys are server-side only. See [docs/adapters.md](docs/adapters.md) for endpoint shapes and live test status.

## Evals

```bash
npm run eval
```

| Menu | Cases | Cart exact match | Clarification rate | Latency p50 / p95 |
| --- | --- | --- | --- | --- |
| Mocha House | 14/14 | 100.0% | 10.0% (3/30 turns) | 0 ms / 2 ms |
| Sadak Chaap | 12/12 | 100.0% | 12.5% (4/32 turns) | 3 ms / 7 ms |

Local runs use zero tokens. `npm run eval -- --mode live` runs the same cases through Jev and the LLM parser. Cases and reports live in [docs/evals.md](docs/evals.md) and [packages/evals](packages/evals).

## Documentation

| Guide | Contents |
| --- | --- |
| [Quick start](docs/quickstart.md) | Demo flow, environment variables, commands |
| [Architecture](docs/architecture.md) | Ports, turn flow, clarifications, notes, live compose, patch rules, routes, Night Counter UI |
| [Menus and import](docs/menus.md) | Import from PDF, photo, text, or JSON. Thela menu format. Seed data notes. |
| [Adapters](docs/adapters.md) | Provider endpoints, local parser rules, LLM behaviour, live verification notes |
| [Evals](docs/evals.md) | How to run and add eval cases, clarification checks |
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

## Contributing

Thela is open source under the MIT License. Contributions are welcome and there is no CLA.

- Read [CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request.
- Read [VISION.md](VISION.md) for the business model and analytics direction.
- Pick an item from [ROADMAP.md](ROADMAP.md), or open an issue with the forms.
- Follow the [Code of Conduct](CODE_OF_CONDUCT.md).
- Report vulnerabilities privately through [SECURITY.md](SECURITY.md).
- Read [GOVERNANCE.md](GOVERNANCE.md) for roles, decisions, and releases.

## Design

Thela uses the **Night Counter** design system: a street-cart counter at night, a black canvas, warm paper slips, and one marigold accent. Geist sets the display headlines, Onest carries body text, Space Mono prints the receipts and data, and Allura signs one word per surface. Primitives follow the shadcn/ui pattern on Radix, Motion drives the reveals and rolling numbers, and the hero cart is a small three.js scene with a flat SVG fallback. Brand assets live in [brand/](brand): the rising soundwave canopy over a street cart. The design rules for contributors are in [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE) © Thela contributors.
