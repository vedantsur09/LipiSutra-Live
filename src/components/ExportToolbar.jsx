import { useEffect, useRef, useState } from "react";
import {
  copyToClipboard,
  downloadFile,
  formatJsonExport,
  formatPlainTextExport,
  printDocument
} from "../utils/export";

function slugifyScript(script) {
  const clean = String(script || "manuscript")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean || "manuscript";
}

export default function ExportToolbar({ result, theme }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const copyTimerRef = useRef(null);

  useEffect(() => {
    return () => clearTimeout(copyTimerRef.current);
  }, []);

  if (!result) return null;

  const baseName = `lipisutra-${slugifyScript(result.script || result.inferredScript)}`;

  async function handleCopy() {
    setCopyError("");
    try {
      await copyToClipboard(formatPlainTextExport(result));
      setCopied(true);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      setCopyError(err?.message || "Could not copy transcript.");
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="px-3.5 py-2 rounded-xl border text-[10px] font-black uppercase tracking-widest transition-all hover:opacity-80"
          style={{
            backgroundColor: copied ? theme.accentGlow : theme.surface,
            borderColor: theme.border,
            color: copied ? theme.buttonText : theme.accent
          }}
        >
          {copied ? "Copied!" : "Copy"}
        </button>
        <button
          type="button"
          onClick={() => downloadFile(formatPlainTextExport(result), `${baseName}.txt`, "text/plain;charset=utf-8")}
          className="px-3.5 py-2 rounded-xl border text-[10px] font-black uppercase tracking-widest transition-all hover:opacity-80"
          style={{ backgroundColor: theme.surface, borderColor: theme.border, color: theme.accent }}
        >
          Download .txt
        </button>
        <button
          type="button"
          onClick={() => downloadFile(formatJsonExport(result), `${baseName}.json`, "application/json;charset=utf-8")}
          className="px-3.5 py-2 rounded-xl border text-[10px] font-black uppercase tracking-widest transition-all hover:opacity-80"
          style={{ backgroundColor: theme.surface, borderColor: theme.border, color: theme.accent }}
        >
          Download .json
        </button>
        <button
          type="button"
          onClick={() => printDocument(result)}
          className="px-3.5 py-2 rounded-xl border text-[10px] font-black uppercase tracking-widest transition-all hover:opacity-80"
          style={{ backgroundColor: theme.surface, borderColor: theme.border, color: theme.accent }}
        >
          Print / PDF
        </button>
      </div>
      {copyError && (
        <div role="alert" className="text-xs text-red-400">
          {copyError}
        </div>
      )}
    </div>
  );
}
