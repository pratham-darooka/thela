# Thela Launch and Marketing Playbook

This playbook covers the first 30 days. It targets two audiences: open-source developers who can star, share, and build adapters, and restaurant operators who can become design partners. Read [VISION.md](VISION.md) for the business model behind the pitch.

All links, drafts, and scripts below are ready to copy. Nothing in this file has been posted automatically. The founder posts from personal accounts.

## 1. Positioning

**One line:** The open-source voice ordering layer for restaurant kiosks.

**The hook:** Restaurant kiosks do not need a chatbot. They need a waiter with an order pad.

**The promise:** Say it once. Watch the order build.

**Short pitch:** Thela is a live order pad for restaurant kiosks. Guests type or speak the whole order. The order slip and bill update as they go, corrections like "make it one" or "remove the lassi" work in the same pad, and any menu can be imported from text, PDF, or a photo. MIT licensed, POS-agnostic, and useful without API keys.

**Longer pitch:** Most voice kiosk demos wrap a chat window around a microphone. Thela is built like a waiter taking an order. There is one pad and one order preview. Text or voice goes in, and the order updates at word boundaries with destructive corrections, inline clarifications, and a clear confirm step. The core is pure TypeScript with zero runtime dependencies. Sarvam, Jev, OpenAI-compatible models, and ElevenLabs sit behind ports with local rule-based fallbacks. The same intent data can power menu and revenue analytics later.

**What Thela is not**

- Not a POS replacement.
- Not a chat assistant.
- Not locked to one speech or model vendor.
- Not tied to one menu. Thela Coffee is the working demo. Any menu imports through the CLI or API.

**Proof points you can use**

| Fact | Value |
| --- | --- |
| License | MIT |
| Unit and contract tests | 208 passing |
| Local evals | 34/34 cases, 100% exact cart match |
| Runs without keys | Yes, local rule-based router and parser |
| Live demo voice input | On, through Sarvam. A valid production key is required. |
| Menu import types | Text, PDF, photo, `.txt`, `.md`, Thela `.json` through the CLI and API |
| UI | Thela Coffee: walnut room, limestone counter, inline coffee menu, live order pad, ivory paper slip, Hairline brewer |
| Live demo | https://thela-tawny.vercel.app |
| Repository | https://github.com/pratham-darooka/thela |
| Demo media | docs/media/order-pad.png and docs/media/order-pad-mobile.png |

Do not claim sales lift, customer counts, or time savings without a measured source. Use the facts above.

## 2. Audiences and messages

| Audience | Where they are | What they care about | Lead message |
| --- | --- | --- | --- |
| Open-source developers and AI builders | Hacker News, X, GitHub, r/selfhosted, Discord communities | Clean architecture, easy local run, portable providers | Pure TypeScript core, ports and adapters, local fallbacks, MIT |
| Restaurant owners and operators | LinkedIn, WhatsApp groups, local F&B events, direct visits | Fewer lost orders, correct bills, simple guest flow, no POS lock-in | Your menu imports, guests order by voice or text, corrections work in the same pad |
| Restaurant tech founders and product people | LinkedIn, X, Indie Hackers, local startup groups | Novel UX and distribution | Thela Coffee kiosk UI and an open intent-data layer for menu and margin analytics |
| POS, kiosk hardware vendors, and menu agencies | Direct intros, LinkedIn, partner programs | A reason to add voice and analytics without building it | Open ordering layer plus white-label cloud roadmap |
| Investors and press (later) | Warm intros | A wedge with a defensible data layer | Open-source kiosk layer that becomes menu and revenue intelligence |

## 3. Launch assets checklist

Done in the repository:

- [x] README with new screenshots, live demo link, architecture, menu import, and evals.
- [x] Brand assets, favicon, and Open Graph image for Thela Coffee.
- [x] Thela Coffee editorial counter with an inline customisable menu and live paper slip.
- [x] Live voice path with Sarvam Realtime Streaming and a REST clip fallback.
- [x] MIT license, community files, CI, and v0.1.0 release.
- [x] Vision doc for the analytics business.

Do these by hand in GitHub settings and on the founder accounts:

- [ ] Upload `brand/og.png` as the GitHub repository social preview.
- [ ] Pin the repository on the personal GitHub profile.
- [ ] Open a GitHub Discussion named "Try the live demo and share feedback" and link it from the README.
- [ ] Add 3 to 5 "good first issue" labels from the list below.
- [ ] Fill in the founder name and contact method on the X and LinkedIn profiles. Use the same avatar and banner from `brand/`.
- [ ] Optional: buy a short domain and point it to the demo. Keep `thela-tawny.vercel.app` in posts until it works.

Good first issues:

