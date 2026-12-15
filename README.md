# voice-kiosk

Open voice ordering layer for restaurant kiosks. A guest speaks an order. The kiosk updates the cart on screen, confirms it, and sends it to a POS through an adapter. The repository includes a runnable demo with the fictional "Mocha House" menu.

```mermaid
flowchart LR
  subgraph Driving["Driving adapters"]
    Web["Next.js demo routes and UI"]
  end
  subgraph Core["packages/core (pure TypeScript)"]
    In["Inbound port: KioskSession"]
    UC["KioskSessionService"]
    Dom["Domain: menu, order draft, patch rules, cart"]
    Out["Outbound ports"]
    In --> UC --> Dom
    UC --> Out
  end
  subgraph Driven["Driven adapters"]
    STT["Sarvam speech to text"]
    Jev["TypeSafe Jev intent router"]
    LLM["OpenAI-compatible parser"]
    TTS["ElevenLabs text to speech"]
    Menu["File menu catalog"]
    Mem["In-memory session store and order sink"]
    Local["Local rule-based router and parser"]
  end
  Web --> In
  Out --> STT
  Out --> Jev
  Out --> LLM
  Out --> TTS
  Out --> Menu
  Out --> Mem
  Out --> Local
```

The core has zero runtime dependencies. Every outside service goes through a port. You can swap a provider or run offline with the local adapters.

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:3000. The demo works without API keys. In that mode, text input is always on and the local rule-based router and parser handle the ordering flow. The microphone button appears only when `SARVAM_API_KEY` is set.

To enable live providers, copy `.env.example` to `apps/demo/.env.local` and fill the keys you have. Restart `npm run dev` after you change the file. The header of the demo shows which providers are active.

| Variable | Effect when set | Default |
| --- | --- | --- |
| `SARVAM_API_KEY` | Enables voice input through Sarvam speech to text | Off |
| `SARVAM_STT_MODEL` | Sarvam STT model | `saaras:v4` |
| `JEV_API_KEY` | Uses TypeSafe Jev for intent routing | Local rules |
| `JEV_MODEL` | Jev model | `jev-latest` |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Uses an OpenAI-compatible chat completions endpoint for order parsing. All three are required. | Local parser |
| `ELEVENLABS_API_KEY` | Enables spoken replies through ElevenLabs | Off (text replies only) |
| `ELEVENLABS_VOICE_ID` | ElevenLabs voice | `JBFqnCBsd6RMkjVDRZzb` (docs example voice) |
| `ELEVENLABS_MODEL_ID` | ElevenLabs model | `eleven_multilingual_v2` |
| `MENU_DIR` | Directory with `<menuId>.json` files for the demo | Resolved from the repo's `examples/menus` |

## Repository layout

```text
voice-kiosk/
├── apps/demo/                 Next.js 16 kiosk UI and API routes
├── packages/core/             Domain, ports, and use cases (no runtime dependencies)
├── packages/adapters/         Provider, file, memory, and rule-based adapters
├── packages/evals/            Utterance cases, runner, report, and CLI
├── examples/menus/            Sample menu: mocha-house.json
├── .env.example
└── package.json               npm workspaces and root scripts
```

## How a turn works

1. A route calls the `KioskSession` inbound port with text or audio.
2. For audio, the `SpeechToText` adapter returns a transcript. `KioskSessionService` then handles the turn the same way as text.
3. The `DecisionModel` picks one intent: `ADD_ITEM`, `MODIFY_ITEM`, `REMOVE_ITEM`, `CONFIRM_ORDER`, `CANCEL_ORDER`, or `OTHER`.
4. `CONFIRM_ORDER` places the order through `OrderSink`. `CANCEL_ORDER` clears the draft. `OTHER` gets a short reply. The other three intents continue to the parser.
5. The `LanguageModel` returns an `OrderPatch` with item ids, option ids, and quantities. It never returns prices.
6. Core `applyPatch` validates every operation against the menu and the current draft. It fills default options, merges identical lines, and keeps the draft unchanged on any error.
7. Core `buildCartView` computes line prices and the subtotal in integer minor units from the menu.
8. The reply text goes to the optional `TextToSpeech` adapter. A speech failure adds a warning and keeps the text reply.

The API routes are `POST /api/session`, `POST /api/turn` (JSON text or multipart audio), `POST /api/confirm`, and `POST /api/cancel`. Errors return `{ "error": { "code", "message" } }` with a user-safe message. Provider details stay in the server log.

## Order patch operations

