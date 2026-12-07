import { createHash } from "node:crypto";
import { ALLOWED_MIME_TYPES, prepareApiRequest, sendJson } from "./_lib/geminiProxy.js";
import { runAnalyzePipeline } from "./_lib/analyzePipeline.js";
import { getCachedDocument, persistAnalyzedDocument } from "./_lib/firebaseAdmin.js";

// Accommodates up to 10 MB images after base64 expansion (~13.4 MB)
const ANALYZE_MAX_BYTES = 15 * 1024 * 1024;
const MAX_IMAGE_THUMB_CHARS = 300000;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function validateImageThumb(imageThumb) {
  if (imageThumb === undefined || imageThumb === null || imageThumb === "") {
    return { valid: true, value: null };
  }
  if (typeof imageThumb !== "string" || imageThumb.length > MAX_IMAGE_THUMB_CHARS) {
    return { valid: false, error: "imageThumb exceeds maximum allowed size." };
  }
  if (imageThumb.startsWith("data:image/jpeg;base64,")) {
    const encoded = imageThumb.slice("data:image/jpeg;base64,".length);
    if (!encoded || !BASE64_PATTERN.test(encoded)) {
      return { valid: false, error: "Invalid imageThumb base64 payload." };
    }
    return { valid: true, value: imageThumb };
  }
  if (imageThumb.startsWith("https://")) {
    return { valid: true, value: imageThumb };
  }
  return { valid: false, error: "Unsupported imageThumb URL format." };
}

function validateImageUrl(imageUrl) {
  if (imageUrl === undefined || imageUrl === null || imageUrl === "") {
    return { valid: true, value: null };
  }
  if (typeof imageUrl !== "string" || imageUrl.length > 2048 || !imageUrl.startsWith("https://")) {
    return { valid: false, error: "Unsupported imageUrl format." };
  }
  return { valid: true, value: imageUrl };
}

export default async function handler(req, res) {
  const body = await prepareApiRequest(req, res, {
    maxBytes: ANALYZE_MAX_BYTES,
    rateLimitMax: 20,
    rateLimitNamespace: "analyze"
  });
  if (!body) return;

  const { base64Image, mimeType, imageThumb, imageUrl } = body;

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

  const thumbCheck = validateImageThumb(imageThumb);
  if (!thumbCheck.valid) {
    sendJson(res, 400, { error: thumbCheck.error });
    return;
  }

  const urlCheck = validateImageUrl(imageUrl);
  if (!urlCheck.valid) {
    sendJson(res, 400, { error: urlCheck.error });
    return;
  }

  try {
    const hash = createHash("sha256").update(normalizedBase64).digest("hex");
    const cached = await getCachedDocument(hash);
    if (cached) {
      sendJson(res, 200, cached);
      return;
    }

    const geminiResult = await runAnalyzePipeline(normalizedBase64, mimeType);
    const persisted = await persistAnalyzedDocument({
      hash,
      geminiResult,
      imageThumb: thumbCheck.value,
      imageUrl: urlCheck.value
    });

    sendJson(res, 200, {
      ...geminiResult,
      _cached: false,
      _persisted: persisted
    });
  } catch (err) {
    const statusCode = Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 502;
    sendJson(res, statusCode, { error: err?.message || "Document analysis failed." });
  }
}
