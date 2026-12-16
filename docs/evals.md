# Evals

Evals run complete order conversations against a menu and compare the final cart with the expected cart. They catch parser and patch regressions that unit tests miss.

## Run evals

```bash
npm run eval                                                   # every file in packages/evals/utterances
npm run eval -- --utterances packages/evals/utterances/sadak-chaap.json
npm run eval -- --mode live                                    # Jev + LLM parser; needs keys, makes paid API calls
npm run eval -- --json                                         # JSON array of reports
```

`packages/evals/utterances/` holds one file per menu. `mocha-house.json` has 10 cases. `sadak-chaap.json` has 7 cases: variant change and quantity, a terse phrase with an option, a roll choice with a standalone drink, biryani add-ons, preparation and add-on changes, a sold-out item, and two separate items in one sentence.

Each report prints:

- Cases passed and exact cart match rate
- Clarification rate
- Latency p50 and p95
- Token usage
- Per-case problems

## Last local run

Run on 2026-12-16 after the live order pad and parser changes:

```text
thela evals (local mode, menu mocha-house)
Cases passed: 10/10
Cart exact match rate: 100.0%
Clarification rate: 9.1% (2/22 turns)
Latency p50: 0 ms, p95: 2 ms
Tokens: 0 input, 0 output

thela evals (local mode, menu sadak-chaap)
Cases passed: 7/7
Cart exact match rate: 100.0%
Clarification rate: 11.1% (2/18 turns)
Latency p50: 5 ms, p95: 11 ms
Tokens: 0 input, 0 output
```

Local latency depends on the machine. Clarified turns are expected in four cases: a vague request, two separate items in one sentence in each menu, and a sold-out item.

## Add a case

1. Open the utterance file for the menu, or add a new `<menuId>.json` file in `packages/evals/utterances/`.
2. Add a case with an `id`, the turns to send, and the expected final cart. Mark turns that should clarify.
3. Run `npm run eval` and make sure every case still passes with an exact cart match.

Live mode uses the configured Jev and LLM adapters. It can report different numbers from local mode because provider models change. Use the same case files for both.
