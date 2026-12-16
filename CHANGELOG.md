# Changelog

All notable changes to Thela are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). This project uses [Semantic Versioning](https://semver.org/).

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
