# Thela Vision

**Thesis:** Thela is the open-source ordering layer that turns every kiosk order into menu and revenue intelligence for restaurants.

Status: living product direction. This is not a release commitment. [ROADMAP.md](ROADMAP.md) holds near-term build items. This document holds the business and product reasoning so future work has one reference.

## 1. The problem

Restaurant kiosks take orders. Most of them do not help the restaurant learn.

- Guests still struggle with rigid menus. They misname items, miss sizes, and abandon orders.
- Owners get paid-order reports from a POS or an aggregator. They see what sold. They do not see what guests tried to order and could not, what confused them, or what they searched for and never found.
- Voice demos break on real menus. Real menus have variants, add-ons, multiple add-on groups, shared option names, and items that sell out.
- Menu data lives in several places. The kiosk, the POS, the aggregator, and the printed board can disagree.
- Small restaurant teams do not have analysts. A dashboard with 40 charts is not a product they will use daily.

Thela starts at the kiosk because that is where the guest states intent. The order is the start of the data, not the end.

## 2. Product principles

1. **A waiter with an order pad, not a chatbot.** One order pad and one live order preview. The order updates as the guest types or speaks. Clarifications appear where the guest is looking, not in a chat log.
2. **The menu is data.** Any restaurant menu is importable. The Sadak Chaap file is only a demo seed. Core validates every item, price, variant, and add-on before service.
3. **Open source core, optional cloud.** The core stays MIT and useful without a paid plan. Paid value is hosting, fleet control, multi-outlet operations, analytics, benchmarks, and the action loop.
4. **The restaurant owns its data.** Data export, deletion, and self-hosting stay available. Raw audio is not retained by default. Benchmarks use opt-in aggregate data only.
5. **Action over charts.** Every insight links to a change the restaurant can make and a measurement of whether it worked.
6. **POS-agnostic.** Thela does not replace the POS. It sits above it and works with any adapter.
7. **Honest numbers.** Every KPI shows its coverage and source. Never present kiosk-only data as full-store sales. Never invent prices, forecasts, or lift.

## 3. Business model

Open-core software, sold as a hosted cloud for multi-kiosk and multi-outlet operators.

| Tier | Who it is for | What it includes | Why they pay |
| --- | --- | --- | --- |
| Open source, free | Developers, single-site experiments, self-hosters | Core, adapters, kiosk UI, local rules, menu import, local order summary, open event export, bring-your-own provider keys | Trust, control, no lock-in |
| Thela Cloud: Starter | Single outlet with one or more kiosks | Hosted event sync, fleet health, live order feed, menu control, daily digest, voice and clarification health | The kiosk must work every day |
| Thela Cloud: Growth | Independent restaurants with growth goals | Menu engineering, optional item-cost and margin analysis, lost-demand report, drawer search misses, alerts, action cards, version comparisons | Higher margin and fewer lost orders |
| Thela Cloud: Multi-outlet | Chains and franchise groups | Consolidated dashboards, roles, single sign-on, API and warehouse export, benchmark comparisons, menu rollout controls | Control across outlets |
| Partner and white-label | POS vendors, kiosk hardware vendors, menu agencies | The same cloud under a partner brand, billing, and support terms | Channel distribution |

### Revenue rules

- Charge a subscription per outlet or per kiosk. Test both.
- Offer managed AI as an add-on with fair-use credits. Keep bring-your-own-key working. Managed AI must carry its input and output cost and a margin.
- Do not take a percentage of restaurant sales. Owners treat that as a tax on their own orders.
- Do not sell raw guest or restaurant data.
- Later, partner and white-label deals can be larger than direct subscriptions. Build the multi-outlet features first.

### Pricing hypotheses to validate

These are questions, not numbers:

- Will an outlet pay more per month than one hour of staff time saved per week? Test with design partners.
- Is the buying unit the outlet or the kiosk? Multi-kiosk outlets need one bill.
- Does a daily digest with actions increase retention more than dashboard access?
- Will owners upload item or recipe costs? If yes, margin analysis becomes the strongest paid feature. If no, estimate cost bands only with a clear label.
- How much provider cost does a managed AI plan carry per confirmed order? Price from measured cost, not guesses.

## 4. The unique data

POS and aggregator reports describe paid sales. Thela also sees the path to the sale:

