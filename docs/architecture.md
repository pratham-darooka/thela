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
| `packages/adapters` | Sarvam, Jev, ElevenLabs, LLM parser, LLM menu drafter, file menu catalog, in-memory store and sink, local rule-based router and parser, menu file reader, import CLI |
| `packages/evals` | Utterance files, runner, report formatter, CLI |
| `apps/demo` | Next.js 16 kiosk UI, API routes, runtime wiring, Astryx theme |

## One voice or typed utterance

1. A route calls `KioskSession.submitText` or `submitAudio`.
2. For audio, the `SpeechToText` adapter returns a transcript. The turn then follows the text path.
3. The `DecisionModel` picks one intent: `ADD_ITEM`, `MODIFY_ITEM`, `REMOVE_ITEM`, `CONFIRM_ORDER`, `CANCEL_ORDER`, or `OTHER`.
4. `CONFIRM_ORDER` places the order through `OrderSink`. `CANCEL_ORDER` clears the draft. `OTHER` gets a short reply. The other three intents continue to the parser.
5. The `LanguageModel` returns an `OrderPatch` with item ids, option ids, and quantities. It never returns prices.
6. `applyPatch` validates every operation against the menu and the current draft. It fills default options, merges identical lines, and keeps the draft unchanged on any error.
7. `buildCartView` computes line prices and the subtotal in integer minor units from the menu.
8. The reply text goes to the optional `TextToSpeech` adapter. A speech failure adds a warning and keeps the text reply.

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

## Voice writes into the pad

Voice turns use the utterance path. When a voice turn applies, the demo strips trailing punctuation and appends the transcript to the pad. The pad text is marked as applied, so live compose does not send it again. A spoken confirm or cancel empties the pad. A clarified voice phrase leaves the pad unchanged and shows the heard phrase inline with `Put in the order pad`.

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
| `addLine` | `itemId`, `quantity`, `optionIds` | Add a line. Identical configurations merge into one line. |
| `setOptions` | `lineId`, `groupId`, `optionIds` | Replace the selections in one option group. |
| `setQuantity` | `lineId`, `quantity` | Set a quantity from 1 to 20. |
| `removeLine` | `lineId` | Remove a line. |

Core enforces these rules:

- Item, option, and quantity values must exist in the menu and be available.
- Option counts stay within each group's `min` and `max`.
- A group with a `defaultOptionId` fills that option when the group is unselected.
- A patch is atomic. An invalid operation returns an error and leaves the draft unchanged.
- Option ids are unique across the whole menu.

## Demo API routes

| Route | Purpose |
| --- | --- |
| `POST /api/session` | Start a session. Optional JSON body `{ "menuId": string }`. Returns the session and full menu. |
| `POST /api/turn` | One voice or typed utterance. JSON text or multipart audio. Multipart audio checks the voice quota and returns 429 with `Retry-After` when spent. |
| `POST /api/compose` | Replace the draft from the full order pad text. |
| `POST /api/confirm` | Place the order through the `OrderSink`. |
| `POST /api/cancel` | Clear the draft. |
| `GET /api/menus` | List seed and imported menus. |
| `POST /api/menus/import` | Import a menu from multipart form data: `text` or `file`, plus optional `name`, `currency`, `outlet`, `sourceUrl`, `notes`. |

Errors return `{ "error": { "code", "message" } }` with a user-safe message. Provider details stay in the server log.

## Demo UI

- The UI uses the [Astryx](https://astryx.atmeta.com) design system with a custom Thela theme in a neo-Swiss direction: porcelain paper, ink type, one cobalt accent, marigold only as a brand signal, Figtree type with JetBrains Mono labels, flat surfaces, hairline rules, and sharp radii.
- `apps/demo/src/themes/thela/thelaTheme.ts` holds the theme tokens. `thela.css`, `thela.js`, and type files are built with `npm run astryx -- theme build`.
- Components: `ThelaMark`, live order pad (`TextArea`), inline kiosk message, quick-add chips, `OrderPreview`, `MenuDrawer`, and `ImportMenuDialog`.
- The layout follows the request: one order pad and one order preview, with a collapsible menu and menu import. No chat transcript.
- Dark mode follows the operating system. All motion respects `prefers-reduced-motion`.
