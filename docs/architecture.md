# Architecture

Thela uses ports and adapters. `packages/core` holds the domain, ports, and use cases. Every outside service arrives through a port and has an adapter. The core has zero runtime dependencies.

```mermaid
flowchart LR
  subgraph Driving["Driving adapters"]
    Web["Next.js demo routes and UI"]
    CLI["import-menu CLI"]
  end
  subgraph Core["packages/core (pure TypeScript)"]
    In["Inbound ports: KioskSession, MenuImportService"]
    UC["KioskSessionService, MenuImportService"]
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

## Packages

| Package | Role |
| --- | --- |
| `packages/core` | Domain types, `parseMenu`, `applyPatch`, `buildCartView`, ports, `KioskSessionService`, `MenuImportService`, `buildMenuFromDraft` |
| `packages/adapters` | Sarvam REST and realtime speech to text, voice stream relay, text to speech, Jev, ElevenLabs, LLM parser, LLM menu drafter, file menu catalog, in-memory store and sink, local rule-based router and parser, menu file reader, import CLI |
| `packages/evals` | Utterance files, runner, report formatter, CLI |
| `apps/demo` | Next.js 16 editorial coffee counter, `/kiosk`, API routes, local WebSocket server, runtime wiring, Thela Coffee UI |

## One voice or typed utterance

1. A route calls `KioskSession.submitText` or `submitAudio`.
2. For REST audio, the `SpeechToText` adapter returns a transcript. The turn then follows the text path. The live streaming path is described under [Real-time voice](#real-time-voice).
3. The `DecisionModel` picks one intent: `ADD_ITEM`, `MODIFY_ITEM`, `REMOVE_ITEM`, `CONFIRM_ORDER`, `CANCEL_ORDER`, or `OTHER`.
4. `CONFIRM_ORDER` places the order through `OrderSink`. `CANCEL_ORDER` clears the draft. `OTHER` gets a short reply. The other three intents continue to the parser.
5. The `LanguageModel` returns a `ProposedPatch`: an `OrderPatch` with item ids, option ids, quantities, and optional kitchen notes, plus an optional `clarification`. It never returns prices.
6. `applyPatch` validates every operation against the menu and the current draft. It fills default options, merges identical lines, and keeps the draft unchanged on any error. A patch that breaks a menu rule gets one retry with the rejection reason as `feedback`.
7. Clear operations in a patch that also carries a `clarification` are applied first. The turn returns status `clarified` with `clarification.partial = true`, the updated draft is stored, and the reply text is the clarification message. A clarification without operations leaves the draft unchanged.
8. `buildCartView` computes line prices and the subtotal in integer minor units from the menu. Notes never change prices.
9. The reply text goes to the optional `TextToSpeech` adapter. A speech failure adds a warning and keeps the text reply.

### Clarifications

`TurnResult.clarification` carries a structured question: `reason`, optional `sourceText`, and `candidates` (each with a real id, a label, and a phrase). For `AMBIGUOUS_LINE`, the question names the action (`Which Flat White should I remove?`) and candidate labels show option values that differ between the matching lines, including a default such as `No Sugar`. The demo shows candidates under the question, offers `Keep both` for removals, and hides the suggestion chips until the question is resolved. Reasons are `AMBIGUOUS_ITEM`, `AMBIGUOUS_LINE`, `UNKNOWN_ITEM`, `AMBIGUOUS_OPTION`, `INVALID_OPTIONS`, `PARTIAL_ORDER`, and `OTHER`. The local parser and the LLM parser both return clarifications through `ProposedClarification`.

### Focus, line references, and no-change turns

- `OrderDraft.focusLineId` names the line most recently added, changed, or referenced. `applyPatch` sets it to the last affected line, repairs it to a neighbor when the focused line is removed, and clears it on cancel, confirm, or a new session. `CartView.focusLineId` exposes the resolved focus.
- Follow-ups resolve against the draft. `it`, `that`, and `the last one` mean the focused line, or the last line only when no focus exists. `the first one`, `the second one`, and other ordinals mean the 1-based line in display order. An explicit item name with several matching lines returns `AMBIGUOUS_LINE`; candidate ids are line ids and candidate phrases are complete instructions such as `Remove the first one`.
- `KioskSessionService` stores an `AMBIGUOUS_LINE` question as `pendingChoice` on the session. The next utterance, such as `the first one`, a candidate label, or a candidate phrase, skips the intent router and passes the pending choice to the parser. The parser replays the earlier instruction against the chosen line. `previewText` never saves the draft, focus, or pending choice. Compose candidate taps replace the unclear chunk in the pad and rebuild the order from text.
- Compose mode still rebuilds the draft from empty and recomputes focus from the sequential phrases. Removing words removes lines, and focus comes only from the visible pad text.
- Both `RuleBasedLanguageModel` and `LlmLanguageModel` receive the focused draft and any pending choice and follow the same rules. `another`, `one more`, and `again` copy the target line's item, options, and note. `Make it two` sets the target line's quantity. Ordinal words in `the second one` are line references, not another commands.
- A valid patch whose resulting lines equal the previous lines returns status `unchanged`. In utterance mode this compares against the stored draft. In compose mode it compares the rebuilt draft with the draft it replaces. The reply states no change and never `Order updated`.
- The demo computes suggestions with `coffeeSuggestions(cart)`. Empty carts get starters. Non-empty carts get a quantity phrase for the focused line plus coffee follow-ups that start with `Add` and add a line or increment the matching line. The quantity phrase only goes up and is omitted at the menu maximum. A line that already has quantity 2 offers `Make it four`, never `Make it two`. A suggestion that still changes nothing leaves the pad and slip untouched, drops that chip, and sets the visible status and live region to one no-change message (`suggestionResultMessage`).

## The order pad (compose mode)

Typed pad text takes a different path from one spoken utterance.

- `POST /api/compose` calls `KioskSession.composeText(sessionId, text)`.
- It skips the intent router because pad text is always an order instruction.
- The `LanguageModel` runs with mode `compose` and an empty draft.
- The returned patch replaces the draft. Empty text clears the draft.
- A parse error or menu rule error keeps the previous draft and returns a clarification.

Because the pad is read as one complete order, edits are naturally additive and destructive. Removing words removes items or add-ons. Follow-up phrases in the same pad, such as `make it two` or `remove the sweet lassi`, run in sequence against the draft built by earlier phrases.

```mermaid
sequenceDiagram
  participant Guest
  participant Pad as Order pad
  participant Compose as /api/compose
  participant Core as KioskSessionService
  participant Parser as LanguageModel
  Guest->>Pad: types "2 full afghani chaap with sweet lassi"
  Pad->>Compose: newest pad text (debounced per word, latest wins)
  Compose->>Core: composeText(sessionId, text)
  Core->>Parser: proposePatch(mode: compose, draft: empty)
  Parser-->>Core: OrderPatch with item and option ids
  Core->>Core: applyPatch + buildCartView
  Core-->>Pad: TurnResult with cart
  Pad->>Guest: Order preview shows 2× Afghani Chaap + Sweet Lassi, ₹1,196
