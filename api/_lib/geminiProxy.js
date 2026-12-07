export const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const ALLOWED_LANGS = new Set(["en", "hi", "gu", "te"]);
export const LANG_NAMES = {
  en: "English",
  hi: "Hindi",
  gu: "Gujarati",
  te: "Telugu"
};

const DEFAULT_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite"
];
const FALLBACK_STATUSES = new Set([404, 503]);
const RETRY_ROUNDS = 2;
const RETRY_DELAY_MS = 3000;
const REQUEST_TIMEOUT_MS = 90000;
const TOTAL_DEADLINE_MS = 180000;

const RATE_LIMIT_WINDOW_MS = 60000;
const MAX_RATE_ENTRIES = 1000;
const rateBuckets = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function sendJson(res, statusCode, payload, extraHeaders = {}) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [key, value] of Object.entries(extraHeaders)) {
    res.setHeader(key, value);
  }
  res.end(JSON.stringify(payload));
}

function getClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

// Per-instance fixed-window IP limiter; swap for Redis/Upstash in multi-instance deployments.
function checkRateLimit(req, limitMax) {
  const now = Date.now();
  if (rateBuckets.size > MAX_RATE_ENTRIES) {
    for (const [key, entry] of rateBuckets.entries()) {
      if (entry.resetAt <= now) rateBuckets.delete(key);
    }
  }

  const ip = getClientIp(req);
  const existing = rateBuckets.get(ip);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (existing.count >= limitMax) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

class RequestError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

async function readJsonBody(req, maxBytes) {
  const contentLengthHeader = req.headers["content-length"];
  if (contentLengthHeader !== undefined) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      throw new RequestError(413, "Request payload exceeds the maximum allowed size.");
    }
  }

  // Serverless platforms like Vercel may pre-parse req.body before invoking the handler.
  if (req.body !== undefined) {
    if (typeof req.body === "string") {
      if (Buffer.byteLength(req.body, "utf8") > maxBytes) {
        throw new RequestError(413, "Request payload exceeds the maximum allowed size.");
      }
      try {
        const parsed = JSON.parse(req.body);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new RequestError(400, "JSON body must be an object.");
        }
        return parsed;
      } catch (err) {
        if (err instanceof RequestError) throw err;
        throw new RequestError(400, "Invalid JSON request body.");
      }
    }

    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > maxBytes) {
        throw new RequestError(413, "Request payload exceeds the maximum allowed size.");
      }
      try {
        const parsed = JSON.parse(req.body.toString("utf8"));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new RequestError(400, "JSON body must be an object.");
        }
        return parsed;
      } catch (err) {
        if (err instanceof RequestError) throw err;
        throw new RequestError(400, "Invalid JSON request body.");
      }
    }

    if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) {
      if (Buffer.byteLength(JSON.stringify(req.body), "utf8") > maxBytes) {
        throw new RequestError(413, "Request payload exceeds the maximum allowed size.");
      }
      return req.body;
    }

    throw new RequestError(400, "JSON body must be an object.");
  }

  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      req.destroy();
      throw new RequestError(413, "Request payload exceeds the maximum allowed size.");
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    throw new RequestError(400, "Request body is required.");
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new RequestError(400, "JSON body must be an object.");
    }
    return parsed;
  } catch (err) {
    if (err instanceof RequestError) throw err;
    throw new RequestError(400, "Invalid JSON request body.");
  }
}

export async function prepareApiRequest(req, res, { maxBytes, rateLimitMax = 20 }) {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method not allowed." }, { Allow: "POST" });
    return null;
  }

  const contentType = String(req.headers["content-type"] || "").toLowerCase();
  if (!contentType.includes("application/json")) {
    sendJson(res, 415, { error: "Content-Type must be application/json." });
    return null;
  }

  const rate = checkRateLimit(req, rateLimitMax);
  if (!rate.allowed) {
    sendJson(
      res,
      429,
      { error: "Too many requests. Please wait a moment and try again." },
      { "Retry-After": String(rate.retryAfterSeconds) }
    );
    return null;
  }

  try {
    return await readJsonBody(req, maxBytes);
  } catch (err) {
    const statusCode = err instanceof RequestError ? err.statusCode : 400;
    sendJson(res, statusCode, { error: err.message });
    return null;
  }
}

function getModelList() {
  const override = process.env.GEMINI_MODEL?.trim();
  if (override && /^[a-zA-Z0-9._-]+$/.test(override)) {
    return [override, ...DEFAULT_MODELS.filter((m) => m !== override)];
  }
  return DEFAULT_MODELS;
}

async function tryModel(model, apiKey, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify(body),
        signal: controller.signal
      }
    );

    const text = await response.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      return {
        error: {
          code: response.status || 502,
          message: "Gemini returned an invalid response payload."
        }
      };
    }

    if (!response.ok && !data.error) {
      return {
        error: {
          code: response.status,
          message: `Gemini request failed with status ${response.status}.`
        }
      };
    }

    return data;
  } catch (err) {
    if (err.name === "AbortError") {
      return {
        error: {
          code: 503,
          message: `Gemini model ${model} took too long to respond. Please try again.`
        }
      };
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateContent(body) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error("Server Gemini API key is not configured.");
    err.statusCode = 500;
    throw err;
  }

  const models = getModelList();
  let lastError;
  const deadline = Date.now() + TOTAL_DEADLINE_MS;

  for (let round = 0; round < RETRY_ROUNDS; round++) {
    if (round > 0) await sleep(RETRY_DELAY_MS);
    for (const model of models) {
      if (Date.now() > deadline) {
        const timeoutErr = lastError || new Error("Gemini took too long to respond. Please try again.");
        timeoutErr.statusCode = 504;
        throw timeoutErr;
      }

      const data = await tryModel(model, apiKey, body);
      if (!data.error) return data;

      const status = Number(data.error.code) || 502;
      lastError = new Error(data.error.message || "Gemini API error");
      lastError.statusCode = status;

      if (!FALLBACK_STATUSES.has(status)) {
        throw lastError;
      }
      console.warn(`Gemini model ${model} unavailable (${status}), trying fallback model.`);
    }
  }

  throw lastError || new Error("Gemini service unavailable.");
}
