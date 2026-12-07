import { useEffect, useId, useMemo, useState } from "react";
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where
} from "firebase/firestore";
import { db } from "../services/firebase";
import { normalizeDocument, parseAccuracy, stripAnnotationTags } from "../utils/documents";
import AnnotatedTranscript from "./AnnotatedTranscript";
import ExportToolbar from "./ExportToolbar";
import MapSection from "./MapSection";

const PAGE_SIZE = 24;

function ArchiveImage({ src, alt, className, theme }) {
  const [failedSrc, setFailedSrc] = useState(null);
  if (!src || failedSrc === src) {
    return (
      <div
        className={`${className} flex items-center justify-center text-xs tracking-widest uppercase`}
        style={{ color: theme.subtext, backgroundColor: theme.surface }}
      >
        {src ? "Image unavailable" : "No preview"}
      </div>
    );
  }
  return <img src={src} alt={alt} className={className} onError={() => setFailedSrc(src)} />;
}

export default function ArchivesView({ theme }) {
  const searchId = useId();
  const scriptFilterId = useId();

  const [documents, setDocuments] = useState([]);
  const [lastDocSnap, setLastDocSnap] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedScript, setSelectedScript] = useState("ALL");
  const [selectedDoc, setSelectedDoc] = useState(null);

  useEffect(() => {
    let active = true;
    async function loadInitial() {
      setLoading(true);
      setErrorMsg("");
      try {
        const q = query(
          collection(db, "documents"),
          where("status", "==", "verified"),
          orderBy("reviewedAt", "desc"),
          limit(PAGE_SIZE)
        );
        const snap = await getDocs(q);
        if (!active) return;
        const items = snap.docs.map((d) => normalizeDocument(d.id, d.data()));
        setDocuments(items);
        setLastDocSnap(snap.docs[snap.docs.length - 1] || null);
        setHasMore(snap.docs.length === PAGE_SIZE);
      } catch (err) {
        console.error("Failed to load archives:", err);
        if (active) setErrorMsg(err?.message || "Could not load verified archives.");
      } finally {
        if (active) setLoading(false);
      }
    }
    loadInitial();
    return () => {
      active = false;
    };
  }, []);

  async function handleLoadMore() {
    if (!lastDocSnap || loadingMore) return;
    setLoadingMore(true);
    setErrorMsg("");
    try {
      const q = query(
        collection(db, "documents"),
        where("status", "==", "verified"),
        orderBy("reviewedAt", "desc"),
        startAfter(lastDocSnap),
        limit(PAGE_SIZE)
      );
      const snap = await getDocs(q);
      const nextItems = snap.docs.map((d) => normalizeDocument(d.id, d.data()));
      setDocuments((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        return [...prev, ...nextItems.filter((item) => !seen.has(item.id))];
      });
      setLastDocSnap(snap.docs[snap.docs.length - 1] || null);
      setHasMore(snap.docs.length === PAGE_SIZE);
    } catch (err) {
      console.error("Failed to load more archive records:", err);
      setErrorMsg(err?.message || "Could not load more archives.");
    } finally {
      setLoadingMore(false);
    }
  }

  const scriptOptions = useMemo(() => {
    const unique = new Set();
    documents.forEach((docItem) => {
      const s = (docItem.script || docItem.inferredScript || "").trim();
      if (s) unique.add(s);
    });
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [documents]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((docItem) => {
      const script = (docItem.script || docItem.inferredScript || "").trim();
      if (selectedScript !== "ALL" && script !== selectedScript) {
        return false;
      }
      if (!q) return true;

      const haystack = [
        script,
        docItem.era || "",
        docItem.summary || "",
        stripAnnotationTags(docItem.transcript)
      ].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [documents, searchQuery, selectedScript]);

  const isLight = theme.name === "LIGHT";

  if (selectedDoc) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 min-h-screen animate-[fadeIn_0.4s_ease-out]">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
          <button
            type="button"
            onClick={() => setSelectedDoc(null)}
            className="text-sm font-black tracking-widest uppercase hover:opacity-80"
            style={{ color: theme.subtext }}
          >
            &larr; Back to Archives
          </button>
          <ExportToolbar result={selectedDoc} theme={theme} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5">
            <div
              className="p-5 rounded-2xl border backdrop-blur-xl"
              style={{ backgroundColor: theme.headerBg, borderColor: theme.border, boxShadow: theme.cardShadow }}
            >
              <div className="text-[10px] font-black tracking-[0.3em] uppercase mb-4" style={{ color: theme.subtext }}>
                Verified Manuscript Specimen
              </div>
              <ArchiveImage
                src={selectedDoc.imageSrc}
                alt={selectedDoc.script || "Verified manuscript"}
                className="w-full h-auto min-h-48 rounded-xl object-contain max-h-[600px]"
                theme={theme}
              />
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col gap-8">
            <div
              className="p-8 rounded-2xl border backdrop-blur-xl"
              style={{ backgroundColor: theme.headerBg, borderColor: theme.border, boxShadow: theme.cardShadow }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pb-6 mb-6 border-b" style={{ borderColor: theme.border }}>
                <div>
                  <div className="text-[10px] uppercase font-black tracking-widest mb-2" style={{ color: theme.subtext }}>Script</div>
                  <div className="text-2xl font-heading font-black" style={{ color: theme.accent }}>{selectedDoc.script || "Unknown"}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-black tracking-widest mb-2" style={{ color: theme.subtext }}>Era</div>
                  <div className="text-2xl font-heading font-black" style={{ color: theme.accent }}>{selectedDoc.era || "Unknown"}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase font-black tracking-widest mb-2" style={{ color: theme.subtext }}>Accuracy</div>
                  <div className="text-2xl font-heading font-black" style={{ color: theme.accent }}>
                    {selectedDoc.overallAccuracy || `${parseAccuracy(selectedDoc.overallAccuracy)}%`}
                  </div>
                </div>
              </div>

              <h2 className="text-[10px] font-black tracking-widest uppercase mb-3" style={{ color: theme.subtext }}>
                Scientific Abstract
              </h2>
              <p className="text-lg font-light leading-relaxed italic border-l-[3px] pl-6 py-2 mb-6" style={{ color: theme.text, borderColor: theme.accent, backgroundColor: theme.surface }}>
                &ldquo;{selectedDoc.summary || "No summary available."}&rdquo;
              </p>

              <h2 className="text-[10px] font-black tracking-widest uppercase mb-3" style={{ color: theme.subtext }}>
                Modern Marathi Translation
              </h2>
              <p className="text-base leading-relaxed p-5 rounded-xl border" style={{ color: theme.text, borderColor: theme.border, backgroundColor: theme.surface, whiteSpace: "pre-wrap" }}>
                {selectedDoc.modernMarathi || "No translation available."}
              </p>
            </div>

            <div
              className="p-8 rounded-2xl border backdrop-blur-xl"
              style={{ backgroundColor: theme.headerBg, borderColor: theme.border, boxShadow: theme.cardShadow }}
            >
              <h2 className="text-xs font-bold tracking-[0.3em] uppercase mb-5" style={{ color: theme.subtext }}>
                Verified Paleographic Transcript
              </h2>
              <div className="text-lg font-serif leading-[2.2]" style={{ color: theme.text, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                <AnnotatedTranscript transcript={selectedDoc.transcript} theme={theme} />
              </div>
            </div>

            <MapSection locations={selectedDoc.locations} theme={theme} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 min-h-screen">
      <div className="mb-10 animate-[fadeIn_0.5s_ease-out]">
        <h1 className="text-4xl md:text-5xl font-heading font-black mb-2" style={{ color: theme.accent }}>
          Verified Manuscript Archives
        </h1>
        <p className="tracking-[0.2em] uppercase text-xs" style={{ color: theme.subtext }}>
          Explore scholar-verified historical scripts, translations, and geographic origins
        </p>
      </div>

      <search className="mb-10">
        <div
          className="p-5 rounded-2xl border grid grid-cols-1 md:grid-cols-3 gap-4 backdrop-blur-xl"
          style={{ backgroundColor: theme.headerBg, borderColor: theme.border, boxShadow: theme.cardShadow }}
        >
          <div className="md:col-span-2">
            <label htmlFor={searchId} className="block text-[10px] font-black tracking-widest uppercase mb-2" style={{ color: theme.subtext }}>
              Search Archives
            </label>
            <input
              id={searchId}
              name="archiveQuery"
              type="search"
              placeholder="Search by script, era, summary, or transcript keywords..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-[46px] rounded-xl border px-4 py-2.5 text-sm focus:outline-none"
              style={{ backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }}
            />
          </div>
          <div>
            <label htmlFor={scriptFilterId} className="block text-[10px] font-black tracking-widest uppercase mb-2" style={{ color: theme.subtext }}>
              Filter by Script
            </label>
            <select
              id={scriptFilterId}
              name="scriptFilter"
              value={selectedScript}
              onChange={(e) => setSelectedScript(e.target.value)}
              className="w-full min-h-[46px] rounded-xl border px-4 py-2.5 text-sm font-semibold focus:outline-none"
              style={{ backgroundColor: theme.surface, borderColor: theme.border, color: theme.accent }}
            >
              <option value="ALL">All Scripts</option>
              {scriptOptions.map((script) => (
                <option key={script} value={script}>{script}</option>
              ))}
            </select>
          </div>
        </div>
      </search>

      {errorMsg && (
        <div
          role="alert"
          className="mb-8 rounded-xl border border-red-500/60 bg-red-900/25 px-5 py-4 text-sm"
          style={{ color: isLight ? "#7f1d1d" : "#fecaca" }}
        >
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="text-center py-20 text-sm tracking-widest uppercase" style={{ color: theme.subtext }}>
          Loading verified archives...
        </div>
      ) : filteredDocuments.length === 0 ? (
        <div className="text-center py-20 rounded-2xl border" style={{ backgroundColor: theme.headerBg, borderColor: theme.border, color: theme.subtext }}>
          {documents.length === 0 ? "No verified manuscripts are archived yet." : "No archived manuscripts match your filter."}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-[fadeIn_0.5s_ease-out]">
            {filteredDocuments.map((docItem) => (
              <button
                type="button"
                key={docItem.id}
                onClick={() => setSelectedDoc(docItem)}
                className="text-left p-5 rounded-3xl border transition-all cursor-pointer backdrop-blur-xl hover:-translate-y-1 flex flex-col"
                style={{
                  backgroundColor: theme.headerBg,
                  borderColor: theme.border,
                  boxShadow: theme.cardShadow
                }}
              >
                <ArchiveImage
                  src={docItem.thumbSrc || docItem.imageSrc}
                  alt={docItem.script || "Archived manuscript"}
                  className="w-full h-48 object-cover rounded-2xl mb-4"
                  theme={theme}
                />
                <div className="flex justify-between items-center w-full mb-3">
                  <span className="bg-emerald-500/10 border border-emerald-500/30 text-[10px] font-black tracking-widest uppercase px-3 py-1 rounded-full" style={{ color: isLight ? "#065f46" : "#34d399" }}>
                    Verified
                  </span>
                  <span className="font-heading text-base font-bold" style={{ color: theme.accent }}>
                    {parseAccuracy(docItem.overallAccuracy)}%
                  </span>
                </div>
                <div className="font-black tracking-widest uppercase text-sm mb-1" style={{ color: theme.text }}>
                  {docItem.script || "Unknown Script"}
                </div>
                <div className="text-xs tracking-[0.2em] uppercase mb-3" style={{ color: theme.subtext }}>
                  {docItem.era || "Unknown Era"}
                </div>
                <p className="text-xs line-clamp-2 opacity-90" style={{ color: theme.subtext }}>
                  {docItem.summary || "No summary available."}
                </p>
              </button>
            ))}
          </div>

          {hasMore && (
            <div className="mt-10 flex justify-center">
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="px-8 py-3 rounded-xl border text-xs font-black uppercase tracking-widest transition-all hover:opacity-80 disabled:opacity-50"
                style={{ backgroundColor: theme.surface, borderColor: theme.border, color: theme.accent }}
              >
                {loadingMore ? "Loading..." : "Load More Archives"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
