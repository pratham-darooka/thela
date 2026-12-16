# Quick start

Thela runs in two modes. Without API keys, the local rule-based router and parser handle every order. With keys, Sarvam, Jev, an OpenAI-compatible LLM, and ElevenLabs can take over through the same ports.

## Requirements

- Node.js 22 or later
- npm

## Run the demo

```bash
npm install
npm run dev
```

Open http://localhost:3000. The demo loads the Sadak Chaap seed menu by default. To open the fictional Mocha House sample, run `MENU_ID=mocha-house npm run dev`. Restart the server after you change `MENU_ID`.

## What the kiosk does

The kiosk has one order pad and one order preview. It has no chat window.

- **Type or speak your whole order.** The order pad is the single source of truth. The prefix sends the whole pad text to `/api/compose`. Core replaces the draft with the order that the text describes.
- **Updates as you type.** A completed word applies at once. Keystrokes inside a word coalesce for 200 ms, so one word sends one request. While a request is in flight, only the newest pad text stays queued.
- **Add or remove with words or edits.** Delete words to remove items or add-ons. Use phrases such as `remove the sweet lassi`, `remove it`, `cancel the sweet lassi`, `make it two`, `reduce it to one`, `no sweet lassi`, or `remove everything`. Correction fillers such as `actually`, `wait`, and a lone `no` are ignored.
- **Inline clarifications.** If the pad cannot be read, a prompt appears directly under the order pad. Partial words never flash errors while you type. The prompt waits for a 650 ms quiet beat, or appears at once when you press Enter, tap a chip, pick from the menu, or use voice. Use `Put in the order pad` to edit a heard voice phrase.
- **Voice.** With `SARVAM_API_KEY`, the mic button starts hands-free listening. The kiosk detects speech, sends the clip after one second of silence, and appends an applied transcript to the order pad. `Pause listening` stops the microphone. Voice clips are rate limited per visitor and globally to protect the shared key. A blocked clip stops the microphone and shows a clear message with a wait time. Type to keep ordering.
- **Browse the menu.** `Browse menu` opens a searchable drawer with categories, descriptions, prices, and customisations. Pick an item to append its name to the pad and apply it.
- **Import a menu.** `Import menu` opens a dialog. Paste text or upload a PDF, menu photo, text file, or Thela JSON. AI reads items, prices, sizes, and add-ons into Thela format. JSON menus validate locally without AI.
- **Confirm.** `Confirm order` places the order through the `OrderSink` adapter and empties the pad for the next guest. `Start over` clears the pad and the draft. A spoken "confirm" or "cancel" does the same.

The footer shows which providers are active: voice input, spoken replies, intent router, and order parser.

## Environment variables

Copy `.env.example` to `apps/demo/.env.local` and fill the keys you have. Restart the dev server after a change.

| Variable | Effect when set | Default |
| --- | --- | --- |
| `SARVAM_API_KEY` | Enables voice input through Sarvam speech to text | Off |
| `SARVAM_STT_MODEL` | Sarvam STT model | `saaras:v4` |
| `JEV_API_KEY` | Uses TypeSafe Jev for intent routing | Local rules |
| `JEV_MODEL` | Jev model | `jev-latest` |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Uses an OpenAI-compatible chat completions endpoint for order parsing and AI menu import. All three are required. | Local parser; AI import off |
| `ELEVENLABS_API_KEY` | Enables spoken replies through ElevenLabs | Off (text replies only) |
| `ELEVENLABS_VOICE_ID` | ElevenLabs voice | `JBFqnCBsd6RMkjVDRZzb` (docs example voice) |
| `ELEVENLABS_MODEL_ID` | ElevenLabs model | `eleven_multilingual_v2` |
| `MENU_ID` | Menu id for the demo. Any `<id>.json` in the menus directory works. | `sadak-chaap` |
| `MENU_DIR` | Directory with `<menuId>.json` files. Imported menus are written here when set. | Resolved from `examples/menus` |
| `NEXT_PUBLIC_SITE_URL` | Public URL for Open Graph metadata | Derived from Vercel or localhost |
| `VOICE_RATE_LIMIT_PER_MINUTE`, `VOICE_RATE_LIMIT_PER_HOUR` | Per-IP voice clip limits for the shared Sarvam key | `5` per minute, `20` per hour |
| `VOICE_GLOBAL_LIMIT_PER_HOUR`, `VOICE_GLOBAL_LIMIT_PER_DAY` | Global voice clip limits for the shared key | `40` per hour, `200` per day |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Shared voice quota store across server instances. `KV_REST_API_URL` and `KV_REST_API_TOKEN` also work. | In-memory limit per instance |

Never put keys in client code. The demo reads them only in server routes.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the demo on port 3000 |
| `npm run build` | Build the demo for production |
| `npm run start` | Serve the production build on port 3000 |
| `npm run typecheck` | Type-check packages, tests, and the demo |
| `npm run lint` | Run ESLint |
| `npm test` | Run Vitest unit and contract tests |
| `npm run eval` | Run local utterance evals for both menus |
| `npm run import-menu -- --help` | Import any menu to Thela JSON |
| `npm run astryx -- <command>` | Run the Astryx design system CLI |

## Next steps

- [Menus and menu import](menus.md)
- [Architecture](architecture.md)
- [Adapters and providers](adapters.md)
- [Evals](evals.md)
- [Deploy](deploy.md)
