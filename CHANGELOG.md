# Changelog

All notable changes to Thela are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). This project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Thela Coffee demo: a high-end editorial coffee counter with a walnut room, lit limestone counter, ivory paper slip, Fraunces and Hanken Grotesk type, brass signals, and a pointer-reactive `@lucasmarkes/hairline` brewer. The home page and `/kiosk` share one counter.
- Thela Coffee menu: Espresso, Flat White, Cappuccino, Caffè Mocha, and Cold Brew with real size, milk, sugar, ice, chocolate, and extras groups. Each drink expands inline into native controls, shows price deltas and a live total, and writes a valid phrase into the order pad. `apps/demo/test/coffee.test.ts` proves every option round-trips.
- The local parser treats `no sugar` and `no ice` as option choices when the item or open line has those options. Explicit remove verbs keep their removal meaning.
- Order focus and line references: the draft tracks `focusLineId`, `CartView` exposes it, and follow-ups resolve against it. `it`, `that`, and `the last one` target the focused line; `the first one`, `the second one`, and other ordinals target the 1-based line; option edits such as `no sugar in the first` change only that line; `another`, `one more`, and `again` copy the target line's options. If several lines share an item name, the parser asks with `AMBIGUOUS_LINE` and candidates whose phrases resolve the line. A pending choice is stored on the session and resolves a short answer such as `the first one`. Previews never change the draft, focus, or pending choice.
- No-change turns: a valid phrase that changes no line, such as `Make it two` on a line that already has quantity 2, returns status `unchanged` and does not announce an order update. The LLM parser prompt and contract include the same focus, ordinal, pending-choice, and no-change rules.
- The demo suggests follow-ups from the current cart and focused line. The quantity suggestion only goes up and is omitted at the maximum, so a line with quantity 2 offers `Make it four` instead of `Make it two`. Follow-up chips start with `Add`, and a tapped chip that changes nothing leaves the pad and slip untouched, drops that chip, and shows one no-change message.
- New evals in `packages/evals/utterances/thela-coffee.json` bring the suite to 38 cases across three menus at 100% exact cart match, with 241 unit and contract tests.
- Night Counter design system and rebrand. The landing page moves to `/` with an embedded live kiosk, a 3D cart hero, a ticker band, a sticky receipt-printer scene, menu import steps, rolling proof stats, and a paper call-to-action. `/kiosk` keeps the full-screen kiosk with a day and night theme.
- shadcn/ui-style primitives on Radix, Motion animations, `lucide-react` icons, Tailwind v4 theme tokens, and the Geist, Onest, Space Mono, and Allura type system.
- Kitchen notes on order lines: `addLine.note`, `setNote`, and a 120-character limit in core. Notes print on the slip and never change prices.
- Structured clarifications in `TurnResult.clarification` and `ProposedPatch.clarification` with `reason`, `sourceText`, and real candidate items. Clear operations in the same patch apply first (`partial: true`).
- Tappable clarification candidates in the kiosk. A pick replaces the unclear words in the pad, or appends the phrase when the pad is empty.
- Smarter local parser: edit-distance and short-form dish matching, Hinglish and Devanagari quantities, multi-item spoken sentences, preference for drafted items on removal, `remove one` quantity lowering, and partial-order questions.
- LLM parser upgrades: kitchen notes, contextual clarifications, one malformed-output retry inside the adapter, one feedback retry from core after a rejected patch, and a shortlist prompt for menus above 120 items.
- `SarvamTextToSpeech` adapter for `POST /text-to-speech` (Bulbul v4 Flash and v3). It uses the Sarvam key already in the demo when `SARVAM_TTS=on` and no ElevenLabs key is set.
- Evals grow to 34 cases with clarification assertions for reason, source text, partial flag, and candidate ids. 208 unit and contract tests.
- Real-time voice: Sarvam Realtime Streaming (`saaras:v4`) writes partial transcripts into the order pad, throttled dry-run `/api/preview` parses update a `Live preview` slip, and the final transcript applies once through `/api/turn`. A server-side relay handles local Node and Vercel WebSockets. A stream failure, stall, or refusal falls back to the REST clip path without persisting a preview.
- [VISION.md](VISION.md): open-core business model, KPI catalogue, event schema plan, privacy levels, and build sequence for Thela Cloud.
- [MARKETING.md](MARKETING.md): positioning, channel plan, 14-day launch calendar, ready-to-post drafts, and outreach scripts.
- Vertical mobile walkthrough clip at `docs/media/walkthrough-vertical.mp4`.
- Sarvam voice input on the public Vercel demo through a sensitive `SARVAM_API_KEY` variable for Production and Preview.
- Neo-Swiss eight-column background grid and monospace micro-labels.
- Strict voice rate limits for the shared Sarvam key: Vercel Firewall rule (10 requests per IP per minute on `/api/turn`), app quotas (5 per IP per minute, 20 per IP per hour, 40 global per hour, 200 global per day), a 2 MB clip limit, and optional Upstash Redis REST counters for serverless instances.

