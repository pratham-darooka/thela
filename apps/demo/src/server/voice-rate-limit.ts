import { createHash } from "node:crypto";
import {
  FixedWindowRateLimiter,
  MemoryRateLimitStore,
  UpstashRateLimitStore,
  type RateLimitStore,
} from "@thela/adapters";

export type VoiceRateLimitConfig = {
  perMinute: number;
  perHour: number;
  globalPerHour: number;
  globalPerDay: number;
};

export const DEFAULT_VOICE_RATE_LIMIT: VoiceRateLimitConfig = {
  perMinute: 5,
  perHour: 20,
  globalPerHour: 40,
  globalPerDay: 200,
};

export type VoiceRateLimitDecision =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number; limit: number };

function formatWait(seconds: number): string {
  if (seconds >= 3600) {
    const hours = Math.ceil(seconds / 3600);
    return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  }
  if (seconds >= 60) {
    const minutes = Math.ceil(seconds / 60);
    return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  }
  return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
}

/** One user-facing message for REST audio and streaming voice quota refusals. */
export function voiceRateLimitMessage(retryAfterSeconds: number): string {
  return `Voice demo limit reached. Type your order, or try again in ${formatWait(retryAfterSeconds)}.`;
}

type GuardState = {
  limiter: FixedWindowRateLimiter;
  fallback: FixedWindowRateLimiter;
  config: VoiceRateLimitConfig;
};

const GUARD_KEY = Symbol.for("thela.voice-rate-limit");

function readPositiveInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback;
}

/** Read quota overrides from the environment. Invalid values fall back to strict defaults. */
export function readVoiceRateLimitConfig(env: Record<string, string | undefined> = process.env): VoiceRateLimitConfig {
  return {
    perMinute: readPositiveInt(env.VOICE_RATE_LIMIT_PER_MINUTE, DEFAULT_VOICE_RATE_LIMIT.perMinute),
    perHour: readPositiveInt(env.VOICE_RATE_LIMIT_PER_HOUR, DEFAULT_VOICE_RATE_LIMIT.perHour),
    globalPerHour: readPositiveInt(env.VOICE_GLOBAL_LIMIT_PER_HOUR, DEFAULT_VOICE_RATE_LIMIT.globalPerHour),
    globalPerDay: readPositiveInt(env.VOICE_GLOBAL_LIMIT_PER_DAY, DEFAULT_VOICE_RATE_LIMIT.globalPerDay),
  };
}

function createStore(env: Record<string, string | undefined>): RateLimitStore {
  const url = env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN;
  if (url && token) return new UpstashRateLimitStore({ url, token });
  return new MemoryRateLimitStore();
}

function getGuard(): GuardState {
  const store = globalThis as typeof globalThis & { [GUARD_KEY]?: GuardState };
  let guard = store[GUARD_KEY];
  if (!guard) {
    const memory = new MemoryRateLimitStore();
    guard = {
      limiter: new FixedWindowRateLimiter(createStore(process.env)),
      fallback: new FixedWindowRateLimiter(memory),
      config: readVoiceRateLimitConfig(),
    };
    store[GUARD_KEY] = guard;
  }
  return guard;
}

/** Hash the client IP so raw addresses never sit in memory or a shared store. */
export function voiceClientKey(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = realIp || forwarded || "unknown";
  return createHash("sha256").update(ip).digest("hex").slice(0, 24);
}

async function evaluate(
  limiter: FixedWindowRateLimiter,
  checks: Array<{ key: string; limit: number; windowMs: number }>,
  nowMs: number,
): Promise<VoiceRateLimitDecision> {
  // Stop at the first spent bucket. A throttled client must not burn broader global counters.
  for (const check of checks) {
    const result = await limiter.hit(check.key, { limit: check.limit, windowMs: check.windowMs }, nowMs);
    if (!result.allowed) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(result.retryAfterMs / 1000)),
        limit: result.limit,
      };
    }
  }
  return { allowed: true };
}

/**
 * Spend the voice transcription quota for one audio clip request.
 * Checks per-IP minute and hour caps plus global hour and day caps.
 * A shared Upstash store applies caps across instances. If it fails, the process falls back to local memory.
 */
export async function consumeVoiceQuota(request: Request, nowMs: number = Date.now()): Promise<VoiceRateLimitDecision> {
  const { limiter, fallback, config } = getGuard();
  const client = voiceClientKey(request);
  const checks = [
    { key: `voice:ip:${client}:minute`, limit: config.perMinute, windowMs: 60_000 },
    { key: `voice:ip:${client}:hour`, limit: config.perHour, windowMs: 3_600_000 },
    { key: "voice:global:hour", limit: config.globalPerHour, windowMs: 3_600_000 },
    { key: "voice:global:day", limit: config.globalPerDay, windowMs: 86_400_000 },
  ];
  try {
    return await evaluate(limiter, checks, nowMs);
  } catch (error) {
    console.warn(
      `[thela] voice rate limit store failed, using local memory: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    return evaluate(fallback, checks, nowMs);
  }
}
