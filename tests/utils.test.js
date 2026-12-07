import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDiffTranscript } from "../src/utils/diff.js";
import {
  normalizeDocument,
  parseAccuracy,
  stripAnnotationTags,
  toResult
} from "../src/utils/documents.js";
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  isSupportedImage,
  isWithinSizeLimit
} from "../src/utils/images.js";
import {
  formatJsonExport,
  formatPlainTextExport
} from "../src/utils/export.js";

describe("diff utility", () => {
  it("marks only changed or inserted words using LCS", () => {
    const out = buildDiffTranscript("king issued decree today", "king promptly issued royal decree today");
    assert.equal(out, "king <verified>promptly</verified> issued <verified>royal</verified> decree today");
  });

  it("preserves whitespace and newlines", () => {
    const out = buildDiffTranscript("line one\nline two", "line one\nline three");
    assert.equal(out, "line one\nline <verified>three</verified>");
  });

  it("falls back to linear prefix/suffix diff above 3000 words", () => {
    const words = Array.from({ length: 3005 }, (_, idx) => `w${idx}`);
    const orig = words.join(" ");
    const editedWords = [...words];
    editedWords[1500] = "UPDATED_WORD";
    const out = buildDiffTranscript(orig, editedWords.join(" "));

    assert.ok(out.includes("w1499 <verified>UPDATED_WORD</verified> w1501"));
    assert.ok(!out.includes("<verified>w0</verified>"));
    assert.ok(!out.includes("<verified>w3004</verified>"));
  });
});

describe("document normalization utilities", () => {
  it("strips predict, reconstruct, and verified annotation tags", () => {
    const raw = 'Hello <predict confidence="0.7">world</predict> <reconstruct>of</reconstruct> <verified>scripts</verified>';
    assert.equal(stripAnnotationTags(raw), "Hello world of scripts");
  });

  it("parses percentage strings, decimals, and missing values", () => {
    assert.equal(parseAccuracy("85%"), 85);
    assert.equal(parseAccuracy(0.74), 74);
    assert.equal(parseAccuracy(92), 92);
    assert.equal(parseAccuracy(null), 0);
  });

  it("merges legacy and nested fields with historian_output taking priority", () => {
    const merged = toResult({
      script: "Legacy",
      ai_output: { script: "Modi", era: "18th C", summary: "AI summary" },
      historian_output: { summary: "Verified summary" }
    });
    assert.equal(merged.script, "Legacy");
    assert.equal(merged.era, "18th C");
    assert.equal(merged.summary, "Verified summary");
  });

  it("normalizes queue and dashboard metadata and prefers Storage URLs over legacy thumbnails", () => {
    const legacy = normalizeDocument("abc123", {
      status: "verified",
      view_count: 7,
      image_thumb: "data:image/jpeg;base64,abc",
      ai_output: { script: "Devanagari", overallAccuracy: "91%" }
    });
    assert.equal(legacy.isVerified, true);
    assert.equal(legacy.searchCount, 7);
    assert.equal(legacy.thumbSrc, "data:image/jpeg;base64,abc");
    assert.equal(legacy.imageSrc, "data:image/jpeg;base64,abc");

    const storageDoc = normalizeDocument("def456", {
      status: "pending",
      imageUrl: "https://firebasestorage.googleapis.com/v0/b/test/o/scan.jpg",
      image_thumb: "https://firebasestorage.googleapis.com/v0/b/test/o/thumb.jpg",
      ai_output: { script: "Modi" }
    });
    assert.equal(storageDoc.thumbSrc, "https://firebasestorage.googleapis.com/v0/b/test/o/thumb.jpg");
    assert.equal(storageDoc.imageSrc, "https://firebasestorage.googleapis.com/v0/b/test/o/scan.jpg");
    assert.equal(storageDoc.imageUrl, "https://firebasestorage.googleapis.com/v0/b/test/o/scan.jpg");
  });
});

describe("image validation utilities", () => {
  it("allows only JPEG, PNG, and WebP MIME types", () => {
    assert.deepEqual(ALLOWED_IMAGE_TYPES, ["image/jpeg", "image/png", "image/webp"]);
    assert.equal(isSupportedImage({ type: "image/jpeg" }), true);
    assert.equal(isSupportedImage({ type: "image/png" }), true);
    assert.equal(isSupportedImage({ type: "image/webp" }), true);
    assert.equal(isSupportedImage({ type: "image/svg+xml" }), false);
    assert.equal(isSupportedImage(null), false);
  });

  it("enforces the 10 MB file size limit", () => {
    assert.equal(isWithinSizeLimit({ size: 1024 }), true);
    assert.equal(isWithinSizeLimit({ size: MAX_IMAGE_BYTES }), true);
    assert.equal(isWithinSizeLimit({ size: MAX_IMAGE_BYTES + 1 }), false);
    assert.equal(isWithinSizeLimit({ size: 0 }), false);
  });
});

describe("export utilities", () => {
  const sampleResult = {
    script: "Modi",
    era: "18th Century",
    overallAccuracy: "88%",
    summary: "Royal administrative grant.",
    transcript: 'श्री <predict confidence="0.8">राजा</predict> <verified>आज्ञा</verified>',
    modernMarathi: "राजाची आज्ञा.",
    locations: [{ name: "Satara", lat: 17.68, lng: 74.01 }]
  };

  it("formats plain text export with stripped annotation tags", () => {
    const text = formatPlainTextExport(sampleResult);
    assert.match(text, /Script: Modi/);
    assert.match(text, /Era: 18th Century/);
    assert.match(text, /श्री राजा आज्ञा/);
    assert.doesNotMatch(text, /<predict|<verified/);
    assert.match(text, /Satara/);
  });

  it("formats structured JSON export preserving clean and raw transcripts", () => {
    const parsed = JSON.parse(formatJsonExport(sampleResult));
    assert.equal(parsed.script, "Modi");
    assert.equal(parsed.transcript, "श्री राजा आज्ञा");
    assert.equal(parsed.rawTranscript, sampleResult.transcript);
    assert.equal(parsed.locations[0].name, "Satara");
    assert.ok(parsed.exportedAt);
  });
});
