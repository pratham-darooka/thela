# voice-kiosk

Open voice ordering layer for restaurant kiosks. A guest speaks an order. The kiosk updates the cart on screen, confirms it, and sends it to a POS through an adapter. The repository includes a runnable demo with two menus: a Swiggy seed menu for "Sadak Chaap" and the fictional "Mocha House" sample.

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

Open http://localhost:3000. The demo loads the Sadak Chaap seed menu by default. The live order panel sits above the conversation, and the order pad below it keeps the whole order in text. To try the fictional sample menu, run `MENU_ID=mocha-house npm run dev`. Restart the server after you change `MENU_ID`.

The demo works without API keys. In that mode, the local rule-based router and parser handle the ordering flow. Typed text goes into the order pad and applies on its own after a short pause, or at once with Enter. The voice controls appear only when `SARVAM_API_KEY` is set.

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
| `MENU_ID` | Menu id for the demo. Any `<id>.json` in the menus directory works. | `sadak-chaap` |
| `MENU_DIR` | Directory with `<menuId>.json` files for the demo | Resolved from the repo's `examples/menus` |

## How the demo behaves

The kiosk works like a waiter with an order pad. The order panel sits above the conversation. The order pad below the conversation keeps the guest's whole order as text.

- The live order panel shows the order that the pad describes. Each applied change updates the lines, the subtotal, and the item count in place.
- The order pad never clears on its own. When typing pauses for 1.1 seconds, the kiosk reads the whole pad as one complete order and replaces the order above with it. Edit the pad to add, change, or remove items. Clear the pad to clear the order. Enter applies a pending change at once.
- The kiosk reads the pad as a sequence of phrases. Separate items with commas, "and", or "then". A phrase after "with" stays an add-on when it names an option of the current item. Follow-up phrases such as "make it two" or "remove the sweet lassi" work in the same pad. One example: "2 full afghani chaap with sweet lassi, and a chaap tikka roll with roomali".
- There is no Send button. `Confirm order` places the order and empties the pad for the next guest. A spoken "confirm", "that's all", or "place my order" does the same. `Start over` clears the pad and the draft, and a spoken "cancel" does the same.
- `Quick add` chips append their phrase to the end of the pad and apply it at once.
- With `SARVAM_API_KEY`, `Start voice ordering` opens the microphone and listens hands-free. Each finished utterance is transcribed, applied, and added to the pad, so voice and typing update the same order pad. `Pause listening` closes the microphone.
- When `ELEVENLABS_API_KEY` is set, reply speech plays after each turn. Voice detection pauses while a reply plays, so the kiosk does not hear its own reply.

## Repository layout

```text
voice-kiosk/
├── apps/demo/                 Next.js 16 kiosk UI and API routes
├── packages/core/             Domain, ports, and use cases (no runtime dependencies)
├── packages/adapters/         Provider, file, memory, and rule-based adapters
├── packages/evals/            Utterance cases, runner, report, and CLI
├── examples/menus/            sadak-chaap.json (Swiggy seed data) and mocha-house.json (fictional sample)
├── .env.example
└── package.json               npm workspaces and root scripts
```

## Seed menu: Sadak Chaap

`examples/menus/sadak-chaap.json` is test seed data from the Swiggy page for the Sadak Chaap outlet in Powai, Mumbai.

- Source: `https://www.swiggy.com/city/mumbai/sadak-chaap-powai-rest444878` (restaurant id 444878)
- Fetched: 2026-12-15
- Contents: 220 items in 15 categories, 377 option groups, and 1083 options

The file maps every customisation that Swiggy lists for these items:

- 34 items have a required single-select variant group, `Quantity` or `Portion`. The item price is the default variant price. The other choice is a price delta: Afghani Chaap (bestseller) is ₹259 for Half (6pcs), and Full (12pcs) adds ₹200.
- 122 items have add-on groups. Each group keeps its Swiggy name (`Choice Of Roll`, `Beverages`, `Extras`, and others), its choices, its prices, and its maximum count. All add-on groups are optional.
- Free add-on choices have a price delta of 0.
- 5 Meal For One items are sold out on Swiggy. They stay in the file with `"available": false`.
- Swiggy lists one biryani under "Recommended" and again under "Biryani, Rice & Pulav". The seed file keeps it once, under the real category.
- Group ids and option ids include the item id, so every option id is unique across the menu and belongs to one item.
- Item aliases drop bracketed text such as "(bestseller)" and extend "Spl" to "Special". Option aliases drop quantities such as "(6pcs)" or "[300 Ml]". Then "full", "half", and "sweet lassi" match in speech.