| Data | What it tells the restaurant | What only Thela sees |
| --- | --- | --- |
| Confirmed order | Paid items, quantities, options, subtotal | Order arrived through text or voice |
| Clarifications | Something blocked the order | Unknown item, sold-out item, option mismatch, unclear phrase, two items in one voice sentence |
| Pad edits and corrections | The guest changed their mind or fixed a mistake | The change history and final result in the same pad |
| Drawer searches | The guest looked for something | Searches with zero results and items picked after searching |
| Voice transcripts and timing | Language, length, speed, provider latency | Phrase to final cart mapping and misheard names |
| Menu version | Which menu was live | Before and after views of menu or alias changes |
| Provider failures | A speech or model provider failed | Failure rate and fallback rate per outlet and provider |

The advantage is not the charts. It is the closed loop: see intent, change the menu or alias, measure the result. That loop gets stronger with every outlet.

## 5. KPI catalogue

Each KPI needs one decision it supports. Keep this list on one page in the product.

### 5.1 Guest intent and lost sales

| KPI | Definition | Decision it supports |
| --- | --- | --- |
| Clarification rate | Turns that showed a clarification divided by total turns sent to a model | Fix menu naming, aliases, or parser behavior |
| Clarification reasons | Count of clarifications by reason code: unknown item, unavailable item, invalid option, unreadable order, unsupported quantity, provider error | Route the right fix: menu, stock, alias, or model |
| Clarification recovery rate | Clarified turns followed by an applied turn in the same session | Is the prompt helpful? |
| Abandonment after clarification | Sessions that show a clarification and end without a confirmed order | Estimate lost orders from friction |
| Corrections per confirmed order | Pad changes or correction phrases before confirm | Measure guest effort |
| Search miss rate | Drawer searches with zero results divided by all drawer searches | Add missing items or aliases |
| Sold-out demand | Attempts to order or add an unavailable item, grouped by item | Restock priority |
| Drawer pick rate | Items added right after opening or searching the drawer | Menu layout and discoverability |
| Voice versus typed mix | Confirmed orders by input source and their average basket | Judge voice quality and channel value |
| Time to order | Seconds from first pad input to confirmation | Detect friction and slow providers |

### 5.2 Menu and margin

| KPI | Definition | Decision it supports |
| --- | --- | --- |
| Item mix | Units and revenue by item, category, and outlet | See what carries the menu |
| Items per order | Average item count per confirmed order | Promotion and combo design |
| Average order value | Subtotal divided by confirmed orders | Pricing and upsell tests |
| Variant mix | Share of each variant choice per item | Which sizes to lead with |
| Upgrade capture rate | Orders upgrading from the default variant divided by items with a variant group | Price or rename the upgrade |
| Add-on attach rate | Orders containing an add-on from a group divided by eligible orders | Which add-ons to promote or remove |
| Add-on acceptance | Specific option selections divided by item impressions or eligible orders | Placement and copy of add-ons |
| Gross margin per item, when cost exists | Item price minus item cost | True menu engineering |
| Menu engineering matrix | Classify items by popularity and margin | Promote, reprice, rework, or remove |
| Dead items and slow movers | Items with low sales over a window | Shrink the menu |

Menu engineering terms:

- **Stars:** high margin and high popularity. Protect and lead with them.
- **Plowhorses:** high popularity and low margin. Test price or cost changes.
- **Puzzles:** high margin and low popularity. Improve placement, naming, or description.
- **Dogs:** low margin and low popularity. Rework or remove.

Margin needs item or recipe cost data from the restaurant. Do not invent it. If costs are missing, show popularity and attach data only, and label margin as unavailable.

### 5.3 Operations and fleet

| KPI | Definition | Decision it supports |
| --- | --- | --- |
| Orders by daypart | Confirmed orders per 15 or 30 minute bucket | Staffing and prep planning |
| Kiosk availability | Time a kiosk is reachable and ready divided by total time | Fix offline devices |
| Turn latency | p50 and p95 milliseconds for speech, routing, parsing, and speech output | Find slow providers |
| Provider failure rate | Failed provider calls divided by all calls, per provider | Switch model or key |
| Fallback rate | Turns served by local rules or parser | Know when live providers are down |
| Model cost per order | Measured provider usage cost divided by confirmed orders | Protect gross margin |
| Language mix | Confirmed and clarified turns by detected language | Add languages or aliases |
| Menu freshness | Days since the last menu import or price review | Keep menus correct |

