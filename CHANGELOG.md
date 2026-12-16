# Changelog

All notable changes to Thela are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). This project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- [VISION.md](VISION.md): open-core business model, KPI catalogue, event schema plan, privacy levels, and build sequence for Thela Cloud.
- [MARKETING.md](MARKETING.md): positioning, channel plan, 14-day launch calendar, ready-to-post drafts, and outreach scripts.
- Vertical mobile walkthrough clip at `docs/media/walkthrough-vertical.mp4`.
- Sarvam voice input on the public Vercel demo through a sensitive `SARVAM_API_KEY` variable for Production and Preview.
- Neo-Swiss eight-column background grid and monospace micro-labels.
- Strict voice rate limits for the shared Sarvam key: Vercel Firewall rule (10 requests per IP per minute on `/api/turn`), app quotas (5 per IP per minute, 20 per IP per hour, 40 global per hour, 200 global per day), a 2 MB clip limit, and optional Upstash Redis REST counters for serverless instances.

### Changed

- Replaced the warm cream and orange theme with a neo-Swiss system: porcelain paper, ink type, one cobalt accent, marigold as a brand signal, Figtree headings, JetBrains Mono labels, flat surfaces, sharp radii, and hairline rules.
- Widened the order pad text inset so the placeholder and value sit clear of the border. Left inset is 24px.
- Refreshed logos, wordmark, favicon, Open Graph image, README screenshots, and the 30-second walkthrough GIF and MP4.
- Documented that the hosted demo has voice input on and no model keys.
- Stop voice listening when a clip receives HTTP 429 and show the wait time under the order pad.

### Fixed

- Map core errors by class name in the demo routes. Production bundles with more than one copy of core now return 404, 422, or 502 instead of a generic 500.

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