1. Add a Hindi menu import test case and alias samples.
2. Add an adapter example for a webhook order sink.
3. Add a menu import example for a DOCX menu.
4. Add an eval case for a destructive correction phrase.
5. Improve the menu drawer search to include option names.

## 4. Channel plan

Do these in order. Do not start paid ads.

| Priority | Channel | Goal | Rule |
| --- | --- | --- | --- |
| 1 | Founder X and LinkedIn | Get 20 real reactions and feedback | Post the clip, ask for feedback, reply to every comment |
| 2 | Direct outreach | Start 5 design partner conversations | Personal message per restaurant. No mass blasts. |
| 3 | Show HN | Developer credibility and GitHub stars | Post once. Share candid limits. Never ask for upvotes. |
| 4 | Reddit and Discord | Feedback and self-hosted users | Read each community rule. Adapt the post. No link-only drops. |
| 5 | Partners | Distribution through POS resellers, kiosk vendors, agencies | Offer a shared pilot, not a cold partnership deck |
| 6 | Product Hunt | Second wave after a feedback round | Launch only with a working onboarding story |
| Later | Press and investors | Warm intros only | Lead with evidence from pilots |

### Show HN plan

- Submit the repository URL. Put the live demo in the first comment.
- Best window: Tuesday to Thursday, morning US Eastern. That is evening IST. Pick one day and stay at the keyboard for 2 hours.
- Write the title plainly. Do not use "revolutionary" or "10x".
- Put the limits in the post. Honest limits reduce hostile comments.
- Do not ask friends for upvotes. Answer technical questions with details and links.

### Direct outreach plan

First market test: independent cafes and quick-service outlets in Mumbai with 1 to 10 outlets and customisable menus. Powai and nearby business districts are a sensible first loop because the seed menu is from Powai. This is a hypothesis to test.

Weekly target: 20 personal messages, 5 walk-ins or calls, 2 live demo sessions. A design partner is an outlet that runs Thela for 4 weeks and gives feedback.

Pilot offer:

- Free 4-week design partner pilot for the first 3 to 5 outlets.
- You import the menu and set up the kiosk. Show the owner the imported menu before it goes live.
- Measure what is observable: ordering time, clarification count, orders confirmed, guest feedback, staff feedback.
- Do not promise a sales lift before the pilot data exists.
- Ask for one thing at the end: a short quote and permission to share measured results.

## 5. Fourteen-day calendar

| Day | Action | Output |
| --- | --- | --- |
| 1 | Update repo, pin it, open the feedback Discussion, post the LinkedIn launch post with the vertical clip | First feedback and shares |
| 1 | Post the X thread with the GIF or 15-second clip | Developer reactions |
| 2 | Send 10 personal restaurant messages in Mumbai | 2 replies expected, not guaranteed |
| 3 | Post one build note: "Why I did not build a chat window" with a UI clip | Comments about the UX |
| 4 | Send 10 more restaurant messages and prepare the Show HN post | Outreach list and prepared copy |
| 5 | Submit Show HN in the morning US Eastern window | Traffic and GitHub stars |
| 5 | Reply to every comment for 2 hours. Post one honest learning the next day. | Trust and feedback |
| 6 | Follow up with every restaurant reply. Book 2 demos. | Calls on the calendar |
| 7 | Rest and collect feedback. Write down the 3 most common objections. | Message fixes |
| 8 | Post the menu import clip: PDF or photo to live menu | Interest from operators |
| 9 | Message 5 POS resellers or kiosk hardware vendors | 1 partner conversation |
| 10 | Publish a short post: "What I learned from 10 restaurant conversations" | Credibility |
| 11 | Run one demo for an operator. Ask for a pilot. | First pilot candidate |
| 12 | Post one technical note for developers: local fallbacks without keys | GitHub saves and forks |
| 13 | Share the vision doc with builders and operators | Feedback on analytics direction |
| 14 | Review numbers and choose the one channel with the most real conversations | Next 14-day plan |

## 6. Ready-to-post copy

Check character counts on the platform before posting. Attach the vertical clip to short posts and the GIF to X.

### X thread

Post 1:

> Restaurant kiosks don't need a chatbot. They need a waiter with an order pad.
>
> I built Thela: an open-source voice ordering layer for restaurant kiosks.
>
> Type or speak the whole order. The order slip and bill update as you go.
>
> Live demo: https://thela-tawny.vercel.app

Post 2:

> Most voice kiosk demos are a chat box with a microphone. Thela is not.
>
> Type "2 full afghani chaap with sweet lassi" and the order builds. ₹1,196.
>
> Then type ", make it one" or ", no sweet lassi". It handles additions, quantities, and removals in the same pad.
>
> [attach vertical clip or GIF]

Post 3:

> Bring any menu.
>
> Paste text, upload a PDF, or drop a menu photo. AI reads items, variants, and add-ons into Thela's format, then core validates every price and option.
>
> Thela Coffee is only demo menu data. Your menu is the point.

