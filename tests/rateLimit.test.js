import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { _resetMemoryRateLimits, checkRateLimit } from "../api/_lib/rateLimit.js";
import analyzeHandler from "../api/analyze.js";
import translateHandler from "../api/translate.js";

const originalFetch = globalThis.fetch;
const originalDateNow = Date.now;
const originalConsoleWarn = console.warn;
const originalUrl = process.env.UPSTASH_REDIS_REST_URL;
const originalToken = process.env.UPSTASH_REDIS_REST_TOKEN;

beforeEach(() => {
  _resetMemoryRateLimits();
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  Date.now = originalDateNow;
  console.warn = originalConsoleWarn;
  if (originalUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
  else process.env.UPSTASH_REDIS_REST_URL = originalUrl;
  if (originalToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
  else process.env.UPSTASH_REDIS_REST_TOKEN = originalToken;
});

function createReq(ip = "203.0.113.10") {
  return { headers: { "x-forwarded-for": ip } };
}

describe("rateLimit helper", () => {
  it("enforces in-memory limit, isolates namespaces, and resets after window", async () => {
    let now = 1000000;
    Date.now = () => now;

    const req = createReq("203.0.113.11");
    const first = await checkRateLimit(req, { namespace: "analyze", limitMax: 2, windowMs: 10000 });
    assert.deepEqual(first, { allowed: true, limit: 2, remaining: 1, retryAfterSeconds: 0 });

    const second = await checkRateLimit(req, { namespace: "analyze", limitMax: 2, windowMs: 10000 });
    assert.deepEqual(second, { allowed: true, limit: 2, remaining: 0, retryAfterSeconds: 0 });

    const blocked = await checkRateLimit(req, { namespace: "analyze", limitMax: 2, windowMs: 10000 });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.limit, 2);
    assert.equal(blocked.remaining, 0);
    assert.equal(blocked.retryAfterSeconds, 10);

    // Different endpoint namespace has its own bucket
    const translateHit = await checkRateLimit(req, { namespace: "translate", limitMax: 2, windowMs: 10000 });
    assert.equal(translateHit.allowed, true);
    assert.equal(translateHit.remaining, 1);

    // Window expires cleanly
    now += 10001;
    const afterReset = await checkRateLimit(req, { namespace: "analyze", limitMax: 2, windowMs: 10000 });
    assert.deepEqual(afterReset, { allowed: true, limit: 2, remaining: 1, retryAfterSeconds: 0 });
  });

  it("uses Upstash Redis REST pipeline when configured and allows within limit", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "secret-upstash-token";

    const calls = [];
    globalThis.fetch = async (url, options) => {
      calls.push({ url, options, body: JSON.parse(options.body) });
      if (calls.length === 1) {
        return new Response(JSON.stringify([{ result: 1 }, { result: -1 }]), { status: 200 });
      }
      return new Response(JSON.stringify([{ result: 1 }]), { status: 200 });
    };

    const res = await checkRateLimit(createReq("198.51.100.5"), {
      namespace: "analyze",
      limitMax: 20,
      windowMs: 60000
    });

    assert.deepEqual(res, { allowed: true, limit: 20, remaining: 19, retryAfterSeconds: 0 });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://redis.example.upstash.io/pipeline");
    assert.equal(calls[0].options.headers.Authorization, "Bearer secret-upstash-token");
    assert.deepEqual(calls[0].body, [
      ["INCR", "ratelimit:analyze:198.51.100.5"],
      ["PTTL", "ratelimit:analyze:198.51.100.5"]
    ]);
    assert.deepEqual(calls[1].body, [
      ["PEXPIRE", "ratelimit:analyze:198.51.100.5", 60000]
    ]);
  });

  it("returns 429 metadata when Upstash counter exceeds limit", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.upstash.io/";
    process.env.UPSTASH_REDIS_REST_TOKEN = "secret-upstash-token";

    globalThis.fetch = async () => new Response(
      JSON.stringify([{ result: 31 }, { result: 42100 }]),
      { status: 200 }
    );

    const res = await checkRateLimit(createReq("198.51.100.6"), {
      namespace: "translate",
      limitMax: 30,
      windowMs: 60000
    });

    assert.deepEqual(res, { allowed: false, limit: 30, remaining: 0, retryAfterSeconds: 43 });
  });

  it("falls back to in-memory limiter and logs warning on Upstash network error", async () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "secret-upstash-token";

    const warnings = [];
    console.warn = (...args) => warnings.push(args.join(" "));
    globalThis.fetch = async () => {
      throw new Error("ECONNRESET");
    };

    const res = await checkRateLimit(createReq("198.51.100.7"), {
      namespace: "analyze",
      limitMax: 20,
      windowMs: 60000
    });

    assert.equal(res.allowed, true);
    assert.equal(res.remaining, 19);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /falling back/i);
  });

  it("attaches X-RateLimit-* and Retry-After headers in API handlers", async () => {
    const createMockRes = () => {
      const headers = {};
      return {
        statusCode: 0,
        headers,
        body: "",
        setHeader(k, v) { headers[k.toLowerCase()] = v; },
        end(c) { this.body = c || ""; }
      };
    };

    const reqAnalyze = {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.50" },
      body: { mimeType: "image/svg+xml", base64Image: "abc" }
    };
    const r1 = createMockRes();
    await analyzeHandler(reqAnalyze, r1);
    assert.equal(r1.headers["x-ratelimit-limit"], "20");
    assert.equal(r1.headers["x-ratelimit-remaining"], "19");

    // Exhaust translate limit (30) for 192.0.2.51
    for (let i = 0; i < 30; i++) {
      const r = createMockRes();
      await translateHandler({
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.51" },
        body: { text: "a", targetLang: "fr" }
      }, r);
      assert.equal(r.statusCode, 400);
    }

    const blockedRes = createMockRes();
    await translateHandler({
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.51" },
      body: { text: "a", targetLang: "en" }
    }, blockedRes);
    assert.equal(blockedRes.statusCode, 429);
    assert.equal(blockedRes.headers["x-ratelimit-limit"], "30");
    assert.equal(blockedRes.headers["x-ratelimit-remaining"], "0");
    assert.ok(Number(blockedRes.headers["retry-after"]) >= 1);
  });
});
