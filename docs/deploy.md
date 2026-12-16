# Deploy

The demo is a Next.js 16 app. You can run it locally, build it for a Node server, or deploy it to Vercel.

## Build and run

```bash
npm install
npm run build
npm run start
```

The production server listens on port 3000. Set provider keys in the server environment. The footer shows which providers are active.

## Deploy the demo to Vercel

The public demo runs at [thela-phi.vercel.app](https://thela-phi.vercel.app). Voice input is on through Sarvam (`SARVAM_API_KEY` is stored as a sensitive Production and Preview variable). The intent router, order parser, spoken replies, and AI menu import are off because no other provider keys are set. Local rules handle text ordering, and Thela JSON imports stay in memory.

1. Import `pratham-darooka/thela` in Vercel.
2. Set the Root Directory to `apps/demo`.
3. Keep the npm workspace install. Vercel detects `package-lock.json` at the repository root.
4. Add optional environment variables under Project Settings: `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, `SARVAM_API_KEY`, `JEV_API_KEY`, `ELEVENLABS_API_KEY`, `MENU_ID`.
5. Deploy. The build command is `npm run build` in `@thela/demo`.

The seed menu files live outside `apps/demo`, so `apps/demo/next.config.ts` traces them into the server bundle for the page and API routes.

### Demo limits on Vercel

- Sessions and placed orders live in process memory. A new server instance starts empty.
- Imported menus are saved to `/tmp/thela-menus` on Vercel. The memory cache serves them for the life of the instance, but they do not persist across cold starts.
- Serverless instances can differ between requests. For reliable imports in production, point `MENU_DIR` to a persistent writable volume or replace the menu catalog with a database adapter.

## Production checklist

The demo is not a storefront deployment yet. Before you use Thela with real guests:

- Replace `InMemorySessionStore` with a shared store such as Redis or a database. Keep sessions sticky or shared across instances.
- Replace `InMemoryOrderSink` with a POS adapter. Handle retries, idempotency keys, and order status.
- Add authentication and rate limits to every API route. The demo routes are open.
- Serve over HTTPS. Browsers block microphone access on plain HTTP origins other than localhost.
- Protect imported menu storage and review AI-imported menus before service.
- Keep provider keys server-side. Rotate them if a key leaks.
- Add monitoring for provider errors, model output failures, and order failures.
- Review the data policy for speech, text, and menu images that you send to providers.