```

### Live typing rules

- A completed word (space or punctuation) applies at once. Keystrokes inside a word coalesce for 200 ms.
- Only one compose request runs at a time. The client keeps only the newest pad text queued while a request is in flight, so stale responses never win.
- A compose clarification waits for a 650 ms quiet beat while typing. Enter, quick-add chips, menu picks, and voice actions show it at once.
- Confirm is disabled while the pad has pending text, is applying, or has an unresolved clarification. The placed order always matches the pad.

## Real-time voice

The microphone streams one utterance at a time. Client voice activity detection (VAD) decides when speech starts and ends, so an idle room microphone is never sent to Sarvam.

```mermaid
sequenceDiagram
  participant Guest
  participant Pad as Kiosk pad
  participant Stream as /api/voice/stream
  participant Sarvam as Sarvam Realtime WS
  participant Preview as /api/preview
  participant Turn as /api/turn
  Guest->>Pad: speaks
  Pad->>Stream: 16 kHz mono linear16 PCM frames
  Stream->>Sarvam: audio_input frames
  Sarvam-->>Stream: transcript.partial
  Stream-->>Pad: partial text
  Pad->>Pad: live transcript in the pad
  Pad->>Preview: dry-run partial (320 ms spacing, latest wins)
  Preview-->>Pad: applied + preview cart
  Sarvam-->>Stream: transcript.final
  Stream-->>Pad: final text and close
  Pad->>Turn: submitText(final)
  Turn-->>Pad: authoritative cart, clarification, or order