### 5.4 Product quality (internal)

| KPI | Definition | Decision it supports |
| --- | --- | --- |
| Eval pass rate | Cases with an exact cart match in local and live modes | Gate releases |
| Eval clarification rate | Clarified turns in eval cases | Catch regressions early |
| Live model drift | Eval pass rate on the configured live model over time | Recheck prompts and models |
| Time to import a menu | Seconds and attempts from upload to validated menu | Improve menu onboarding |

### 5.5 Business health (internal)

- Active kiosks and active outlets per week.
- Confirmed orders per active kiosk.
- Telemetry sync success rate and event delay.
- Digest read and action rate.
- Trial conversion and net revenue retention by tier.
- Gross margin per tier after AI provider cost.
- Partner-sourced pipeline.

## 6. The closed loop

```text
Observe ──▶ Recommend ──▶ Act ──▶ Measure ──▶ Observe
   ▲                                             │
   └───────────── menu version ids ──────────────┘
```

Worked examples. These are illustrative, not results:

1. **Voice confusion.** The kiosk shows a high clarification count around "Afghani Chaap" when guests say the variant name. The action card suggests adding an alias or renaming the variant. The manager accepts. A new menu version goes live. Compare clarification rate before and after.
2. **Low add-on attach.** Sweet Lassi attach is below expected for orders with chaap. The card suggests moving the Beverages group higher or testing an add-on prompt order. The manager publishes a new menu version. Compare attach rate over the same dayparts.
3. **Search misses.** Ten guests search "momos" and find nothing. The card suggests adding the item or adding "momos" as an alias for a bread or snack. Track whether zero-result searches drop.
4. **Sold-out demand.** A sold-out item is requested many times. Alert the manager. Track restock time and recovered demand.
5. **Fleet alert.** A kiosk has a high provider failure rate or offline time. Alert the operator before guests complain.

Rules for measurement:

- Every menu change records a new `menuVersion`. Store its hash and creation time.
- Compare the same outlet, daypart, and weekday before and after when possible.
- Label results as observational unless a controlled test ran.
- Do not claim a lift from few orders. Show sample size and a confidence label.
- Later, run controlled menu tests across kiosks or outlets with a shared menu.

## 7. Event and analytics architecture

Analytics must not leak into the domain. `packages/core` stays pure TypeScript with zero runtime dependencies. The core emits facts through a new outbound port. A local adapter buffers them. A cloud adapter syncs them when enabled.

### 7.1 Proposed port

A future outbound port, name to be decided:

```ts
interface EventSink {
  record(event: ThelaEvent): Promise<void>;
}
```

- The core and demo call `record` with typed events.
- The default demo adapter can be a no-op or a local file outbox.
- The cloud sync adapter batches events. It never blocks the order flow. A failed sync must not fail an order.
- Event delivery is at least once. Every event has an `eventId` and a receiver must deduplicate on it.

### 7.2 Envelope

Every event carries the same envelope:

| Field | Meaning |
| --- | --- |
| `eventId` | UUID for idempotency |
| `schemaVersion` | Integer or semantic string for the event contract |
| `type` | Event name, such as `order.confirmed` |
| `occurredAt` | ISO timestamp from the kiosk |
| `receivedAt` | Set by the cloud on receipt |
| `restaurantId` | Tenant id |
| `outletId` | Outlet or branch id |
| `kioskId` | Device id |
| `sessionId` | Pseudonymous session id, not a person id |
| `menuId`, `menuVersion` | Menu identity and content hash or version |
| `source` | `typed`, `voice`, `menu`, or `sample` |
| `appVersion` | Demo or kiosk app version |
| `currency` | ISO currency code |
| `locale` | Active language or locale when known |

No guest name, phone number, email, payment data, or raw audio goes into an event. Pad text and transcripts are off by default. See telemetry levels below.

### 7.3 Event catalogue

