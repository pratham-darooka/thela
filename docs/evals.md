# Evals

Evals run complete order conversations against a menu and compare the final cart with the expected cart. They catch parser and patch regressions that unit tests miss, and they check structured clarifications and candidates.

## Run evals

```bash
npm run eval                                                   # every file in packages/evals/utterances
npm run eval -- --utterances packages/evals/utterances/sadak-chaap.json
npm run eval -- --mode live                                    # Jev + LLM parser; needs keys, makes paid API calls
npm run eval -- --json                                         # JSON array of reports
```

`packages/evals/utterances/` holds one file per menu. `thela-coffee.json` has 8 cases, `mocha-house.json` has 14 cases, and `sadak-chaap.json` has 12 cases. Together they cover:

- Adding items, variants, and add-ons, and changing options or quantity on an open line.
- Coffee customisations: oat milk, extra shots, white chocolate, less ice, and `no ice` or `no sugar` as choices instead of removals.
- Corrections such as "make it two", "remove the sweet lassi", "remove one afghani chaap", "remove one flat white", and "remove it".
- Two items in one spoken sentence.
- Small spelling errors ("afghani chap", "chocolat brownie").
- Hinglish and Devanagari quantities ("ek", "do", "दो").
- A short name that fits several dishes ("lassi", "coffee", "coke"): the turn must clarify with the right candidate ids, then the next turn applies the pick.
- A partial order: clear items apply, the unknown item produces a targeted question, and the order continues.
- Sold-out items and vague requests.
- Spoken confirm and cancel.

## Last local run

Run after the Thela Coffee menu and the 34-case eval suite:

```text
thela evals (local mode, menu mocha-house)
Cases passed: 14/14
Cart exact match rate: 100.0%
Clarification rate: 10.0% (3/30 turns)
Latency p50: 1 ms, p95: 2 ms
Tokens: 0 input, 0 output

thela evals (local mode, menu sadak-chaap)
Cases passed: 12/12
Cart exact match rate: 100.0%
Clarification rate: 12.5% (4/32 turns)
Latency p50: 5 ms, p95: 11 ms
Tokens: 0 input, 0 output

thela evals (local mode, menu thela-coffee)
Cases passed: 8/8
Cart exact match rate: 100.0%
Clarification rate: 7.7% (1/13 turns)
Latency p50: 1 ms, p95: 102 ms
Tokens: 0 input, 0 output
```

Local latency depends on the machine. Clarified turns are expected in eight places: vague speech, two ambiguous short names and one ambiguous cola in Sadak Chaap, two unresolved items in Mocha House, the unknown drink in Thela Coffee, one ambiguous coffee request, and the sold-out item. The first Thela Coffee turn includes one-time menu work in this sample, which raises its p95.

## Add a case

1. Open the utterance file for the menu, or add a new `<menuId>.json` file in `packages/evals/utterances/`.
2. Add a case with an `id`, the turns to send, and the expected final cart. Mark turns that should clarify.
3. For a clarification, add a `clarification` object to the turn: `reason`, `sourceText`, `candidateItemIds`, and `partial` are all optional checks. The runner compares each present field with the structured `TurnResult.clarification`.
4. Run `npm run eval` and make sure every case still passes with an exact cart match.

Live mode uses the configured Jev and LLM adapters. It can report different numbers from local mode because provider models change. Use the same case files for both.