```

- On confirmed speech, the kiosk opens one WebSocket per utterance and queues about 500 ms of pre-roll PCM so the first word is not clipped. An `AudioWorklet` converts the microphone to 16 kHz mono linear16 PCM, with a `ScriptProcessorNode` fallback and linear resampling when the audio context runs at another rate. A parallel `MediaRecorder` clip stays ready for fallback.
- The relay opens one Sarvam Realtime Streaming session with `model=saaras:v4`, `stream_type=fast`, `mode=transcribe`, `endpointing=vad`, `encoding=linear16`, `sample_rate=16000`, `silence_duration_ms=800`, and menu item names as `keyterms`. The API key stays on the server.
- `transcript.partial` events update the live transcript inside the order pad. The pad is read-only while an utterance is live or committing. Confirm and Start over stay disabled.
- The client calls `/api/preview` at most once every 320 ms with one request in flight. `KioskSessionService.previewText` runs the same router and parser against the current draft without saving, placing, or speaking. A result with `applied: true` shows its cart on the slip with the `Live preview` label. Stale responses are ignored, and an unclear partial keeps the last good preview.
- On client silence, a 28-second cap, or a provider `transcript.final`, the client sends stop and waits up to 2.6 seconds for the final transcript. The relay asks Sarvam to end the session, forwards the final, and closes the socket. The relay also caps one utterance at 30 seconds, 16,000 bytes per audio frame, 8 seconds to open, 20 seconds idle, and 2.5 seconds to drain.
- The final transcript goes to `POST /api/turn` as JSON. That call is the only voice mutation: it runs the intent router, `applyPatch`, saves the draft, and can confirm or clear the order. The client clears the live preview only after that result.
- A stream failure, stall, provider error, or close without a final transcript discards the live preview and sends the recorded clip to the REST path (`POST /api/turn` multipart). A rate-limit or not-configured refusal stops the microphone and shows the message instead of retrying. Only this fallback path can spend a second voice quota credit.
- Local `npm run dev` and `npm run start` use `apps/demo/server.ts`. It upgrades `/api/voice/stream` and passes all other upgrades (HMR) to Next.js. On Vercel, `apps/demo/src/app/api/voice/stream/route.ts` uses `upgradeWebSocket` from `@vercel/functions`; `next build` is unchanged. Both call `attachVoiceStream` in `packages/adapters`.

### Final voice turns in the pad

When the final voice turn applies, the demo strips trailing punctuation and appends the transcript to the pad. The pad text is marked as applied, so live compose does not send it again. A partial clarification also writes the phrase into the pad, because its clear items are already in the draft. A spoken confirm or cancel empties the pad. A clarified voice phrase with no applied items leaves the pad unchanged and shows the heard phrase inline with `Put in the order pad`. Tapping a clarification candidate replaces `sourceText` in the pad when it appears there, or appends the candidate phrase.

## Menu import

```mermaid
flowchart LR
  Input["Pasted text, PDF, image, .txt, .md, or .json"] --> Read["parseMenuUpload"]
  Read -->|.json| Validate["parseMenu"]
  Read -->|text or PDF text or images| Draft["MenuDrafter: LlmMenuDrafter"]
  Draft --> Build["buildMenuFromDraft: ids, aliases, variant deltas"]
  Build --> Validate
  Validate --> Save["Menu catalog save (memory + data/menus)"]