| Event | Key payload | Status |
| --- | --- | --- |
| `session.started` | menu id, source of menu selection | Needs instrumentation |
| `session.ended` | reason: new order, menu switch, timeout | Needs instrumentation |
| `menu.imported` | provider, item count, option group count, attempts, validation result | Needs instrumentation |
| `menu.selected` | menu id and version | Needs instrumentation |
| `compose.applied` | item count, subtotal, changed line count, parse latency, parser kind | Can derive from current turns |
| `compose.clarified` | reason code, surfaced to guest boolean, latency | Needs reason code and surfaced flag |
| `compose.suppressed` | internal parse retry hidden while typing | Do not count as a guest-facing clarification |
| `pad.cleared` | reason: empty text, cancel, confirm | Needs instrumentation |
| `voice.transcribed` | transcript length, language, audio duration, latency, provider | Needs instrumentation. No audio bytes. |
| `voice.clarified` | reason code, heard transcript retention per level | Needs instrumentation |
| `menu.drawer.opened` | menu id and version | Needs client telemetry |
| `menu.searched` | query hash or redacted query per level, result count | Needs client telemetry |
| `menu.search_missed` | query, zero-result flag | Needs client telemetry |
| `menu.item.picked` | item id and whether a search preceded it | Needs client telemetry |
| `order.confirmed` | full line snapshot: item ids, quantities, option ids, unit and line totals, subtotal, currency, POS external id | Can derive from turn |
| `order.cancelled` | previous item count and subtotal | Can derive from turn |
| `provider.failed` | provider name, stage, status class, latency | Needs route and adapter hook |
| `clarification.reason` | structured reason code | Needs core change |

### 7.4 Instrumentation gaps to build first

The demo already returns a turn with `status`, `intent`, `transcript`, `timingsMs`, `usage`, `warnings`, `cart`, and `replyText`. Before any cloud dashboard, make the data trustworthy:

1. Add a typed clarification or error reason code to `TurnResult`. Do not classify by parsing reply text.
2. Tag the input source on every turn: typed, voice, chip, or menu pick.
3. Add a stable `menuVersion` derived from menu content. Update it on import or edit.
4. Add `restaurantId`, `outletId`, and `kioskId` configuration for the demo and kiosk host.
5. Emit client events for drawer opens, searches, search misses, and item picks.
6. Emit `order.confirmed` with the full line and option snapshot.
7. Count only clarifications that reached the guest. The live pad suppresses partial-word clarifications for 650 ms. Those hidden retries must not inflate the KPI.
8. Record provider failures and fallbacks without messages that contain secrets.

### 7.5 Telemetry levels

| Level | Data | Default | Purpose |
| --- | --- | --- | --- |
| Local only | All events, pad text, transcripts, audio if the operator enables it | On | Self-hosted operators and debugging |
| Cloud aggregate | Envelope, ids, quantities, prices, totals, timings, reason codes, counts, language | On with cloud opt-in | Fleet health, menu and margin KPIs, voice quality |
| Cloud structured text | Pad text and transcripts needed for phrase analysis and alias tuning | Off. Explicit per-outlet opt-in. | Semantic quality, menu alias suggestions, search analysis |
| Raw audio | Clip storage | Off | Never needed for v1 analytics |

Send only the minimum level needed. Show the active level in the kiosk operator screen. Let the restaurant export or delete all events.

### 7.6 Sync and delivery

- The kiosk writes events to a local outbox so a network loss does not lose orders.
- Batch events every few minutes or per order. Retry with backoff.
- Deduplicate on `eventId` at ingest.
- A failed analytics call never blocks or slows an order.
- Do not send one event per keystroke. Track meaningful pad edits at coarse granularity.
- Keep the cloud event API versioned and document the schema in the repository. Open schema is part of the trust promise.

### 7.7 Storage and reporting shape

This is the expected shape, not a final database choice:

- Ingest events into append-only storage.
- Build daily aggregates per outlet, daypart, menu version, and item.
- Keep row-level tenant isolation on every query.
- Seed daily aggregates for fast dashboards and keep raw events for drill-down and export.
- Support CSV and JSON export first. Add a warehouse export later.

## 8. Open-core boundary

Free forever in the open-source project:

- Order flow, core domain, ports, local adapters, and bring-your-own-key providers.
- Any menu import path and local validation.
- Local order summary, menu browser, and local event export.
- Open event schema with docs.

Paid in Thela Cloud:

