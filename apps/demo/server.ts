import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Duplex } from "node:stream";
import { loadEnvConfig } from "@next/env";
import { attachVoiceStream, parseVoiceStreamKeyterms, refuseVoiceStream } from "@thela/adapters";
import { WebSocketServer } from "ws";
import { consumeVoiceQuota, voiceRateLimitMessage } from "./src/server/voice-rate-limit";
import {
  createRealtimeSpeechToTextFromEnv,
  incomingMessageToRequest,
  webSocketTransport,
} from "./src/server/voice-stream";

const rootDir = dirname(fileURLToPath(import.meta.url));
const dev = !process.argv.includes("--prod") && process.env.NODE_ENV !== "production";
if (!process.env.NODE_ENV) Reflect.set(process.env, "NODE_ENV", dev ? "development" : "production");

const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOSTNAME?.trim() || "localhost";
const VOICE_PATH = "/api/voice/stream";

type NextRequestHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;
type NextUpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => Promise<void>;

async function start(): Promise<void> {
  loadEnvConfig(rootDir, dev);

  const { default: next } = await import("next");
  const app = next({ dev, hostname, port, dir: rootDir });
  await app.prepare();

  // Next's custom-server wrapper lazily adds its own upgrade listener on the HTTP server.
  // Use the prepared handlers directly so this server owns every upgrade: Next keeps HMR,
  // and /api/voice/stream goes to the speech relay. Pin Next so this internal shape is checked.
  const internals = app as unknown as {
    getInit?: () => { requestHandler?: NextRequestHandler; upgradeHandler?: NextUpgradeHandler };
  };
  const init = typeof internals.getInit === "function" ? internals.getInit() : undefined;
  const handle = init?.requestHandler;
  const nextUpgrade = init?.upgradeHandler;
  if (!handle || !nextUpgrade) {
    throw new Error("The installed Next.js version does not expose the custom server request handlers.");
  }

  const realtimeStt = createRealtimeSpeechToTextFromEnv(process.env);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  const server = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      console.error("[thela] request failed", error);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
  });

  server.on("upgrade", (req, socket, head) => {
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      socket.destroy();
      return;
    }
    if (url.pathname !== VOICE_PATH) {
      void nextUpgrade(req, socket, head).catch((error: unknown) => {
        console.error("[thela] upgrade failed", error);
        socket.destroy();
      });
      return;
    }

    void (async () => {
      try {
        if (!realtimeStt) {
          wss.handleUpgrade(req, socket, head, (ws) => {
            refuseVoiceStream(webSocketTransport(ws), {
              code: "VOICE_NOT_CONFIGURED",
              message: "Live voice input is not configured. Please type your order.",
              fatal: true,
            });
          });
          return;
        }
        const quota = await consumeVoiceQuota(incomingMessageToRequest(req));
        const keyterms = parseVoiceStreamKeyterms(url.searchParams.get("keyterms"));
        wss.handleUpgrade(req, socket, head, (ws) => {
          const transport = webSocketTransport(ws);
          if (!quota.allowed) {
            refuseVoiceStream(transport, {
              code: "VOICE_RATE_LIMITED",
              message: voiceRateLimitMessage(quota.retryAfterSeconds),
              fatal: true,
              retryAfterSeconds: quota.retryAfterSeconds,
            });
            return;
          }
          attachVoiceStream({ transport, stt: realtimeStt, keyterms });
        });
      } catch (error) {
        console.error("[thela] voice stream upgrade failed", error);
        socket.destroy();
      }
    })();
  });

  server.listen(port, hostname, () => {
    console.log(`> Thela kiosk ready at http://${hostname}:${port} (${dev ? "development" : "production"})`);
  });

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      server.close();
      void app
        .close()
        .catch(() => undefined)
        .finally(() => process.exit(0));
    });
  }
}

void start().catch((error: unknown) => {
  console.error("[thela] server failed to start", error);
  process.exit(1);
});