The seed file has a `source` object with the provider, URL, outlet, and fetch date. The demo shows this note under the Menu heading. The Menu card groups items by category in collapsible sections. Each item lists its own customisations with price deltas.

Swiggy prices and availability change. This file is a snapshot for testing, not a live price feed.

## How a turn works

1. A route calls the `KioskSession` inbound port with text or audio.
2. For audio, the `SpeechToText` adapter returns a transcript. `KioskSessionService` then handles the turn the same way as text.
3. The `DecisionModel` picks one intent: `ADD_ITEM`, `MODIFY_ITEM`, `REMOVE_ITEM`, `CONFIRM_ORDER`, `CANCEL_ORDER`, or `OTHER`.
4. `CONFIRM_ORDER` places the order through `OrderSink`. `CANCEL_ORDER` clears the draft. `OTHER` gets a short reply. The other three intents continue to the parser.
5. The `LanguageModel` returns an `OrderPatch` with item ids, option ids, and quantities. It never returns prices.
6. Core `applyPatch` validates every operation against the menu and the current draft. It fills default options, merges identical lines, and keeps the draft unchanged on any error.
7. Core `buildCartView` computes line prices and the subtotal in integer minor units from the menu.
8. The reply text goes to the optional `TextToSpeech` adapter. A speech failure adds a warning and keeps the text reply.

The typed order pad takes a different path. `POST /api/compose` calls `composeText` with the full pad text. It skips the intent router. The `LanguageModel` runs with mode `compose` and an empty draft, and the result replaces the draft. Empty text clears the draft. A parse error or menu rule error keeps the previous draft and returns a clarification. Voice turns still use the steps above, and the demo appends an applied voice transcript to the pad.

The API routes are `POST /api/session`, `POST /api/turn` (JSON text or multipart audio), `POST /api/compose`, `POST /api/confirm`, and `POST /api/cancel`. Errors return `{ "error": { "code", "message" } }` with a user-safe message. Provider details stay in the server log.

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

`examples/menus/mocha-house.json` is a small fictional sample. `examples/menus/sadak-chaap.json` is the larger seed menu. `parseMenu` validates both files.

- `Menu`: `id`, `name`, `currency` (three-letter code), `items`, `optionGroups`, `source?`.
- `MenuSource`: `provider`, `url`, `outlet?`, `fetchedAt`, `note?`.
- `MenuItem`: `id`, `name`, `category`, `description?`, `aliases?`, `priceMinor`, `available?`, `optionGroupIds`.
- `OptionGroup`: `id`, `name`, `min`, `max`, `defaultOptionId?`, `options`.
- `MenuOption`: `id`, `name`, `aliases?`, `priceDeltaMinor`, `available?`.

Prices are integers in minor units (paise for INR). `priceDeltaMinor` can be negative: Small is −3000 paise, or −₹30. One `OptionGroup` is shared by all items that list its id. A real menu with per-item customisations uses one group per item and keeps the item id in the group id.

## Evals

```bash
npm run eval                                                   # every file in packages/evals/utterances
npm run eval -- --utterances packages/evals/utterances/sadak-chaap.json
npm run eval -- --mode live                                    # Jev + LLM parser; needs keys, makes paid API calls
npm run eval -- --json                                         # JSON array of reports
```

`packages/evals/utterances/` holds one file per menu. `mocha-house.json` has 10 cases. `sadak-chaap.json` has 7 cases: variant change and quantity, a terse phrase with an option, a roll choice with a standalone drink, biryani add-ons, preparation and add-on changes, a sold-out item, and two separate items in one sentence. Each report prints:

- Cases passed and exact cart match rate
- Clarification rate
- Latency p50 and p95
- Token usage
- Per-case problems

Last local run (2026-12-16):