Post 4:

> Under the hood:
>
> • Pure TypeScript core, zero runtime dependencies
> • Thela Coffee: five drinks, real customisations, one live order pad, one paper slip
> • Real-time Sarvam speech to text writes partial transcripts into the pad and updates a live preview slip while the guest speaks
> • Local rule-based router and parser when you have no keys
> • 208 tests and 34/34 local evals with exact cart match
> • Hairline brewer, walnut hero, limestone counter, brass signal, paper slip

Post 5:

> MIT licensed. Star it, fork it, break it.
>
> Live demo: https://thela-tawny.vercel.app
> GitHub: https://github.com/pratham-darooka/thela
>
> What menu should I import next?

### LinkedIn post for restaurant operators

> Most restaurant kiosks make guests tap through categories, hunt for sizes, and wait for a staff member when something goes wrong.
>
> Thela is a different kind of kiosk. It is one order pad and one live order slip. A guest types or speaks the whole order, and the bill updates as they go. If they change their mind, they type a correction like "make it one" or "no sweet lassi", and the slip follows.
>
> We import any menu from text, a PDF, or a photo. AI reads the items, sizes, and add-ons, then the core validates every price before the menu goes live. The project is open source under MIT, and you keep your API keys and your data.
>
> I am looking for 3 to 5 cafes or quick-service outlets in Mumbai to run a free 4-week design partner pilot. We set up the kiosk and your menu. You give honest feedback.
>
> Try it here: https://thela-tawny.vercel.app
> Source: https://github.com/pratham-darooka/thela
>
> If you run a restaurant or advise one, tell me what would make a kiosk useful in a rush. [attach vertical clip]

### Show HN

Title: `Show HN: Thela – Open-source voice ordering layer for restaurant kiosks`

Body:

> Hi HN,
>
> Most restaurant voice demos I tried were chat windows with a microphone. A guest at a kiosk does not want a conversation. They want to say an order and see it written down correctly.
>
> Thela is an open-source kiosk app and core with one order pad and one live paper slip. The demo is Thela Coffee: a warm editorial counter with five drinks, inline customisation controls, a pointer-reactive Hairline brewer, and one ivory paper slip. Text, taps, or voice go into one pad. The slip updates as you go, corrections like "make it one" or "no ice" work in the same pad, and unclear names turn into short questions with tappable menu candidates instead of a chat log.
>
> The core is pure TypeScript with zero runtime dependencies. Speech to text (Sarvam), intent routing (Jev), order parsing and menu import (any OpenAI-compatible model), and text to speech (ElevenLabs) sit behind ports. With no keys, a local rule-based router and parser handle the whole flow.
>
> Menus are data. Paste text, upload a PDF, or drop a menu photo through the CLI or API, and the menu drafter turns items, variants, and add-ons into Thela's format. Core validates prices and rules before the menu loads. Thela Coffee is just demo data.
>
> Live demo: https://thela-tawny.vercel.app (voice input is on; the microphone needs HTTPS)
> Source: https://github.com/pratham-darooka/thela
>
> Limits to know: sessions and orders live in process memory, there is no POS or payment integration yet, and AI menu import is off on the hosted demo because it has no model key. The CLI supports it. 208 tests pass and the local eval suite passes 34/34 cases with an exact cart match.
>
> I would appreciate feedback on the ordering flow, the menu import format, and what a real POS adapter should do first.

### Reddit for r/selfhosted or r/SideProject

Post text (adapt to each community rule):

> I built Thela, an open-source voice and text ordering kiosk for restaurants. It runs with no API keys using local rule-based parsing. With keys, it uses Sarvam for speech to text, Jev for intent routing, an OpenAI-compatible model for order parsing, and ElevenLabs for speech.
>
> The main idea: one order pad and one live order slip, not a chat window. You can edit the pad with additions, removals, or corrections like "make it one" or "remove the lassi". Any menu imports from text, PDF, photo, or the Thela JSON format.
>
> MIT, TypeScript, Next.js 16, Radix primitives and Motion. Self-host docs are in the repo. Demo and source are in the comments. I would like feedback on the parser and on deployment on small kiosk hardware.

### Product Hunt draft (use after a feedback round)

- Name: Thela
- Tagline: "Say it once. The open-source voice ordering kiosk."
- Description: "Thela turns any restaurant menu into a voice or text ordering kiosk. Guests speak or type their whole order, the bill updates as they go, and corrections work in the same pad. Open source, MIT, POS-ready."
- First comment: share why you built it, the live demo, and the GitHub link. Do not ask for upvotes.

### Direct outreach to a restaurant owner

Subject: A 4-week kiosk pilot for [Restaurant Name]