- Hosted sync, fleet console, and multi-kiosk control.
- Cross-kiosk and cross-outlet analytics, alerts, and digests.
- Menu action cards, version comparisons, and experiments.
- Benchmarks from opt-in aggregate data.
- Roles, single sign-on, audit logs, and long history.

Rules:

- Never remove an open-source feature to force an upgrade.
- Do not make the kiosk depend on the cloud for ordering.
- The local rule parser and local voice flow are not crippled on purpose. Paid AI convenience must win on quality and zero setup, not on a lock.
- The cloud application code can stay proprietary at first. Publish the event schema, API docs, and SDKs. Revisit open-sourcing the cloud server if the market pushes for self-hosted analytics.

## 9. Who buys and why

Beachhead hypothesis: independent cafes and quick-service restaurants with 1 to 10 outlets and menus with real customisation. They feel lost orders and margin pressure directly, and they can buy without a long procurement cycle.

| Person | Role in the sale | Job to be done |
| --- | --- | --- |
| Owner or operator | Buyer | Raise margin, recover lost orders, justify the kiosk |
| Outlet manager | Daily user | Know what to restock, fix, or promote today |
| Counter and kitchen staff | Users | Keep orders correct and move during peaks |
| Guest | Indirect user | Order without friction, by text or voice |
| POS or kiosk vendor | Partner channel | Offer more value without building voice or analytics |

Do not start with large enterprise chains. They bring long sales cycles, custom integrations, and procurement needs. Add them after the product and data model are stable.

Channel:

- Direct: design partners, local restaurant groups, and developer communities.
- Partners: POS resellers, kiosk hardware makers, and menu or digital agencies. They already have trust and installation access.
- Open-source distribution: developers who deploy the demo or build on ports become a source of adapters and leads.

## 10. Validation plan

Do not build a large dashboard before validation. Start with low-cost tests.

1. **Design partners.** Work closely with a small group of restaurants. Use their menus in the kiosk. Learn their daily decisions first.
2. **Concierge reports.** Send a weekly PDF or spreadsheet with 3 actions built from events. Note which actions they take.
3. **Digest tests.** Test a daily WhatsApp or email digest with a few numbers and one action. Track reads and replies.
4. **Cost-data test.** Ask for item costs or a menu cost sheet. See if margin analysis is possible and valued.
5. **Packaging test.** Offer Starter and Growth as paper prototypes or landing pages. Measure interest before building.
6. **Privacy test.** Ask owners what they will sync and what must stay local. Set defaults from answers, not assumptions.

Questions to answer with evidence:

- Which 3 KPIs make an owner act in a normal week?
- Which action card leads to a menu change?
- Will owners give cost data?
- What monthly price per outlet or kiosk feels obvious?
- Does POS access arrive easily, or is it the main friction?
- Is a daily digest more valuable than live dashboard access?
- What share of orders does the kiosk need before its analytics feel credible?

## 11. Build sequence

### Phase 0: Instrument the open-source kiosk

Build now, inside the open core:

- Add the event sink port and a versioned event schema.
- Add structured clarification reason codes and turn input source.
- Add menu version ids and outlet and kiosk ids.
- Emit order confirmed, order cancelled, compose applied, surfaced clarification, provider failure, and drawer search events.
- Add a local no-op and file outbox adapter. Keep core pure.
- Add tests for event idempotency, ordering, and missing ids.
- Document the event schema in `docs/`.
- Add privacy notes to the kiosk operator view and docs.

Done when a local run can export a complete, privacy-safe event log for one session.

### Phase 1: Thela Cloud Starter

- Hosted ingest with authentication and tenant isolation.
- Fleet view: kiosk online state, provider health, latest order time, app version.
- Menu control: see the live menu version and push a menu to a kiosk.
- Voice and clarification health: clarification rate and reasons, latency p50 and p95, provider failure rate.
- Daily digest with 3 things to know.
- CSV export.

Done when a design partner opens the digest without a reminder and acts on it.

### Phase 2: Menu and margin intelligence

- Item, category, variant, and add-on reports with daypart filters.
- Menu engineering matrix. Optional item and recipe cost inputs.
- Add-on attach and upgrade capture.
- Search misses and sold-out demand.
- Action cards with a clear fix and a measure.
- Menu version comparison.

Done when one partner changes a menu from a recommendation and asks to measure it.

### Phase 3: Closed loop and multi-outlet

