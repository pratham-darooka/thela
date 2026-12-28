# Quick start

Thela runs in two modes. Without API keys, the local rule-based router and parser handle every order. With keys, Sarvam (speech to text and text to speech), Jev, an OpenAI-compatible LLM, and ElevenLabs can take over through the same ports.

## Requirements

- Node.js 22 or later
- npm

## Run the demo

```bash
npm install
npm run dev
```

Open http://localhost:3000 for the landing page with the embedded live kiosk, or http://localhost:3000/kiosk for the full-screen kiosk. The demo loads the Sadak Chaap seed menu by default. To open the fictional Mocha House sample, run `MENU_ID=mocha-house npm run dev`. Restart the server after you change `MENU_ID`. The full kiosk has a day and night toggle in its footer.

## What the kiosk does

The kiosk has one order pad and one paper order slip. It has no chat window.

- **Type or speak your whole order.** The order pad is the single source of truth. Live typing sends the whole pad text to `/api/compose`. Core replaces the draft with the order that the text describes.
- **Updates as you type.** A completed word applies at once. Keystrokes inside a word coalesce for 200 ms, so one word sends one request. While a request is in flight, only the newest pad text stays queued.
- **Smart matching.** Small typos ("afghani chap") and short names ("lassi") resolve or ask with tappable candidates. Hinglish and Devanagari numbers ("ek", "do", "दो") count as quantities. Two items in one spoken sentence apply in order.
- **Add or remove with words or edits.** Delete words to remove items or add-ons. Use phrases such as `remove the sweet lassi`, `remove it`, `remove one lassi`, `make it two`, `reduce it to one`, `no sweet lassi`, or `remove everything`. Correction fillers such as `actually`, `wait`, and a lone `no` are ignored.
- **Inline clarifications with candidates.** If the pad cannot be read, a prompt appears under the order pad. The prompt waits for a 650 ms quiet beat while you type, or appears at once when you press Enter, tap a chip, pick from the menu, or use voice. When a phrase fits several dishes, the prompt offers real candidates. Tapping one replaces the unclear words in the pad. When part of a request is clear, those items apply first and the prompt asks only about the rest. Use `Put in the order pad` to edit a heard voice phrase.
- **Kitchen notes.** With an LLM key, free-text instructions such as "extra spicy" or "less oil" print on the slip as a line note. Notes never change prices. The local parser does not create notes.
- **Voice, live.** With `SARVAM_API_KEY`, the mic button starts hands-free listening. When speech starts, the kiosk opens one Sarvam Realtime Streaming connection, writes partial transcripts into the read-only order pad, and updates a `Live preview` slip through throttled dry-run parses. After one second of silence, the final transcript applies once through the authoritative turn path and the pad becomes editable again. If the stream fails or stalls, the kiosk sends the recorded clip through the REST fallback. `Pause listening` stops the microphone. Voice utterances are rate limited per visitor and globally to protect the shared key. A rate-limit refusal stops the microphone and shows a clear message with a wait time. Type to keep ordering.
- **Browse the menu.** `Browse menu` opens a searchable sheet with categories, descriptions, prices, and customisations. Pick an item to append its name to the pad and apply it.
- **Import a menu.** `Import menu` opens a dialog. Paste text or upload a PDF, menu photo, text file, or Thela JSON. AI reads items, prices, sizes, and add-ons into Thela format. JSON menus validate locally without AI.
- **Confirm.** `Confirm order` places the order through the `OrderSink` adapter, stamps the slip with the order number, and clears the pad for the next guest. `Start over` clears the pad and the draft. A spoken "confirm" or "cancel" does the same. On phones, a sticky total bar opens the slip in a sheet.

The footer shows which providers are active: voice input, spoken replies, intent router, and order parser.

## Environment variables

Copy `.env.example` to `apps/demo/.env.local` and fill the keys you have. Restart the dev server after a change.

| Variable | Effect when set | Default |
| --- | --- | --- |
| `SARVAM_API_KEY` | Enables live voice input through Sarvam Realtime Streaming with a REST clip fallback, and Sarvam text to speech when `SARVAM_TTS=on` | Off |
| `SARVAM_STT_MODEL` | Sarvam STT model. Realtime streaming needs `saaras:v4`; other models use the REST fallback | `saaras:v4` |
| `SARVAM_STT_LANGUAGE` | Realtime language code (`auto`, `en-IN`, `hi-IN`, `or-IN`, and the other realtime codes) | `auto` |
| `SARVAM_TTS` | Set to `on` to use Sarvam text to speech when `ELEVENLABS_API_KEY` is absent | Off |
| `SARVAM_TTS_MODEL` | Sarvam TTS model | `bulbul:v4-flash` |
| `SARVAM_TTS_SPEAKER` | Voice for the model. V4 and v3 use different names. | `shubh_enhi_ads` for v4 Flash, `shubh` for v3 |
| `SARVAM_TTS_LANGUAGE` | BCP-47 language code for replies | `en-IN` |
| `JEV_API_KEY` | Uses TypeSafe Jev for intent routing | Local rules |
| `JEV_MODEL` | Jev model | `jev-latest` |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Uses an OpenAI-compatible chat completions endpoint for order parsing, kitchen notes, LLM clarifications, and AI menu import. All three are required. | Local parser; AI import off |
| `ELEVENLABS_API_KEY` | Enables spoken replies through ElevenLabs. Takes priority over Sarvam TTS. | Off (Sarvam TTS when on, else text replies only) |
| `ELEVENLABS_VOICE_ID` | ElevenLabs voice | `JBFqnCBsd6RMkjVDRZzb` (docs example voice) |
| `ELEVENLABS_MODEL_ID` | ElevenLabs model | `eleven_multilingual_v2` |
| `MENU_ID` | Menu id for the demo. Any `<id>.json` in the menus directory works. | `sadak-chaap` |
| `MENU_DIR` | Directory with `<menuId>.json` files. Imported menus are written here when set. | Resolved from `examples/menus` |
| `NEXT_PUBLIC_SITE_URL` | Public URL for Open Graph metadata | Derived from Vercel or localhost |
| `VOICE_RATE_LIMIT_PER_MINUTE`, `VOICE_RATE_LIMIT_PER_HOUR` | Per-IP voice utterance limits for the shared Sarvam key. One live utterance spends one credit; a REST fallback clip spends one more | `5` per minute, `20` per hour |
| `VOICE_GLOBAL_LIMIT_PER_HOUR`, `VOICE_GLOBAL_LIMIT_PER_DAY` | Global voice utterance limits for the shared key | `40` per hour, `200` per day |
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

## Next steps

- [Menus and menu import](menus.md)
- [Architecture](architecture.md)
- [Adapters and providers](adapters.md)
- [Evals](evals.md)
- [Deploy](deploy.md)