> Hi [Name],
>
> I built Thela, an open-source voice and text ordering kiosk. A guest types or says their whole order and the bill updates live. It handles corrections like "make it one" without starting over. Any menu can be imported from a photo or PDF.
>
> I loved the menu at [Outlet Name], especially [specific item from their menu]. I would like to set up a free 4-week pilot for one outlet and learn what works in a real rush. You keep the code, menu, and data. No payment or card needed.
>
> Here is a 22-second demo: https://thela-tawny.vercel.app
> Source: https://github.com/pratham-darooka/thela
>
> Would a 15-minute call this week work?
>
> [Name]
> [Phone or email]

### WhatsApp message to a restaurant owner

> Hi [Name], I built an open-source voice ordering kiosk for restaurants. Guests say or type the whole order and the bill updates as they go. It imports your menu from a photo or PDF. I'm looking for 3 cafes in Mumbai for a free 4-week pilot. Can I show you a 22-second demo? https://thela-tawny.vercel.app

### Walk-in script

> Hi, I am [Name]. I built an open-source voice ordering kiosk for restaurants. A guest says or types their whole order and the bill updates live. May I show you a 22-second demo on my phone? If it fits [Outlet Name], I would like to set it up for a 4-week trial at no cost.

### Partner message for POS resellers and kiosk vendors

> Hi [Name], I built Thela, an open-source voice ordering layer for restaurant kiosks. It is POS-agnostic and has an open event contract plan for menu and revenue analytics. We are working with a few restaurants on pilots. Would your team be open to a call about a white-label or integration path? Video: https://thela-tawny.vercel.app

## 7. Content engine for weeks 2 to 6

Post 2 to 3 times per week. Every post shows the product or shares real feedback.

1. **Menu of the week:** import a public menu from photo to kiosk in a short clip. Credit and link the restaurant. Do not imply endorsement.
2. **Correction demos:** "make it one", "remove the lassi", "actually, no sweet lassi". Show the pad and bill changing.
3. **Voice order clips:** short real clips, with permission. Show the transcript in the pad.
4. **Architecture notes:** why core has zero deps, why local fallbacks matter, how prices stay out of the model.
5. **Before and after:** a messy menu photo and the structured menu preview after import.
6. **Evals as content:** show a failing case, fix it, show 34/34. Builds trust with developers.
7. **Operator lessons:** three things owners asked for during pilots. Real quotes only.
8. **Analytics direction:** share VISION.md and ask what KPIs owners would act on.
9. **Open-source asks:** label 2 good first issues and share them.
10. **Design notes:** Thela Coffee's inline menu-to-pad phrase flow, the paper slip as the only raised object, why there is no chat window, and the walnut, limestone, and brass rules. Credit Hairline, Hallmark, Unslop, Radix, and Motion where it fits.

## 8. Metrics and learning loop

Do not add trackers to the demo without a privacy notice. Start with what already exists.

| Metric | Where | Why it matters |
| --- | --- | --- |
| Unique visitors, referrers, clones | GitHub Insights, Traffic | Which channel sends builders |
| Stars, forks, watchers | GitHub | Developer interest |
| Issues and Discussions | GitHub | Product feedback quality |
| Comments and DMs | X, LinkedIn, Reddit, HN | Real conversations |
| Demo requests and pilot calls | Calendar and inbox | Commercial interest |
| Activated pilots | A restaurant running Thela | North star for the first month |
| Common objections | Notes | Fix positioning and product |

Review every Friday. Ask 3 questions:

1. Which channel created conversations, not just views?
2. What did restaurants ask for twice?
3. Which message made people try the demo?

Stop channels with no conversations after 2 attempts. Double down on the one with real pilot talks.

## 9. Guardrails

- Do not buy followers, stars, or upvotes.
- Do not post the same text to every community. Read the rules and adapt the angle.
- Do not invent customers, metrics, or case studies.
- Do not use restaurant names or logos without permission.
- Do not claim AI is perfect. It reads menus and orders, then core validates. Show the review step.
- Do not ask for email or guest phone data to run the demo.
- Do not hide the open-source core or the future paid cloud. State the open-core model plainly.
- Do not attack POS vendors or aggregators. Thela works beside them.

## 10. Open questions to settle before the launch

1. Which founder accounts will post? X, LinkedIn, and GitHub should use the same name and avatar.
2. What is the contact method for pilots? A phone number, a calendar link, or a direct message is better than no contact path.
3. Do we buy a short domain now, or keep the Vercel URL for the first two weeks?
4. Which Mumbai outlets should be on the first list of 20? Build it from public menus in Powai, Andheri, and Bandra.
5. Do we publish a short feedback form as a GitHub issue form for operators? A private form may get more honest replies.
6. When do we turn on hosted AI menu import on the demo? It needs a model key and a token budget cap.
