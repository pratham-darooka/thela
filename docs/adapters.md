# Adapters and providers

Every outside service goes through a port in `packages/core`. The demo wires providers in `apps/demo/src/server/runtime.ts` from environment variables. Missing keys turn on the local fallback instead of breaking the demo.

## Provider endpoints

Do not change these shapes without checking the provider documentation.

| Adapter | Endpoint | Auth and body | Notes |
| --- | --- | --- | --- |
| Sarvam speech to text | `POST https://api.sarvam.ai/speech-to-text` | Header `api-subscription-key`. Multipart `file`, `model`, `mode=transcribe`. | Model `saaras:v4` by default. Strips MIME parameters such as `;codecs=opus` because Sarvam rejects them. |
| Sarvam text to speech | `POST https://api.sarvam.ai/text-to-speech` | Header `api-subscription-key`. Body `{ text, language_code, model, speaker, output_audio_codec }`. | Model `bulbul:v4-flash` by default with speaker `shubh_enhi_ads`. `bulbul:v3` defaults to `shubh`. Returns base64 audio in `audios[0]`. Used only when `SARVAM_TTS=on` and no ElevenLabs key is set. |
| TypeSafe Jev intent router | `POST https://api.typesafe.ai/v1/systemone` | Header `Authorization: Bearer`. Body `{ model, state, questions }`. | Reads `answers.intent`. |
| ElevenLabs text to speech | `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128` | Header `xi-api-key`. Body `{ text, model_id }`. | Returns MP3 bytes. Playback pauses voice detection. Takes priority over Sarvam TTS when both are configured. |
| LLM order parser | `{LLM_BASE_URL}/chat/completions` | Bearer auth. Body `{ model, messages, temperature: 0 }`. | Input JSON has `mode` (`utterance` or `compose`), `menu`, `draft`, and optional `feedback`. Output is `{ operations, clarification? }`. Reads JSON from the reply text. Timeout 20 s. |
| LLM menu drafter | `{LLM_BASE_URL}/chat/completions` | Bearer auth. Body `{ model, messages, temperature: 0 }`. | Text menus send a JSON user message. Menu photos add `image_url` parts with `data:<mime>;base64,...` URLs. Timeout 90 s. |

## Local fallbacks

| Port | Live adapter | Local fallback |
| --- | --- | --- |
| `SpeechToText` | `SarvamSpeechToText` | None. The mic button stays off without `SARVAM_API_KEY`. |
| `DecisionModel` | `JevDecisionModel` | `RuleBasedDecisionModel` |
| `LanguageModel` | `LlmLanguageModel` | `RuleBasedLanguageModel` |
| `TextToSpeech` | `ElevenLabsTextToSpeech`, or `SarvamTextToSpeech` when `SARVAM_TTS=on` | None. Replies stay text. |
| `MenuDrafter` | `LlmMenuDrafter` | None. AI menu import is off. Thela JSON still imports. |
| `MenuCatalog` | `ThelaMenuCatalog` in the demo | Reads seed and imported menu files. |
| `SessionStore` | `InMemorySessionStore` | Process memory. |
| `OrderSink` | `InMemoryOrderSink` | Process memory. No payment. |

## Local parser rules

The local `RuleBasedLanguageModel` handles both modes with zero dependencies.

- **One reading for both modes:** a request splits into ordered chunks on commas, periods, semicolons, "&", "+", "aur", and the connectors "and", "plus", "also", and "then". Each chunk runs against the draft built by the earlier chunks, so one spoken sentence can add several items: "I'll take a latte and a brownie". A phrase after "with" stays an add-on when it has no quantity or command of its own and matches an option of the current item.
- **Approximate matching:** when no exact alias fits, tokens are compared with a small edit-distance threshold. "malai chap" resolves to Malai Chaap and "full afghani chap" adds 2× Full Afghani Chaap. A short form that fits several dishes, such as "lassi" or "coffee", asks the guest to choose and returns tappable candidates. Removal prefers the candidate already in the draft, so "remove the lassi" works when Sweet Lassi is on the order.
- **Hinglish and Devanagari numbers:** `ek`, `do`, `teen`, `char`, and the Devanagari forms (`एक`, `दो`, ...) work as quantities. The English helper verb "do" in "do you have a lassi" is not a quantity.
- **Partial orders:** clear chunks are kept and the first unclear chunk becomes a structured clarification. "one full afghani chaap and a pepsi" adds the chaap, then asks about the pepsi with `clarification.partial = true`.
- **Destructive phrases:** `remove`, `delete`, `cancel`, `take off`, `drop`, `hold`, `minus`, `without`, `no`, and `no more`. `remove it`, `cancel that`, and `remove the last item` remove the last line. `remove everything` removes every line. `remove one lassi` lowers a quantity above one instead of dropping the line.
- **Corrections:** `make it two`, `set it to one`, `reduce it to one`, `another`, and `one more`. Filler words such as `actually`, `wait`, `hold on`, `sorry`, `okay`, `please`, `scratch that`, and a lone `no` or `nope` are dropped before rules run.
- **Clarifications:** the parser returns `{ message, reason, sourceText, candidates }`. Reasons are `AMBIGUOUS_ITEM`, `UNKNOWN_ITEM`, or `OTHER` (plus the LLM-only reasons below). Each candidate has a real item id, a label, and a phrase.

The LLM parser uses the same patch contract and can do more:

- **Kitchen notes:** `addLine` takes an optional `note`, and `setNote` changes or clears a note on a line. Notes are single-line strings up to 120 characters and never change the price. The local parser does not create notes.
- **Clarifications with context:** the model can return clear operations plus a clarification, for example "Added 2 Afghani Chaap. Which lassi did you mean?". It also uses `AMBIGUOUS_OPTION`, `INVALID_OPTIONS`, and `PARTIAL_ORDER`.
- **Self-repair:** malformed replies get one correction round inside the adapter. A patch that breaks a menu rule gets one retry from core with the rejection reason in `feedback`.
- **Large menus:** above 120 items, the prompt carries a shortlist of matching dishes, draft items, and their option groups instead of the whole menu.

The demo resolves a clarification candidate by replacing `sourceText` in the pad when it appears there, or by appending the candidate phrase.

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

- The ElevenLabs and Sarvam text-to-speech adapters and reply playback. No TTS key was used. The listening pause during reply playback did not run live.
- Live eval mode (`npm run eval -- --mode live`) needs the LLM variables and did not run.
- LLM clarifications, kitchen notes, the two retry rounds, and the large-menu shortlist are covered by fake-HTTP tests only. Run a live eval before you depend on them.

PDF text extraction is covered by a unit test with a real one-page PDF fixture.