### Changed

- Replaced the Night Counter landing page, 3D cart, ticker, menu drawer, import dialog, theme switch, and provider footer with the Thela Coffee editorial counter. The default `MENU_ID` is now `thela-coffee`.
- Replaced the Astryx neo-Swiss theme with Night Counter: black canvas, warm paper order slip, one marigold accent, marigold signal only, and the Geist, Onest, Space Mono, and Allura type system. Cobalt and Figtree are retired.
- The order preview is now a live paper slip with an empty state, rolling totals, a barcode, kitchen notes, a torn edge, and a stamped confirmation.
- Widened the order pad text inset so the placeholder and value sit clear of the border. Left inset is 24px.
- Refreshed logos, wordmark, favicon, Open Graph image, README screenshots, and the walkthrough GIF, MP4, and vertical MP4.
- Documented that the hosted demo has voice input on and no model keys.
- Stop voice listening when a clip receives HTTP 429 and show the wait time under the order pad.
- Local `npm run dev` and `npm run start` now use `apps/demo/server.ts` to serve Next.js and the `/api/voice/stream` WebSocket relay. Vercel uses `upgradeWebSocket` on the same route.

### Removed

- The old landing sections, `three` and `@react-three/fiber`, the menu drawer, the web import dialog, unused Radix primitives, and stale Night Counter media files.
- Astryx packages, generated theme files, the `astryx` npm script, and the Astryx block in `AGENTS.md`.

### Fixed

- Map core errors by class name in the demo routes. Production bundles with more than one copy of core now return 404, 422, or 502 instead of a generic 500.
- Reveal animations now observe the unclipped container, so clipped lines can never stay hidden.
- Rolling numbers drive motion imperatively, so typing never re-renders a digit per frame.
- Demo order questions now name the drink and action, label each matching line by its options, hide suggestions while open, and offer `Keep both` for removal questions. The `Confirmed` stamp no longer covers `Order placed`, and `Start next order` resets the screen-reader message and keeps the `Your order` label in view on phones.

## [0.1.0] - 2026-12-16

The first public release.

### Added

- Pure TypeScript core with menus, order drafts, atomic order patches, cart totals, ports, and the `KioskSessionService`.
- Provider adapters for Sarvam speech to text, TypeSafe Jev intent routing, OpenAI-compatible order parsing, and ElevenLabs speech output.
- Local rule-based router and parser. The demo runs well without API keys.
- File menu catalog, in-memory session store, and in-memory POS order sink.
- Waiter-style live order pad. The order preview updates as the guest types or speaks, and keeps up with additions, quantity changes, option changes, and removals.
- Hands-free voice loop with voice activity detection. Spoken phrases append to the order pad.
- Inline clarifications under the order pad. Partial words never flash errors while the guest types.
- Destructive correction phrases such as "remove it", "cancel the sweet lassi", "make it one", and "remove everything".
- AI menu import from pasted text, PDF files, and menu photos. Thela `.json` menus are validated locally without AI.
- CLI menu import: `npm run import-menu`.
- Astryx design system demo with a warm Thela theme, light and dark modes, responsive layout, and keyboard support.
- Seed menu from Swiggy for Sadak Chaap with 220 items and all listed customisations, plus the fictional Mocha House sample.
- Deterministic utterance evals for both menus with exact cart match reporting.
- CI workflow on Node 22 and 24, tag release workflow, issue forms, security policy, code of conduct, and governance docs.

[0.1.0]: https://github.com/pratham-darooka/thela/releases/tag/v0.1.0
