# Roadmap

This is a plan, not a promise. Priorities change when contributors and restaurants share what they need. Read [VISION.md](VISION.md) for the business model and analytics direction behind these steps.

## Now: v0.1.0

- Pure TypeScript core with ports for menus, sessions, orders, intent routing, parsing, speech, and POS.
- Local rule-based router and parser that work offline.
- Live adapters for Sarvam speech to text, TypeSafe Jev intent routing, OpenAI-compatible parsing, and ElevenLabs speech output.
- A single live order pad. The order preview updates as the guest types or speaks. Destructive edits and correction phrases work in the same pad.
- Real-time voice through Sarvam Realtime Streaming. Partial transcripts write into the pad as the guest speaks, a throttled dry-run parse updates the slip with a live preview, and the final transcript applies once. A failed stream falls back to the recorded REST clip.
- Inline clarifications under the order pad instead of a chat transcript.
- AI menu import for text, PDF, and menu photos. Thela JSON import works without AI.
- Thela Coffee demo UI: a warm editorial coffee counter with five drinks, inline customisation controls, a pointer-reactive Hairline brewer, a live order pad, a paper slip, keyboard flow, and reduced motion. `coffee-hero.tsx`, `coffee-menu.tsx`, and `order-slip.tsx` hold the presentation.
- Deterministic evals for both seed menus.

## Next

- Publish `@thela/core`, `@thela/adapters`, and `@thela/evals` as built npm packages with changesets.
- First production POS adapter behind the `OrderSink` port, with order status and retry handling.
- Shared session and order stores for multi-instance deployments.
- Menu import from a web link with a safe fetch review step, DOCX support, and OCR for scanned PDFs.
- More imported-menu evals and a stress menu with 500+ items and nested add-ons.
- More languages in menus and ordering, starting with Hindi and other Indian languages.
- Deployment guide for Vercel and a small kiosk host.

## Later

- Multi-outlet menu catalogs and outlet-aware pricing.
- Kitchen display and order status view.
- Operator dashboard for imports, sold-out items, and order history.
- Payments and receipt printing through adapters.
- Live provider eval runs in CI on a schedule, with token and latency budgets.

## How to help

Pick an item, open an issue with your plan, and send a pull request. Read [CONTRIBUTING.md](CONTRIBUTING.md) first.