```

- `MenuImportService` calls the `MenuDrafter`, builds a menu, and validates it.
- `buildMenuFromDraft` assigns stable ids, derives speech aliases, turns absolute variant prices into deltas from the default variant, and clamps add-on limits.
- If validation fails, the service sends the reason back to the drafter and tries one more time.
- The demo stores imported menus in memory and writes them to `data/menus` (or `MENU_DIR`) when the filesystem is writable.

## Order patch operations

| Operation | Fields | Meaning |
| --- | --- | --- |
| `addLine` | `itemId`, `quantity`, `optionIds`, optional `note` | Add a line. Identical item, options, and note merge into one line. |
| `setOptions` | `lineId`, `groupId`, `optionIds` | Replace the selections in one option group. |
| `setQuantity` | `lineId`, `quantity` | Set a quantity from 1 to 20. |
| `setNote` | `lineId`, `note` | Set, replace, or clear (empty string) the kitchen note on a line. |
| `removeLine` | `lineId` | Remove a line. |

Core enforces these rules:

- Item, option, and quantity values must exist in the menu and be available.
- Option counts stay within each group's `min` and `max`.
- A group with a `defaultOptionId` fills that option when the group is unselected.
- Notes are single-line text up to 120 characters. Control characters become spaces. Notes never affect price.
- A patch is atomic. An invalid operation returns an error and leaves the draft unchanged.
- Option ids are unique across the whole menu.

## Demo API routes

| Route | Purpose |
| --- | --- |
| `POST /api/session` | Start a session. Optional JSON body `{ "menuId": string }`. Returns the session and full menu. |
| `POST /api/turn` | One voice or typed utterance. JSON text or multipart audio. Both live voice finals and clip fallbacks end here. Multipart audio checks the voice quota and returns 429 with `Retry-After` when spent. |
| `POST /api/preview` | Dry-run a partial voice transcript against the current draft. Never persists, places, or speaks. |
| `GET /api/voice/stream` | WebSocket upgrade for live speech to text. The relay checks the voice quota, streams PCM to Sarvam, and returns partial and final transcripts. |
| `POST /api/compose` | Replace the draft from the full order pad text. |
| `POST /api/confirm` | Place the order through the `OrderSink`. |
| `POST /api/cancel` | Clear the draft. |
| `GET /api/menus` | List seed and imported menus. |
| `POST /api/menus/import` | Import a menu from multipart form data: `text` or `file`, plus optional `name`, `currency`, `outlet`, `sourceUrl`, `notes`. |

Errors return `{ "error": { "code", "message" } }` with a user-safe message. Provider details stay in the server log.

## Demo UI

- The design system is **Thela Coffee**: a high-end editorial counter. A dark walnut room (`#1B1410`, `#15100C`) holds the hero and closing band. A lit limestone counter (`#EAE0D1`) holds the menu, order pad, and paper slip. Espresso ink (`#221913`) carries light-surface text, ivory (`#F3E9DA`) carries dark-surface text, and brass (`#C6975A`, `#7A5326` on light) is the only accent.
- Tokens live in `apps/demo/src/app/globals.css` and map to Tailwind v4 utilities. Labels stay sentence case. There are no tracked capitals, eyebrows, gradients, glows, or emoji icons.
- Fonts load through `next/font/google`: Fraunces for display and drink names, Hanken Grotesk for controls and body copy, and Space Mono only for prices, receipt metadata, and order numbers.
- `apps/demo/src/components/coffee/coffee-site.tsx` is the page at `/`: quiet header, dark hero with copy and a pointer-reactive Hairline `Sieve` brewer, lit stone counter, closing open-source band, and credits footer.
- `apps/demo/src/components/coffee/coffee-counter.tsx` holds the shared state machine for the home page and `/kiosk`. It renders `CoffeeMenu` (inline accordion with native radio and checkbox controls, price deltas, quantity, and a live Add total), the open order pad, suggestions, clarifications, and `OrderSlip`.
- `apps/demo/src/components/coffee/coffee-menu.tsx` turns a configured drink into a pad phrase through `apps/demo/src/lib/coffee.ts`. Add writes that phrase into the same pad path as typing, so prices and menu rules still come from core. Tests in `apps/demo/test/coffee.test.ts` prove every option round-trips through the local parser.
- `apps/demo/src/components/coffee/order-slip.tsx` is the only raised object: an ivory paper slip with a torn edge, deterministic barcode, odometer totals, `Live preview` state, and confirmation stamp. Its labels are sentence case and its meta shows `Counter 01`, not tracked caps.
- Primitives live in `apps/demo/src/components/ui` on Radix. Motion drives the slip lines, odometer numbers, and confirmation stamp. All motion respects `prefers-reduced-motion`.
- The counter supports keyboard flow, visible focus rings, native radio-group keyboard navigation, screen-reader status messages, clarification candidate buttons, a fixed mobile total bar that hides while the inline slip is on screen, and the paper slip sheet on phones. `21st check` reported no errors on the new UI files.
- Numbers in page copy (tests, evals, keys) must match the repository. Update them when the suites change.