```text
voice-kiosk evals (local mode, menu mocha-house)
Cases passed: 10/10
Cart exact match rate: 100.0%
Clarification rate: 9.1% (2/22 turns)
Latency p50: 0 ms, p95: 2 ms
Tokens: 0 input, 0 output

voice-kiosk evals (local mode, menu sadak-chaap)
Cases passed: 7/7
Cart exact match rate: 100.0%
Clarification rate: 11.1% (2/18 turns)
Latency p50: 5 ms, p95: 11 ms
Tokens: 0 input, 0 output
```

Local latency depends on the machine. Clarified turns are expected in four cases: a vague request, two separate items in one sentence in each menu, and a sold-out item.

## Provider notes and test status

The provider adapters use the endpoints and field names below. Do not change them without checking the provider docs.

- Sarvam STT: `POST https://api.sarvam.ai/speech-to-text`, header `api-subscription-key`, multipart `file`, `model`, `mode=transcribe`. The adapter strips MIME parameters such as `;codecs=opus`, because Sarvam rejects them.
- TypeSafe Jev: `POST https://api.typesafe.ai/v1/systemone`, header `Authorization: Bearer`, body `{ model, state, questions }`. The adapter reads `answers.intent`.
- ElevenLabs TTS: `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128`, header `xi-api-key`, body `{ text, model_id }`.
- LLM parser: `{LLM_BASE_URL}/chat/completions` with Bearer auth. The input JSON has a `mode` field: `utterance` for one spoken phrase or `compose` for the whole order pad. The adapter sends no `response_format` field and reads JSON from the reply text.

Verified live on 2026-12-15 and 2026-12-16 with synthetic speech clips from the macOS `say` command, sent as WAV uploads and through a Chromium fake microphone:

- Sarvam speech to text with WAV audio and with a browser `MediaRecorder` recording (`audio/webm;codecs=opus`).
- Jev intent routing for `ADD_ITEM`, `MODIFY_ITEM`, `CONFIRM_ORDER`, and `OTHER`.
- Hands-free voice on the Sadak Chaap seed menu. `Start voice ordering` found the start and end of the utterance, sent the clip, and wrote the transcript into the order pad with no Send action. "I'd like a full afghani chaap with a sweet lassi" gave Afghani Chaap (bestseller) with Full (12pcs) and Sweet Lassi for ₹598.
- Typing ", make it two" at the end of the same pad applied on its own and rewrote the order to ₹1,196. `Confirm order` returned an order number and emptied the pad.

Covered by tests with fake HTTP responses, but not verified against the live services:

- The OpenAI-compatible LLM parser adapter. No LLM key was used.
- The ElevenLabs text-to-speech adapter and reply playback. No ElevenLabs key was used. The listening pause during reply playback did not run live.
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
| `npm run eval` | Run the local utterance evals for both menus |

## Limits

- Sessions and placed orders live in process memory. A restart clears them.
- The demo takes no payment. Orders go to an in-memory order sink.
- Sessions are process-local. Do not run several server instances without a shared `SessionStore`.
- `MENU_ID` is read once per server process. Restart the server after you change it.
- Menu questions are not answered in v0. `OTHER` turns get a short guidance reply.
- The local parser handles one item per phrase. It supports add, option change, quantity change, removal, and "another". Option phrases resolve against the groups of the matched item or open line. Phrases after "with" attach as add-ons when the item has a matching option. Two separate items joined by "and" get a clarification in voice turns. A named item without a change verb is an add, so terse phrases such as "full afghani chaap" work.
- In compose mode, the local parser splits the order pad on commas, periods, "and", "plus", "then", and "also". A phrase after "with" stays an add-on when it has no quantity or command of its own and matches an option of the current item. Each chunk runs against the draft built by the earlier chunks. Complex phrasing needs the LLM parser.
- The local parser needs aliases for names with bracketed text. The seed file adds them for Sadak Chaap. A new menu needs its own aliases.
- The Swiggy seed menu is a snapshot from 2026-12-15. Prices, availability, and items can change.
- Hands-free voice uses an audio-level threshold to find speech and silence. Loud rooms can send noise clips, and quiet speech can be missed.
- Voice calls the Sarvam speech-to-text endpoint once per utterance. The chat shows no partial transcript while the guest speaks. The order updates after the guest pauses.
- A voice clip is sent after one second of silence, or at 28 seconds if the guest keeps speaking. The API accepts audio files up to 5 MB.
- The API routes have no authentication. This is a demo, not a storefront deployment.

## License

MIT. See `LICENSE`.
