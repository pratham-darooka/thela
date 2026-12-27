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
| `packages/adapters` | Sarvam speech to text and text to speech, Jev, ElevenLabs, LLM parser, LLM menu drafter, file menu catalog, in-memory store and sink, local rule-based router and parser, menu file reader, import CLI |
| `packages/evals` | Utterance files, runner, report formatter, CLI |
| `apps/demo` | Next.js 16 landing page and kiosk, API routes, runtime wiring, Night Counter UI |

## One voice or typed utterance

1. A route calls `KioskSession.submitText` or `submitAudio`.
2. For audio, the `SpeechToText` adapter returns a transcript. The turn then follows the text path.
3. The `DecisionModel` picks one intent: `ADD_ITEM`, `MODIFY_ITEM`, `REMOVE_ITEM`, `CONFIRM_ORDER`, `CANCEL_ORDER`, or `OTHER`.
4. `CONFIRM_ORDER` places the order through `OrderSink`. `CANCEL_ORDER` clears the draft. `OTHER` gets a short reply. The other three intents continue to the parser.
5. The `LanguageModel` returns a `ProposedPatch`: an `OrderPatch` with item ids, option ids, quantities, and optional kitchen notes, plus an optional `clarification`. It never returns prices.
6. `applyPatch` validates every operation against the menu and the current draft. It fills default options, merges identical lines, and keeps the draft unchanged on any error. A patch that breaks a menu rule gets one retry with the rejection reason as `feedback`.
7. Clear operations in a patch that also carries a `clarification` are applied first. The turn returns status `clarified` with `clarification.partial = true`, the updated draft is stored, and the reply text is the clarification message. A clarification without operations leaves the draft unchanged.
8. `buildCartView` computes line prices and the subtotal in integer minor units from the menu. Notes never change prices.
9. The reply text goes to the optional `TextToSpeech` adapter. A speech failure adds a warning and keeps the text reply.

### Clarifications

`TurnResult.clarification` carries a structured question: `reason`, optional `sourceText`, and `candidates` (each with a real id, a label, and a phrase). Reasons are `AMBIGUOUS_ITEM`, `UNKNOWN_ITEM`, `AMBIGUOUS_OPTION`, `INVALID_OPTIONS`, `PARTIAL_ORDER`, and `OTHER`. The local parser and the LLM parser both return clarifications through `ProposedClarification`.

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

Voice turns use the utterance path. When a voice turn applies, the demo strips trailing punctuation and appends the transcript to the pad. The pad text is marked as applied, so live compose does not send it again. A partial clarification also writes the phrase into the pad, because its clear items are already in the draft. A spoken confirm or cancel empties the pad. A clarified voice phrase with no applied items leaves the pad unchanged and shows the heard phrase inline with `Put in the order pad`. Tapping a clarification candidate replaces `sourceText` in the pad when it appears there, or appends the candidate phrase.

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
| `POST /api/turn` | One voice or typed utterance. JSON text or multipart audio. Multipart audio checks the voice quota and returns 429 with `Retry-After` when spent. |
| `POST /api/compose` | Replace the draft from the full order pad text. |
| `POST /api/confirm` | Place the order through the `OrderSink`. |
| `POST /api/cancel` | Clear the draft. |
| `GET /api/menus` | List seed and imported menus. |
| `POST /api/menus/import` | Import a menu from multipart form data: `text` or `file`, plus optional `name`, `currency`, `outlet`, `sourceUrl`, `notes`. |

Errors return `{ "error": { "code", "message" } }` with a user-safe message. Provider details stay in the server log.

## Demo UI

- The design system is **Night Counter**: a street-cart counter at night, black canvas, warm paper slips, and one marigold accent. Dark is the default. The kiosk also has a tuned day theme.
- Tokens live in `apps/demo/src/app/globals.css` and map to Tailwind v4 utilities: canvas `#070707`, surface `#111111`, marigold `#FFB43A`, paper `#F2F0EA`, ink `#111111`, and `--accent-ink` `#8A5316` for accent text on paper. Never use marigold as text on paper.
- Fonts load through `next/font`: Geist for display headlines, Onest for body, Space Mono for labels and receipts, and Allura for one script word per surface.
- Primitives come from `apps/demo/src/components/ui` (the shadcn/ui pattern on Radix). Motion drives reveals, the odometer numbers, the slip lines, and the confirmation stamp. Icons come from `lucide-react`.
- `apps/demo/src/components/kiosk/order-slip.tsx` is the live paper slip in three states: empty, building, and confirmed. It uses real buttons, a barcode, a torn edge, and odometer totals from `RollingNumber`.
- `apps/demo/src/components/landing/` holds the marketing page at `/`: hero with the 3D cart, ticker band, embedded kiosk (`/kiosk` is the full-screen kiosk), sticky printer scene, menu import steps, proof stats, paper call-to-action, and footer.
- The 3D cart in `apps/demo/src/components/three/` uses `three` and `@react-three/fiber`. It loads after hydration, pauses offscreen, and falls back to a flat SVG cart for reduced motion, data saver, and missing WebGL.
- The landing slip is built from the active menu by `buildShowcaseReceipt` through `applyPatch` and `buildCartView`, so it never carries hard-coded prices.
- The kiosk supports keyboard flow, visible focus rings, screen-reader status messages, clarification candidate chips, and kitchen notes on the slip. All motion respects `prefers-reduced-motion`.
- Numbers in page copy (tests, evals, keys) must match the repository. Update them when the suites change.
