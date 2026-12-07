import { ALLOWED_MIME_TYPES, prepareApiRequest, sendJson } from "./_lib/geminiProxy.js";
import { runAnalyzePipeline } from "./_lib/analyzePipeline.js";

// Accommodates up to 10 MB images after base64 expansion (~13.4 MB)
const ANALYZE_MAX_BYTES = 15 * 1024 * 1024;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export default async function handler(req, res) {
  const body = await prepareApiRequest(req, res, {
    maxBytes: ANALYZE_MAX_BYTES,
    rateLimitMax: 20,
    rateLimitNamespace: "analyze"
  });
  if (!body) return;

  const { base64Image, mimeType } = body;

  if (typeof mimeType !== "string" || !ALLOWED_MIME_TYPES.has(mimeType)) {
    sendJson(res, 400, { error: "Unsupported image format. Please use JPEG, PNG, or WebP." });
    return;
  }

  if (typeof base64Image !== "string") {
    sendJson(res, 400, { error: "base64Image must be a non-empty string." });
    return;
  }

  const normalizedBase64 = base64Image.replace(/\s+/g, "");
  if (!normalizedBase64 || !BASE64_PATTERN.test(normalizedBase64)) {
    sendJson(res, 400, { error: "Invalid base64 image payload." });
    return;
  }

  try {
    const result = await runAnalyzePipeline(normalizedBase64, mimeType);
    sendJson(res, 200, result);
  } catch (err) {
    const statusCode = Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 502;
    sendJson(res, statusCode, { error: err?.message || "Document analysis failed." });
  }
}
