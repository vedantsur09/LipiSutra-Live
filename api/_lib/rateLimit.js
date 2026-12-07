const DEFAULT_WINDOW_MS = 60000;
const MAX_RATE_ENTRIES = 1000;
const REDIS_TIMEOUT_MS = 2000;
const memoryBuckets = new Map();

export function getClientIp(req) {
  const forwarded = req?.headers?.["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  return req?.socket?.remoteAddress || "unknown";
}

export function _resetMemoryRateLimits() {
  memoryBuckets.clear();
}

function checkMemoryRateLimit(key, limitMax, windowMs) {
  const now = Date.now();
  if (memoryBuckets.size > MAX_RATE_ENTRIES) {
    for (const [entryKey, entry] of memoryBuckets.entries()) {
      if (entry.resetAt <= now) memoryBuckets.delete(entryKey);
    }
  }

  const existing = memoryBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    memoryBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      limit: limitMax,
      remaining: Math.max(0, limitMax - 1),
      retryAfterSeconds: 0
    };
  }

  if (existing.count >= limitMax) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return {
      allowed: false,
      limit: limitMax,
      remaining: 0,
      retryAfterSeconds
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    limit: limitMax,
    remaining: Math.max(0, limitMax - existing.count),
    retryAfterSeconds: 0
  };
}

async function callUpstashPipeline(baseUrl, token, commands) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REDIS_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(commands),
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`Upstash REST returned status ${response.status}`);
    }
    const results = await response.json();
    if (!Array.isArray(results)) {
      throw new Error("Upstash REST returned invalid pipeline payload.");
    }
    return results;
  } finally {
    clearTimeout(timer);
  }
}

async function checkUpstashRateLimit(baseUrl, token, key, limitMax, windowMs) {
  const results = await callUpstashPipeline(baseUrl, token, [
    ["INCR", key],
    ["PTTL", key]
  ]);

  const count = Number(results[0]?.result);
  let pttl = Number(results[1]?.result);

  if (!Number.isFinite(count) || results[0]?.error) {
    throw new Error(results[0]?.error || "Invalid INCR response from Upstash");
  }

  // Ensure every fresh or TTL-less key expires at the window boundary
  if (count === 1 || !Number.isFinite(pttl) || pttl < 0) {
    await callUpstashPipeline(baseUrl, token, [["PEXPIRE", key, windowMs]]);
    pttl = windowMs;
  }

  const allowed = count <= limitMax;
  return {
    allowed,
    limit: limitMax,
    remaining: Math.max(0, limitMax - count),
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(pttl / 1000))
  };
}

export async function checkRateLimit(
  req,
  { namespace = "api", limitMax = 20, windowMs = DEFAULT_WINDOW_MS } = {}
) {
  const ip = getClientIp(req);
  const key = `ratelimit:${namespace}:${ip}`;
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (upstashUrl && upstashToken) {
    try {
      return await checkUpstashRateLimit(upstashUrl, upstashToken, key, limitMax, windowMs);
    } catch (err) {
      console.warn("Distributed rate limit check failed, falling back to in-memory limiter:", err.message);
    }
  }

  return checkMemoryRateLimit(key, limitMax, windowMs);
}
