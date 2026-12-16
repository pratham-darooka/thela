import { errorMessage, isRecord, type FetchLike } from "../internal/http";

export type RateLimitRule = {
  /** Maximum requests allowed in the window. */
  limit: number;
  windowMs: number;
};

export type RateLimitStoreHit = {
  count: number;
  resetAtMs: number;
};

/** Store port for fixed-window counters. Use a shared store when several server instances run. */
export interface RateLimitStore {
  increment(key: string, windowMs: number, nowMs: number): Promise<RateLimitStoreHit>;
}

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterMs: number;
  resetAtMs: number;
};

function assertRule(rule: RateLimitRule): void {
  if (!Number.isInteger(rule.limit) || rule.limit < 1) {
    throw new RangeError("rate limit must be one or more");
  }
  if (!Number.isInteger(rule.windowMs) || rule.windowMs < 1) {
    throw new RangeError("rate limit window must be one or more milliseconds");
  }
}

/** Fixed-window limiter. Counters stay in one process, so each instance keeps its own quota. */
export class FixedWindowRateLimiter {
  private readonly store: RateLimitStore;

  constructor(store: RateLimitStore) {
    this.store = store;
  }

  async hit(key: string, rule: RateLimitRule, nowMs: number = Date.now()): Promise<RateLimitResult> {
    assertRule(rule);
    const { count, resetAtMs } = await this.store.increment(key, rule.windowMs, nowMs);
    const allowed = count <= rule.limit;
    return {
      allowed,
      limit: rule.limit,
      remaining: Math.max(0, rule.limit - count),
      retryAfterMs: allowed ? 0 : Math.max(0, resetAtMs - nowMs),
      resetAtMs,
    };
  }
}

type Bucket = { count: number; resetAtMs: number };

/** Bounded in-process store. Expired buckets are pruned before the map can grow without limit. */
export class MemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxKeys: number;

  constructor(maxKeys = 10_000) {
    if (!Number.isInteger(maxKeys) || maxKeys < 1) {
      throw new RangeError("maxKeys must be one or more");
    }
    this.maxKeys = maxKeys;
  }

  async increment(key: string, windowMs: number, nowMs: number): Promise<RateLimitStoreHit> {
    const existing = this.buckets.get(key);
    if (existing && existing.resetAtMs > nowMs) {
      existing.count += 1;
      return { count: existing.count, resetAtMs: existing.resetAtMs };
    }
    const bucket: Bucket = { count: 1, resetAtMs: nowMs + windowMs };
    this.buckets.set(key, bucket);
    this.prune(nowMs);
    return { count: bucket.count, resetAtMs: bucket.resetAtMs };
  }

  get size(): number {
    return this.buckets.size;
  }

  private prune(nowMs: number): void {
    if (this.buckets.size < this.maxKeys) return;
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAtMs <= nowMs) this.buckets.delete(key);
    }
    if (this.buckets.size < this.maxKeys) return;
    // Still full of live buckets. Drop the soonest-expiring ones to bound memory.
    const overflow = this.buckets.size - this.maxKeys;
    if (overflow <= 0) return;
    const oldest = [...this.buckets.entries()].sort((left, right) => left[1].resetAtMs - right[1].resetAtMs).slice(0, overflow);
    for (const [key] of oldest) this.buckets.delete(key);
  }
}

export type UpstashRateLimitStoreConfig = {
  url: string;
  token: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  prefix?: string;
};

function readPipeInteger(value: unknown, index: number): number {
  if (!Array.isArray(value)) throw new Error("rate limit store returned an invalid pipeline");
  const entry = value[index];
  if (!isRecord(entry)) throw new Error("rate limit store returned an invalid pipeline");
  if (typeof entry.error === "string") throw new Error(`rate limit store error: ${entry.error.slice(0, 120)}`);
  if (typeof entry.result !== "number" || !Number.isFinite(entry.result)) {
    throw new Error("rate limit store returned a non-numeric result");
  }
  return entry.result;
}

/**
 * Shared fixed-window store over an Upstash Redis REST API.
 * Use it on serverless hosts where each instance has its own memory.
 * The first hit sets the expiry, then reads the TTL for the reset time.
 */
export class UpstashRateLimitStore implements RateLimitStore {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private readonly prefix: string;

  constructor(config: UpstashRateLimitStoreConfig) {
    this.baseUrl = config.url.replace(/\/+$/, "");
    this.token = config.token;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 3000;
    this.prefix = config.prefix ?? "thela:rate-limit:v1:";
  }

  private async pipeline(commands: unknown[][]): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/pipeline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(commands),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new Error(`rate limit store request failed: ${errorMessage(error)}`);
    }
    const raw = await response.text().catch((error: unknown) => {
      throw new Error(`rate limit store response failed: ${errorMessage(error)}`);
    });
    if (!response.ok) {
      throw new Error(`rate limit store HTTP ${response.status}`);
    }
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      throw new Error("rate limit store returned invalid JSON");
    }
  }

  async increment(key: string, windowMs: number, nowMs: number): Promise<RateLimitStoreHit> {
    const redisKey = `${this.prefix}${key}`;
    const values = await this.pipeline([
      ["INCR", redisKey],
      ["PTTL", redisKey],
    ]);
    const count = readPipeInteger(values, 0);
    const ttl = readPipeInteger(values, 1);
    if (ttl > 0) {
      return { count, resetAtMs: nowMs + ttl };
    }
    await this.pipeline([["PEXPIRE", redisKey, windowMs]]);
    return { count, resetAtMs: nowMs + windowMs };
  }
}
