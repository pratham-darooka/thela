# Adapters and providers

Every outside service goes through a port in `packages/core`. The demo wires providers in `apps/demo/src/server/runtime.ts` from environment variables. Missing keys turn on the local fallback instead of breaking the demo.

## Provider endpoints

Do not change these shapes without checking the provider documentation.

| Adapter | Endpoint | Auth and body | Notes |
| --- | --- | --- | --- |
| Sarvam speech to text | `POST https://api.sarvam.ai/speech-to-text` | Header `api-subscription-key`. Multipart `file`, `model`, `mode=transcribe`. | Strips MIME parameters such as `;codecs=opus` because Sarvam rejects them. |
| TypeSafe Jev intent router | `POST https://api.typesafe.ai/v1/systemone` | Header `Authorization: Bearer`. Body `{ model, state, questions }`. | Reads `answers.intent`. |
| ElevenLabs text to speech | `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128` | Header `xi-api-key`. Body `{ text, model_id }`. | Returns MP3 bytes. Playback pauses voice detection. |
| LLM order parser | `{LLM_BASE_URL}/chat/completions` | Bearer auth. Body `{ model, messages, temperature: 0 }`. | Input JSON has a `mode` field: `utterance` or `compose`. No `response_format` field is sent. Reads JSON from the reply text. Timeout 20 s. |
| LLM menu drafter | `{LLM_BASE_URL}/chat/completions` | Bearer auth. Body `{ model, messages, temperature: 0 }`. | Text menus send a JSON user message. Menu photos add `image_url` parts with `data:<mime>;base64,...` URLs. Timeout 90 s. |

## Local fallbacks

| Port | Live adapter | Local fallback |
| --- | --- | --- |
| `SpeechToText` | `SarvamSpeechToText` | None. The mic button stays off without `SARVAM_API_KEY`. |
| `DecisionModel` | `JevDecisionModel` | `RuleBasedDecisionModel` |
| `LanguageModel` | `LlmLanguageModel` | `RuleBasedLanguageModel` |
| `TextToSpeech` | `ElevenLabsTextToSpeech` | None. Replies stay text. |
| `MenuDrafter` | `LlmMenuDrafter` | None. AI menu import is off. Thela JSON still imports. |
| `MenuCatalog` | `ThelaMenuCatalog` in the demo | Reads seed and imported menu files. |
| `SessionStore` | `InMemorySessionStore` | Process memory. |
| `OrderSink` | `InMemoryOrderSink` | Process memory. No payment. |

## Local parser rules

The local `RuleBasedLanguageModel` handles both modes with zero dependencies.

- **Utterance mode:** one item per phrase. Supports add, option change, quantity change, removal, and "another". Option phrases resolve against the groups of the matched item or the open line. A named item without a change verb is an add, so terse phrases such as "full afghani chaap" work. Two separate items joined by "and" get a clarification in voice turns.
- **Compose mode:** splits the pad on commas, periods, semicolons, "&", "+", and the connectors "and", "plus", "also", and "then". A phrase after "with" stays an add-on when it has no quantity or command of its own and matches an option of the current item. Each chunk runs against the draft built by the earlier chunks.
- **Destructive phrases:** `remove`, `delete`, `cancel`, `take off`, `drop`, `hold`, `minus`, `without`, `no`, and `no more`. `remove it`, `cancel that`, and `remove the last item` remove the last line. `remove everything` or `remove the order` removes every line. If the named item is in the order, the rule removes the named add-on when one is given, or the line otherwise.
- **Corrections:** `make it two`, `set it to one`, `reduce it to one`, `another`, and `one more`. Filler words such as `actually`, `wait`, `hold on`, `sorry`, `okay`, `please`, `scratch that`, and a lone `no` or `nope` are dropped before rules run.

Complex free-form phrasing needs the LLM parser.

## How to add an adapter

1. Define the port method and types in `packages/core/src/ports/outbound.ts`.
2. Implement the adapter in `packages/adapters/src/<provider>/`.
3. Map transport failures to `ProviderError` and bad model output to `ModelOutputError`. Keep secrets out of messages.
4. Wire it in `apps/demo/src/server/runtime.ts` behind an environment variable. Keep the local fallback.
5. Add unit tests with a fake fetch. Then add a live note below.

## Live verification notes

Verified live on 2026-12-15 and 2026-12-16 with synthetic speech clips from the macOS `say` command, sent as WAV uploads and through a Chromium fake microphone:

- Sarvam speech to text with WAV audio and with a browser `MediaRecorder` recording (`audio/webm;codecs=opus`).
- Jev intent routing for `ADD_ITEM`, `MODIFY_ITEM`, `CONFIRM_ORDER`, and `OTHER`.
- Hands-free voice on the Sadak Chaap seed menu. `Start voice ordering` found the start and end of the utterance, sent the clip, and wrote the transcript into the order pad with no Send action. "I'd like a full afghani chaap with a sweet lassi" gave Afghani Chaap (bestseller) with Full (12pcs) and Sweet Lassi for ₹598.
- Typing `, make it two` at the end of the same pad rewrote the order to ₹1,196. `Confirm order` returned an order number and emptied the pad.

Verified live on 2026-12-16 with an OpenAI-compatible endpoint (Groq, `openai/gpt-oss-120b`):

- Order parsing with the LLM parser. On an imported Cafe Tara menu, "two masala chai and an order of masala fries" gave 2× Masala Chai and 1× Masala Fries for ₹420.
- AI menu import in the demo dialog. Pasted text for Cafe Tara produced 7 items, 5 option groups, and 10 options in 2.7 s, saved the menu to `data/menus`, and switched the kiosk to it.

Verified on 2026-12-16 for menu import with an OpenRouter free endpoint (`openrouter/free`) through the CLI:

- Text menu import read a sample 7-item menu into Thela JSON with variants and add-on groups.
- Photo menu import read a PNG menu image with 7 items, 7 option groups, and 10 options. Variants and add-ons came through with the correct prices.
- Free models vary from run to run. One run missed a simple item and another missed one variant. One free request took 73 s and one timed out at 90 s. Pay for a stronger model for production imports.

Covered by tests with fake HTTP responses, but not verified against the live services:

- The ElevenLabs text-to-speech adapter and reply playback. No ElevenLabs key was used. The listening pause during reply playback did not run live.
- Live eval mode (`npm run eval -- --mode live`) needs the LLM variables and did not run.

PDF text extraction is covered by a unit test with a real one-page PDF fixture.
