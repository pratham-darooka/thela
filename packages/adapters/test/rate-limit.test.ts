import { describe, expect, it } from "vitest";
import {
  FixedWindowRateLimiter,
  MemoryRateLimitStore,
  UpstashRateLimitStore,
  type FetchLike,
} from "../src";

type Captured = { url: string; init: RequestInit | undefined };

function fakeFetch(handler: (captured: Captured) => Response | Promise<Response>): { fetchImpl: FetchLike; calls: Captured[] } {
  const calls: Captured[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const captured = { url, init };
    calls.push(captured);
    return handler(captured);
  }) as FetchLike;
  return { fetchImpl, calls };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("FixedWindowRateLimiter with MemoryRateLimitStore", () => {
  it("allows the limit, blocks the next hit, and resets after the window", async () => {
    const limiter = new FixedWindowRateLimiter(new MemoryRateLimitStore());
    const rule = { limit: 2, windowMs: 1000 };

    const first = await limiter.hit("voice:a:minute", rule, 1000);
    expect(first).toEqual({ allowed: true, limit: 2, remaining: 1, retryAfterMs: 0, resetAtMs: 2000 });

    const second = await limiter.hit("voice:a:minute", rule, 1100);
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(0);

    const blocked = await limiter.hit("voice:a:minute", rule, 1400);
    expect(blocked).toEqual({ allowed: false, limit: 2, remaining: 0, retryAfterMs: 600, resetAtMs: 2000 });

    const nextWindow = await limiter.hit("voice:a:minute", rule, 2000);
    expect(nextWindow.allowed).toBe(true);
    expect(nextWindow.remaining).toBe(1);
    expect(nextWindow.resetAtMs).toBe(3000);

    const otherKey = await limiter.hit("voice:b:minute", rule, 1400);
    expect(otherKey.allowed).toBe(true);
    expect(otherKey.remaining).toBe(1);
  });

  it("rejects invalid rules", async () => {
    const limiter = new FixedWindowRateLimiter(new MemoryRateLimitStore());
    await expect(limiter.hit("k", { limit: 0, windowMs: 1000 })).rejects.toThrowError(RangeError);
    await expect(limiter.hit("k", { limit: 1, windowMs: 0 })).rejects.toThrowError(RangeError);
    expect(() => new MemoryRateLimitStore(0)).toThrowError(RangeError);
  });

  it("bounds stored keys and keeps live counters", async () => {
    const store = new MemoryRateLimitStore(3);
    await store.increment("a", 100, 0);
    await store.increment("b", 100, 1);
    await store.increment("c", 100, 2);
    expect(store.size).toBe(3);

    await store.increment("d", 100, 3);
    expect(store.size).toBe(3);
    const b = await store.increment("b", 100, 4);
    expect(b.count).toBe(2);

    const expiring = new MemoryRateLimitStore(3);
    await expiring.increment("old1", 10, 0);
    await expiring.increment("old2", 10, 0);
    await expiring.increment("old3", 10, 0);
    await expiring.increment("fresh", 1000, 50);
    expect(expiring.size).toBe(1);
  });
});

describe("UpstashRateLimitStore", () => {
  it("increments, sets the expiry on the first hit, and reads the TTL", async () => {
    const { fetchImpl, calls } = fakeFetch(() => {
      if (calls.length === 1) return jsonResponse([{ result: 1 }, { result: -1 }]);
      return jsonResponse([{ result: 1 }]);
    });
    const store = new UpstashRateLimitStore({ url: "https://redis.example/", token: "test-token", fetchImpl });
    const hitOnFirst = await store.increment("voice:global:hour", 60_000, 10_000);

    expect(hitOnFirst).toEqual({ count: 1, resetAtMs: 70_000 });
    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toBe("https://redis.example/pipeline");
    expect(calls[0]?.init?.method).toBe("POST");
    expect((calls[0]?.init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer test-token");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual([
      ["INCR", "thela:rate-limit:v1:voice:global:hour"],
      ["PTTL", "thela:rate-limit:v1:voice:global:hour"],
    ]);
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual([
      ["PEXPIRE", "thela:rate-limit:v1:voice:global:hour", 60_000],
    ]);

    const existingFetch = fakeFetch(() => jsonResponse([{ result: 4 }, { result: 1500 }]));
    const store2 = new UpstashRateLimitStore({ url: "https://redis.example", token: "t", fetchImpl: existingFetch.fetchImpl });
    await expect(store2.increment("existing", 60_000, 20_000)).resolves.toEqual({ count: 4, resetAtMs: 21_500 });
    expect(existingFetch.calls).toHaveLength(1);
  });

  it("reports store errors safely", async () => {
    const failing = fakeFetch(() => jsonResponse([{ error: "ERR value is not an integer" }, { result: -1 }]));
    const store = new UpstashRateLimitStore({ url: "https://redis.example", token: "t", fetchImpl: failing.fetchImpl });
    await expect(store.increment("k", 60_000, 0)).rejects.toThrowError(/rate limit store error/);

    const httpError = fakeFetch(() => jsonResponse({ error: "unauthorized" }, 401));
    const store2 = new UpstashRateLimitStore({ url: "https://redis.example", token: "bad", fetchImpl: httpError.fetchImpl });
    await expect(store2.increment("k", 60_000, 0)).rejects.toThrowError(/HTTP 401/);

    const badJson = fakeFetch(() => new Response("not json", { status: 200 }));
    const store3 = new UpstashRateLimitStore({ url: "https://redis.example", token: "t", fetchImpl: badJson.fetchImpl });
    await expect(store3.increment("k", 60_000, 0)).rejects.toThrowError(/invalid JSON/);
  });
});