- Menu experiments across kiosks or outlets with matched windows.
- Alias suggestions from clarification reasons and transcripts with opt-in.
- Alerts through WhatsApp or email with per-user rules.
- Multi-outlet rollups, roles, audit log, and single sign-on.
- Optional POS integration for whole-store sales, tickets, dayparts, and item cost sync. Show kiosk coverage against total orders.
- First benchmark cohorts from opt-in aggregate data. Require enough outlets before showing a benchmark.

Done when a multi-outlet operator renews because of outlet comparisons, margin view, and rollout control.

### Phase 4: Platform

- Partner white-label cloud and billing.
- Public API, webhooks, and warehouse export.
- Menu and pricing experiments at a wider network level.
- Benchmark and market reports from opt-in aggregate data only.
- Marketplace of menu adapters, POS adapters, and kiosk hardware partners.

## 12. Risks and mitigations

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Low kiosk coverage | Kiosk orders may be a small share of store sales early | Show kiosk share and kiosk metrics. Add POS data before claiming store-wide analytics. |
| POS and aggregator walls | Getting full order data can be slow or blocked | Start with kiosk and menu data. Build adapters one by one. Be POS-agnostic. |
| Dashboard neglect | Owners are busy and will not log in daily | Daily digest, alerts, 3 actions, not 40 charts. |
| Privacy failure | One leak or silent tracking destroys the open-source brand | Opt-in cloud, data ownership, no raw audio by default, minimum telemetry levels, export and delete |
| AI cost and quality | Voice and parsing costs vary with volume and model quality | Measure cost per confirmed order. Keep local fallback and bring-your-own-key. Price managed AI from data. |
| Free-riding on open source | Some users will never pay | Paid value is cloud sync, fleet control, multi-outlet, and action loop. That is fine. Open source drives adoption. |
| Big incumbents bundle features | POS and aggregator vendors can add voice or reports | Move faster with open adapters, menu import quality, and restaurant-owned data. Partner where it helps. |
| Menu data goes stale | Old prices make analytics and orders wrong | Menu version history, freshness KPI, AI re-import, edit history. |
| No cost data | Margin analysis is impossible without cost | Start with popularity and attach. Make cost entry very easy. Add invoice or POS cost import later. |
| Measurement claims | Small samples can look like lift | Show sample size, compare like dayparts, label observational results. |

## 13. Non-goals

- Replacing the POS or payment stack in early phases.
- Owning delivery or aggregator logistics.
- Selling guest lists, phone numbers, or raw data.
- Running ads or dark-pattern upsells in the kiosk.
- Building dozens of charts before any restaurant changes behavior.
- Locking the open-source kiosk to a cloud account.

## 14. Open decisions

1. Is the cloud application proprietary, or open-core with a paid hosted plan? Recommend proprietary cloud at first, with an open event schema and API.
2. What is the primary buying unit: outlet or kiosk? Test both in design partner offers.
3. Is managed AI the default paid plan, or does bring-your-own-key stay the default and managed AI an add-on? Recommend both available, managed AI for operators who want zero setup.
4. Which market and language come first? The demo uses INR and Indian English with Hindi-ready speech. Choose the first city and partners before adding languages.
5. How much history is in each tier? Define retention and export rights clearly.
6. Which POS integration is first for full-store data and costs?
7. When do benchmarks turn on? Define a minimum outlet count and aggregation rule before launch.
8. Do we show estimated costs when real costs are missing? If yes, label them as estimates and keep them separate from real margins.

## 15. Next build steps from this document

When coding starts on analytics, start in this order:

1. Add `EventSink` port and envelope types to `packages/core` ports and docs.
2. Add reason codes and input source to `TurnResult`.
3. Add menu version and tenant ids to runtime config.
4. Emit events from `KioskSessionService` and demo routes. Add a file outbox adapter.
5. Add drawer search, menu pick, and clarification shown events from the demo UI.
6. Write the event schema doc and privacy levels in `docs/`.
7. Only then build cloud ingest and the Starter fleet view.

Update this document when a pricing test, product decision, or design partner result changes an assumption. Add a dated note below with what changed.

## Decision log

- 2026-12-16: First version. Thela selects open-core with Thela Cloud, focused on menu and revenue intelligence for kiosk orders.
