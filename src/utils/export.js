import { stripAnnotationTags } from "./documents.js";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]
  ));
}

export function formatPlainTextExport(result) {
  const script = result?.script || result?.inferredScript || "Unknown";
  const era = result?.era || "Unknown";
  const accuracy = result?.overallAccuracy || "N/A";
  const summary = result?.summary || "No summary available.";
  const transcript = stripAnnotationTags(result?.transcript) || "No transcript extracted.";
  const modernMarathi = result?.modernMarathi || "No translation available.";

  const lines = [
    "LipiSutra Paleographic Transcript Export",
    "========================================",
    `Script: ${script}`,
    `Era: ${era}`,
    `Accuracy: ${accuracy}`,
    "",
    "Summary",
    "-------",
    summary,
    "",
    "Original Transcript",
    "-------------------",
    transcript,
    "",
    "Modern Marathi Translation",
    "--------------------------",
    modernMarathi
  ];

  const locations = Array.isArray(result?.locations) ? result.locations : [];
  const placeNames = locations
    .map((loc) => (typeof loc === "string" ? loc : loc?.name || ""))
    .filter(Boolean);
  if (placeNames.length > 0) {
    lines.push("", "Referenced Locations", "--------------------", ...placeNames);
  }

  return lines.join("\n");
}

export function formatJsonExport(result) {
  const payload = {
    exportedAt: new Date().toISOString(),
    script: result?.script || result?.inferredScript || "Unknown",
    era: result?.era || "Unknown",
    overallAccuracy: result?.overallAccuracy ?? null,
    summary: result?.summary || "",
    transcript: stripAnnotationTags(result?.transcript),
    rawTranscript: result?.transcript || "",
    modernMarathi: result?.modernMarathi || "",
    locations: Array.isArray(result?.locations) ? result.locations : []
  };
  return JSON.stringify(payload, null, 2);
}

export async function copyToClipboard(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  if (typeof document !== "undefined") {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    if (ok) return;
  }

  throw new Error("Clipboard access is unavailable in this browser.");
}

export function downloadFile(content, filename, mimeType = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printDocument(result) {
  if (typeof window === "undefined") return;

  const printWin = window.open("", "_blank");
  if (!printWin) {
    window.print();
    return;
  }

  // Mitigate reverse-tabnabbing without returning null from window.open
  printWin.opener = null;

  const script = escapeHtml(result?.script || result?.inferredScript || "Unknown");
  const era = escapeHtml(result?.era || "Unknown");
  const accuracy = escapeHtml(result?.overallAccuracy || "N/A");
  const summary = escapeHtml(result?.summary || "No summary available.");
  const transcript = escapeHtml(stripAnnotationTags(result?.transcript) || "No transcript extracted.");
  const modernMarathi = escapeHtml(result?.modernMarathi || "No translation available.");

  printWin.document.open();
  printWin.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>LipiSutra — ${script}</title>
  <style>
    body { font-family: Georgia, serif; max-width: 780px; margin: 40px auto; padding: 0 24px; color: #1a0800; line-height: 1.6; }
    h1 { font-size: 24px; margin-bottom: 4px; color: #6B2D0E; }
    .meta { font-family: system-ui, sans-serif; font-size: 13px; color: #5c3317; margin-bottom: 24px; border-bottom: 1px solid #d6c5ab; padding-bottom: 12px; }
    h2 { font-family: system-ui, sans-serif; font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase; color: #6B2D0E; margin-top: 24px; }
    pre { white-space: pre-wrap; word-break: break-word; font-family: Georgia, serif; font-size: 16px; background: #faf6ef; padding: 16px; border: 1px solid #e5d5b5; border-radius: 8px; }
  </style>
</head>
<body>
  <h1>LipiSutra Manuscript Record</h1>
  <div class="meta">Script: <strong>${script}</strong> &nbsp;|&nbsp; Era: <strong>${era}</strong> &nbsp;|&nbsp; Accuracy: <strong>${accuracy}</strong></div>
  <h2>Scientific Abstract</h2>
  <p>${summary}</p>
  <h2>Original Paleographic Transcript</h2>
  <pre>${transcript}</pre>
  <h2>Modern Marathi Translation</h2>
  <pre>${modernMarathi}</pre>
</body>
</html>`);
  printWin.document.close();
  printWin.focus();
  printWin.print();
}