| Operation | Fields | Meaning |
| --- | --- | --- |
| `addLine` | `itemId`, `quantity`, `optionIds` | Add a line. Identical configurations merge into one line. |
| `setOptions` | `lineId`, `groupId`, `optionIds` | Replace the selections in one option group. |
| `setQuantity` | `lineId`, `quantity` | Set a quantity from 1 to 20. |
| `removeLine` | `lineId` | Remove a line. |

Rules enforced by core:

- Item, option, and quantity values must exist in the menu and be available.
- Option counts must stay within each group's `min` and `max`.
- A group with a `defaultOptionId` fills that option when the group is unselected.
- A patch is atomic. An invalid operation returns an error and leaves the draft unchanged.
- Option ids are unique across the whole menu.

## Menu format

`examples/menus/mocha-house.json` is a sample. `parseMenu` validates the file.

- `Menu`: `id`, `name`, `currency` (three-letter code), `items`, `optionGroups`.
- `MenuItem`: `id`, `name`, `category`, `description?`, `aliases?`, `priceMinor`, `available?`, `optionGroupIds`.
- `OptionGroup`: `id`, `name`, `min`, `max`, `defaultOptionId?`, `options`.
- `MenuOption`: `id`, `name`, `aliases?`, `priceDeltaMinor`, `available?`.

Prices are integers in minor units (paise for INR). `priceDeltaMinor` can be negative: Small is −3000 paise, or −₹30. One `OptionGroup` is shared by all items that list its id.

## Evals

```bash
npm run eval                     # local rule-based adapters, no keys, no network
npm run eval -- --mode live      # Jev + LLM parser; needs keys, makes paid API calls
npm run eval -- --json           # full JSON report
```

`packages/evals/utterances/mocha-house.json` holds the cases. The report prints:

- Cases passed and exact cart match rate
- Clarification rate
- Latency p50 and p95
- Token usage
- Per-case problems

Last local run (2026-12-15):

```text
Cases passed: 10/10
Cart exact match rate: 100.0%
Clarification rate: 9.1% (2/22 turns)
Latency p50: 0 ms, p95: 1 ms
Tokens: 0 input, 0 output
```

Two cases expect a clarification by design: a vague request, and an utterance with two items that the local parser does not split.

## Provider notes and test status

The provider adapters use the endpoints and field names below. Do not change them without checking the provider docs.

- Sarvam STT: `POST https://api.sarvam.ai/speech-to-text`, header `api-subscription-key`, multipart `file`, `model`, `mode=transcribe`. The adapter strips MIME parameters such as `;codecs=opus`, because Sarvam rejects them.
- TypeSafe Jev: `POST https://api.typesafe.ai/v1/systemone`, header `Authorization: Bearer`, body `{ model, state, questions }`. The adapter reads `answers.intent`.
- ElevenLabs TTS: `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128`, header `xi-api-key`, body `{ text, model_id }`.
- LLM parser: `{LLM_BASE_URL}/chat/completions` with Bearer auth. The adapter sends no `response_format` field and reads JSON from the reply text.

Verified live on 2026-12-15:

- Sarvam speech to text with a WAV upload and with a browser `MediaRecorder` recording (`audio/webm;codecs=opus`).
- Jev intent routing for `ADD_ITEM`, `MODIFY_ITEM`, `CONFIRM_ORDER`, and `OTHER`.
- The built demo, from microphone recording through Sarvam and Jev to cart update and order placement.

Covered by tests with fake HTTP responses, but not verified against the live services:

- The OpenAI-compatible LLM parser adapter. No LLM key was used.
- The ElevenLabs text-to-speech adapter. No ElevenLabs key was used.
- Live eval mode (`--mode live`) needs the LLM variables above and did not run.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the demo on port 3000 |
| `npm run build` | Build the demo for production |
| `npm run start` | Serve the production build on port 3000 |
| `npm run typecheck` | Type-check packages, tests, and the demo |
| `npm run lint` | Run ESLint across the repo |
| `npm test` | Run Vitest unit and contract tests |
| `npm run eval` | Run the local utterance evals |

## Limits

- Sessions and placed orders live in process memory. A restart clears them.
- The demo takes no payment. Orders go to an in-memory order sink.
- Sessions are process-local. Do not run several server instances without a shared `SessionStore`.
- Menu questions are not answered in v0. `OTHER` turns get a short guidance reply.
- The local parser handles one item per utterance. It supports add, option change, quantity change, removal, and "another". Complex phrasing needs the LLM parser.
- The microphone recording stops at 30 seconds. The API accepts audio files up to 5 MB.
- The API routes have no authentication. This is a demo, not a storefront deployment.

## License

MIT. See `LICENSE`.
