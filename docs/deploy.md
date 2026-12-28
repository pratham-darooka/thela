# Deploy

The demo is a Next.js 16 app. You can run it locally, build it for a Node server, or deploy it to Vercel.

## Build and run

```bash
npm install
npm run build
npm run start
```

The production server listens on port 3000. Set provider keys in the server environment. The footer links to GitHub and credits the design tools.

`npm run build` builds the Next.js app. `npm run dev` and `npm run start` run `apps/demo/server.ts`, a small Node server that serves Next.js and upgrades `/api/voice/stream` for live speech to text. On Vercel, `apps/demo/src/app/api/voice/stream/route.ts` handles the same path with `upgradeWebSocket` from `@vercel/functions`.

## Deploy the demo to Vercel

The public demo runs at [thela-tawny.vercel.app](https://thela-tawny.vercel.app). The editorial Thela Coffee page is `/` and the full-screen counter is `/kiosk`. Voice input is enabled when `SARVAM_API_KEY` holds a valid key (stored as a sensitive Production and Preview variable). The intent router, order parser, spoken replies, and AI menu import are off because no other provider keys are set. Sarvam text to speech stays off until `SARVAM_TTS=on` is set. Local rules handle text, tap, and voice ordering, and Thela JSON imports stay in memory.

1. Import `pratham-darooka/thela` in Vercel.
2. Set the Root Directory to `apps/demo`.
3. Keep the npm workspace install. Vercel detects `package-lock.json` at the repository root.
4. Add optional environment variables under Project Settings: `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, `SARVAM_API_KEY`, `SARVAM_STT_MODEL`, `SARVAM_STT_LANGUAGE`, `SARVAM_TTS`, `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER`, `SARVAM_TTS_LANGUAGE`, `JEV_API_KEY`, `ELEVENLABS_API_KEY`, `MENU_ID`.
5. Deploy. The build command is `npm run build` in `@thela/demo`.

### Deploy from the CLI

The Vercel project Root Directory is `apps/demo`, so run the CLI from the repository root. Do not run it inside `apps/demo`, because the CLI would upload that folder as the root and Vercel would look for a nested `apps/demo` again.

```bash
vercel deploy --prod --yes --project thela --scope hr1z0n
```

Then open `https://thela-tawny.vercel.app` and check the title, the order flow on `/kiosk`, and `/opengraph-image.png`. A failed deployment on the production target does not move the alias.

Automatic Git deployments are not active for this project. After a push to `main`, run the command above and verify the alias.

The seed menu files live outside `apps/demo`, so `apps/demo/next.config.ts` traces them into the server bundle for the page and API routes.

### Demo limits on Vercel

- Sessions and placed orders live in process memory. A new server instance starts empty.
- Imported menus are saved to `/tmp/thela-menus` on Vercel. The memory cache serves them for the life of the instance, but they do not persist across cold starts.
- Serverless instances can differ between requests. For reliable imports in production, point `MENU_DIR` to a persistent writable volume or replace the menu catalog with a database adapter.
- Live voice needs WebSocket connections on Vercel Functions (Fluid compute, public beta). The relay caps one utterance at 30 seconds and the route sets `maxDuration = 60`. If the socket cannot connect, drops, or stalls, the browser falls back to the REST clip path, which works on ordinary HTTP functions.

## Protect the shared Sarvam key

The public demo uses one Sarvam key, so voice input has two limits.

1. **Edge firewall.** A Vercel Firewall custom rule named `Voice demo abuse guard` limits `POST /api/turn` prefix requests to 10 per IP in 60 seconds. Excess requests are denied with HTTP 403 before they reach the function. Hobby allows one rate limit rule. The rule is published to production.
2. **Application quota.** The demo counts each live stream upgrade (`/api/voice/stream`) and each multipart fallback clip (`POST /api/turn`) before it opens a provider request or reads audio. Each live utterance spends one credit. A failed stream that falls back to a REST clip can spend a second credit. Defaults are strict:
   - 5 utterances per IP per minute
   - 20 utterances per IP per hour
   - 40 utterances across all visitors per hour
   - 200 utterances across all visitors per day
   - 2 MB maximum fallback clip size
   - 16,000 bytes maximum streaming audio frame, 30 seconds maximum utterance

   The edge firewall rule `Voice demo abuse guard` currently matches `POST /api/turn` prefix requests. Add a rule or extend the match to `GET /api/voice/stream` upgrades if you want edge protection before the application quota; the relay checks the application quota before opening Sarvam. A refused stream receives a structured WebSocket error and the browser stops listening.

When a quota is spent, the route returns HTTP 429 with a `Retry-After` header and `VOICE_RATE_LIMITED`. The demo shows the wait time and suggests typing instead. Counters are keyed by a SHA-256 hash of the client IP, so raw IP addresses are not stored.

Set `VOICE_RATE_LIMIT_PER_MINUTE`, `VOICE_RATE_LIMIT_PER_HOUR`, `VOICE_GLOBAL_LIMIT_PER_HOUR`, and `VOICE_GLOBAL_LIMIT_PER_DAY` to tune the application quota.

The application counters live in process memory unless a shared store is set. Each server instance then has its own global quota, and per-visitor limits depend on the edge firewall and traffic shape. For a hard global cap across serverless instances, set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` and `KV_REST_API_TOKEN`) from an Upstash Redis REST store. The limiter uses fixed windows in Redis and falls back to local memory if the store fails.

Test a limit locally with a low quota:

```bash
VOICE_RATE_LIMIT_PER_MINUTE=2 npm run dev
```

Then send three multipart requests to `/api/turn` and check that the third returns 429 with `Retry-After`.

To inspect the firewall rule from the CLI:

```bash
vercel firewall rules list --cwd apps/demo
vercel firewall rules inspect "Voice demo abuse guard" --cwd apps/demo
```

## Production checklist

The demo is not a storefront deployment yet. Before you use Thela with real guests:

- Replace `InMemorySessionStore` with a shared store such as Redis or a database. Keep sessions sticky or shared across instances.
- Replace `InMemoryOrderSink` with a POS adapter. Handle retries, idempotency keys, and order status.
- Add authentication and rate limits to every API route. The demo routes are open.
- Serve over HTTPS. Browsers block microphone access on plain HTTP origins other than localhost.
- Protect imported menu storage and review AI-imported menus before service.
- Keep provider keys server-side. Rotate them if a key leaks. The browser only talks to `/api/voice/stream`; never pass the Sarvam key to the client.
- Verify one spoken order on the deployed URL after deploy. Live voice needs WebSockets and outbound WSS access to `api.sarvam.ai`. If streaming is unavailable, voice uses the REST fallback.
- Add monitoring for provider errors, stream failures, model output failures, and order failures.
- Review the data policy for speech, text, and menu images that you send to providers.
