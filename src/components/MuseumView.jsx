import { useState, useEffect } from "react";
import { db } from "../services/firebase";
import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where
} from "firebase/firestore";
import { normalizeDocument, parseAccuracy } from "../utils/documents";

const PULSE_DURATION_MS = 1500;
const FEED_LIMIT = 50;
const CORRECTIONS_EXPORT_LIMIT = 200;

function useCountUp(target, duration = 1200) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let start = 0;
    const step = Math.max(1, Math.ceil(target / (duration / 16)));
    const timer = setInterval(() => {
      start += step;
      if (start >= target) { setValue(target); clearInterval(timer); }
      else setValue(start);
    }, 16);
    return () => clearInterval(timer);
  }, [target, duration]);
  return value;
}

export default function MuseumView({ theme }) {
  const [docs, setDocs] = useState([]);
  const [stats, setStats] = useState({
    totalDocs: 0,
    digitizedCount: 0,
    pendingCount: 0,
    avgConfidence: 0,
    correctionsCount: 0
  });
  const [pulseTotal, setPulseTotal] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState({ type: "", text: "" });

  const animTotal = useCountUp(stats.totalDocs);
  const animDigi = useCountUp(stats.digitizedCount);
  const animPend = useCountUp(stats.pendingCount);
  const animConf = useCountUp(stats.avgConfidence);
  const animCorrections = useCountUp(stats.correctionsCount);

  useEffect(() => {
    let pulseTimer;
    let isMounted = true;
    let countSeq = 0;

    const docsCol = collection(db, "documents");
    const correctionsCol = collection(db, "corrections");
    const q = query(docsCol, orderBy("timestamp", "desc"), limit(FEED_LIMIT));

    const unsub = onSnapshot(q, async (snapshot) => {
      if (!isMounted) return;
      const boundedDocs = snapshot.docs.map((d) => normalizeDocument(d.id, d.data()));
      setDocs(boundedDocs);

      const withAccuracy = boundedDocs.filter((d) => d.overallAccuracy !== undefined && d.overallAccuracy !== null);
      const accuracySum = withAccuracy.reduce((sum, d) => sum + parseAccuracy(d.overallAccuracy), 0);
      const avgConfidence = withAccuracy.length > 0 ? Math.round(accuracySum / withAccuracy.length) : 0;

      const seq = ++countSeq;
      let totalDocs = boundedDocs.length;
      let digitizedCount = boundedDocs.filter((d) => d.isVerified).length;
      let pendingCount = totalDocs - digitizedCount;
      let correctionsCount = 0;

      try {
        const [totalSnap, verifiedSnap, pendingSnap, correctionsSnap] = await Promise.all([
          getCountFromServer(docsCol),
          getCountFromServer(query(docsCol, where("status", "==", "verified"))),
          getCountFromServer(query(docsCol, where("status", "==", "pending"))),
          getCountFromServer(correctionsCol)
        ]);
        if (!isMounted || seq !== countSeq) return;
        totalDocs = totalSnap.data().count;
        digitizedCount = verifiedSnap.data().count;
        pendingCount = pendingSnap.data().count;
        correctionsCount = correctionsSnap.data().count;
      } catch (err) {
        console.warn("Server aggregation count unavailable, using bounded feed counts:", err.message);
      }

      if (!isMounted || seq !== countSeq) return;

      setStats({
        totalDocs,
        digitizedCount,
        pendingCount,
        avgConfidence,
        correctionsCount
      });

      setPulseTotal(true);
      clearTimeout(pulseTimer);
      pulseTimer = setTimeout(() => setPulseTotal(false), PULSE_DURATION_MS);
    }, (error) => console.error("Museum dashboard failed to load:", error));

    return () => {
      isMounted = false;
      unsub();
      clearTimeout(pulseTimer);
    };
  }, []);

  async function handleDownloadCorrections() {
    if (isExporting) return;
    setIsExporting(true);
    setExportMessage({ type: "", text: "" });

    try {
      const q = query(
        collection(db, "corrections"),
        orderBy("reviewedAt", "desc"),
        limit(CORRECTIONS_EXPORT_LIMIT)
      );
      const snapshot = await getDocs(q);
      if (snapshot.empty) {
        setExportMessage({ type: "status", text: "No correction audit records found yet." });
        return;
      }

      const jsonl = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return JSON.stringify({
          id: docSnap.id,
          ...data,
          reviewedAt: data.reviewedAt?.toDate?.()?.toISOString?.() ?? null
        });
      }).join("\n");

      const blob = new Blob([jsonl], { type: "application/x-ndjson;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `lipisutra-corrections-${new Date().toISOString().slice(0, 10)}.jsonl`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      setExportMessage({
        type: "status",
        text: `Exported ${snapshot.docs.length} correction record${snapshot.docs.length === 1 ? "" : "s"}.`
      });
    } catch (err) {
      console.error("Corrections export failed:", err);
      setExportMessage({
        type: "alert",
        text: err?.message || "Failed to export correction records."
      });
    } finally {
      setIsExporting(false);
    }
  }

  const recentFive = docs.slice(0, 5);
  const isLight = theme.name === "LIGHT";

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 animate-[fadeIn_0.5s_ease-out]">
      {/* Role Banner */}
      <div className="rounded-xl border p-5 mb-8 border-l-4 shadow-md flex items-center" style={{ backgroundColor: theme.surface, borderColor: theme.border, borderLeftColor: theme.accent, boxShadow: theme.cardShadow }}>
        <strong className="text-lg" style={{ color: theme.accent }}>🏛️ Museum Admin Mode</strong>
      </div>

      {/* Analytics Dashboard */}
      <div className="rounded-xl border shadow-xl p-8 mb-12" style={{ backgroundColor: theme.headerBg, borderColor: theme.border, boxShadow: theme.cardShadow }}>
        <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4 mb-8" style={{ borderColor: theme.border }}>
          <h3 className="text-2xl font-heading" style={{ color: theme.accent }}>
            📊 Collection Analytics
          </h3>
          <button
            type="button"
            onClick={handleDownloadCorrections}
            disabled={isExporting}
            className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all hover:opacity-90 disabled:opacity-50"
            style={{ backgroundColor: theme.accentGlow, color: theme.buttonText, boxShadow: theme.cardShadow }}
          >
            {isExporting ? "Exporting..." : "Download Corrections JSONL"}
          </button>
        </div>

        {exportMessage.text && (
          <div
            role={exportMessage.type === "alert" ? "alert" : "status"}
            className={`mb-6 flex items-center justify-between gap-4 rounded-xl border px-4 py-3 text-sm ${
              exportMessage.type === "alert"
                ? "border-red-500/60 bg-red-900/25"
                : "border-emerald-500/40 bg-emerald-900/20"
            }`}
            style={{
              color: exportMessage.type === "alert"
                ? (isLight ? "#7f1d1d" : "#fecaca")
                : (isLight ? "#065f46" : "#a7f3d0")
            }}
          >
            <span>{exportMessage.text}</span>
            <button
              type="button"
              onClick={() => setExportMessage({ type: "", text: "" })}
              className="shrink-0 text-xs font-bold uppercase tracking-wider underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* KPI Grid */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-6 mb-12">
          {[
            { label: "Total Docs", value: animTotal, color: "text-gold-500" },
            { label: "Digitized", value: animDigi, color: "text-emerald-400" },
            { label: "Pending", value: animPend, color: "text-red-400" },
            { label: "Avg Confidence", value: animConf + "%", color: "text-blue-400" },
            { label: "Audit Logs", value: animCorrections, color: "text-purple-400" }
          ].map((stat, i) => (
            <div key={i} className={`rounded-xl p-6 text-center border shadow-inner transition-all duration-500 ${pulseTotal && i === 0 ? "ring-2 ring-gold-500/50 shadow-gold-500/20" : ""}`} style={{ backgroundColor: theme.surface, borderColor: theme.border }}>
              <div className={`text-4xl font-bold font-heading mb-2 ${stat.color}`}>
                {stat.value}
              </div>
              <div className="text-xs uppercase tracking-widest font-semibold" style={{ color: theme.subtext }}>{stat.label}</div>
            </div>
          ))}
        </div>

        {/* Recent Docs Table */}
        <div className="mt-8">
          <strong className="text-sm tracking-widest uppercase font-semibold block mb-6" style={{ color: theme.text }}>Recent Documents (Live Feed)</strong>
          <div className="overflow-x-auto border rounded-lg" style={{ borderColor: theme.border }}>
            <table className="min-w-full text-left" style={{ backgroundColor: theme.surface }}>
              <caption className="visually-hidden">Recent manuscripts in the collection</caption>
              <thead className="border-b" style={{ backgroundColor: theme.headerBg, borderColor: theme.border }}>
                <tr>
                  {["Document ID", "Script", "Status", "Timestamp"].map((h) => (
                    <th key={h} scope="col" className="px-6 py-4 text-xs tracking-widest uppercase font-semibold" style={{ color: theme.subtext }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y text-sm" style={{ borderColor: theme.border }}>
                {recentFive.length === 0 && (
                  <tr><td colSpan={4} className="px-6 py-8 text-center opacity-50" style={{ color: theme.subtext }}>No documents in collection yet.</td></tr>
                )}
                {recentFive.map((d) => (
                  <tr key={d.id} className="transition-colors" style={{ backgroundColor: theme.surface }}>
                    <td className="px-6 py-4 font-mono text-xs" style={{ color: theme.text }}>{d.id.slice(0, 20) + "..."}</td>
                    <td className="px-6 py-4" style={{ color: theme.subtext }}>{d.script || "—"}</td>
                    <td className="px-6 py-4">
                      <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${d.isVerified ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" :
                        "bg-amber-500/10 text-amber-400 border-amber-500/20"
                      }`}>
                        {d.isVerified ? "✅ Verified" : "⏳ Pending"}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-xs" style={{ color: theme.subtext }}>{d.timestamp?.toDate?.() ? d.timestamp.toDate().toLocaleString() : "In-flight..."}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
