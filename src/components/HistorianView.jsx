import { useEffect, useId, useRef, useState } from "react";
import { auth, db } from "../services/firebase";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where
} from "firebase/firestore";
import { normalizeDocument, parseAccuracy, stripAnnotationTags } from "../utils/documents";
import { buildDiffTranscript } from "../utils/diff";

const EDITABLE_FIELDS = ["script", "era", "summary", "transcript", "modernMarathi"];
const ANNOTATION_SPLIT = /(<predict[^>]*>[\s\S]*?<\/predict>|<reconstruct[^>]*>[\s\S]*?<\/reconstruct>|<verified[^>]*>[\s\S]*?<\/verified>)/g;
const TOAST_DURATION_MS = 3000;
const PAGE_SIZE = 50;

function getEditableValues(docItem) {
  return {
    script: docItem.script || "",
    era: docItem.era || "",
    summary: docItem.summary || "",
    // Strip XML tags from transcript for clean editing
    transcript: stripAnnotationTags(docItem.transcript),
    modernMarathi: docItem.modernMarathi || ""
  };
}

// Older records point at Firebase Storage, which can fail (e.g. on the free plan)
function DocumentImage({ src, className, theme }) {
  const [failedSrc, setFailedSrc] = useState(null);
  if (!src || failedSrc === src) {
    return (
      <div
        className={`${className} flex items-center justify-center text-xs tracking-widest uppercase`}
        style={{ color: theme.subtext, backgroundColor: theme.surface }}
      >
        {src ? "Image unavailable" : "No image stored"}
      </div>
    );
  }
  return <img src={src} alt="Artifact" className={className} onError={() => setFailedSrc(src)} />;
}

function ScanLightbox({ open, src, title, theme, onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      setZoomed(false);
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleClose);

    let cleanupFallback = null;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (event) => {
        const rect = dialog.getBoundingClientRect();
        return (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        );
      };
      const onPointerDown = (event) => {
        pressedOutside = isOutside(event);
      };
      const onPointerUp = (event) => {
        if (pressedOutside && isOutside(event)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      cleanupFallback?.();
    };
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={titleId}
      className="m-auto w-[min(95vw,1100px)] max-h-[92vh] rounded-2xl border p-0 shadow-2xl overflow-hidden"
      style={{ backgroundColor: theme.surface, borderColor: theme.border, color: theme.text }}
    >
      <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b" style={{ borderColor: theme.border, backgroundColor: theme.headerBg }}>
        <h1 id={titleId} className="text-base font-heading font-bold truncate" style={{ color: theme.accent }}>
          {title || "Manuscript Specimen Inspection"}
        </h1>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setZoomed((prev) => !prev)}
            aria-pressed={zoomed}
            className="min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-bold uppercase tracking-wider hover:opacity-80"
            style={{ borderColor: theme.border, color: theme.accent, backgroundColor: theme.surface }}
          >
            {zoomed ? "Fit to Screen" : "Zoom 2x"}
          </button>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close specimen inspection"
            autoFocus
            className="min-h-[36px] min-w-[36px] px-3 py-1.5 rounded-lg border text-xs font-bold uppercase tracking-wider hover:opacity-80"
            style={{ borderColor: theme.border, color: theme.subtext }}
          >
            Close
          </button>
        </div>
      </div>

      <div className="overflow-auto max-h-[82vh] p-4 flex items-center justify-center" style={{ backgroundColor: theme.bg }}>
        {src && (
          <img
            src={src}
            alt="Full-resolution manuscript specimen"
            className={zoomed ? "max-w-none w-[180%] h-auto rounded-lg" : "max-w-full max-h-[76vh] w-auto h-auto object-contain rounded-lg"}
          />
        )}
      </div>
    </dialog>
  );
}

function renderAnnotatedTranscript(rawTranscript, theme) {
  const isLight = theme.name === "LIGHT";
  return (rawTranscript || "").split(ANNOTATION_SPLIT).map((part, idx) => {
    if (!part) return null;
    const predictMatch = part.match(/^<predict[^>]*>([\s\S]*)<\/predict>$/);
    if (predictMatch) {
      return (
        <span
          key={idx}
          className="inline-block bg-gold-500/20 border border-gold-500 px-2 py-0.5 rounded-md mx-0.5 text-sm"
          style={{ color: theme.accent }}
        >
          {predictMatch[1]}
        </span>
      );
    }
    const reconstructMatch = part.match(/^<reconstruct[^>]*>([\s\S]*)<\/reconstruct>$/);
    if (reconstructMatch) {
      return (
        <span
          key={idx}
          className="inline-block bg-red-500/20 border border-red-500 px-2 py-0.5 rounded-md mx-0.5 text-sm"
          style={{ color: isLight ? "#991b1b" : "#fca5a5" }}
        >
          {reconstructMatch[1]}
        </span>
      );
    }
    const verifiedMatch = part.match(/^<verified[^>]*>([\s\S]*)<\/verified>$/);
    if (verifiedMatch) {
      return (
        <span
          key={idx}
          className="inline-block bg-purple-500/20 border border-purple-500 px-2 py-0.5 rounded-md mx-0.5 text-sm"
          style={{ color: isLight ? "#6d28d9" : "#d8b4fe" }}
        >
          {verifiedMatch[1]}
        </span>
      );
    }
    return <span key={idx} style={{ color: theme.text, whiteSpace: "pre-wrap" }}>{part}</span>;
  });
}

export default function HistorianView({ theme }) {
  const [documents, setDocuments] = useState([]);
  const [limitCount, setLimitCount] = useState(PAGE_SIZE);
  const [hasMore, setHasMore] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState(null);

  const [originalValues, setOriginalValues] = useState({});
  const [editValues, setEditValues] = useState({});
  const [changedFields, setChangedFields] = useState({});
  const [activeTab, setActiveTab] = useState("Summary");
  const [toastMsg, setToastMsg] = useState(null);
  const [submitError, setSubmitError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const toastTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const q = query(
      collection(db, "documents"),
      where("status", "==", "pending"),
      orderBy("timestamp", "desc"),
      limit(limitCount)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setHasMore(snapshot.docs.length >= limitCount);
      const pending = snapshot.docs
        .map((docSnap) => normalizeDocument(docSnap.id, docSnap.data()))
        .filter((docItem) => !docItem.isVerified);
      // Sort by accuracy ascending (lowest first) for review priority
      pending.sort((a, b) => parseAccuracy(a.overallAccuracy) - parseAccuracy(b.overallAccuracy));
      setDocuments(pending);
    }, (error) => console.error("Historian queue failed to load:", error));
    return () => unsubscribe();
  }, [limitCount]);

  // Lock the open document if another historian verifies it meanwhile
  const selectedId = selectedDoc?.id;
  useEffect(() => {
    if (!selectedId) return;
    const unsub = onSnapshot(doc(db, "documents", selectedId), (docSnap) => {
      const data = docSnap.data();
      if (docSnap.exists() && (data.editedOnce === true || data.status === "verified")) {
        setSelectedDoc((prev) => (prev ? { ...prev, isLocked: true } : null));
      }
    });
    return () => unsub();
  }, [selectedId]);

  const closeDocument = () => {
    setSelectedDoc(null);
    setOriginalValues({});
    setEditValues({});
    setChangedFields({});
    setSubmitError("");
    setLightboxOpen(false);
  };

  const handleOpenDoc = (docItem) => {
    if (docItem.isVerified) return;
    const initialValues = getEditableValues(docItem);
    setSelectedDoc(docItem);
    setOriginalValues(initialValues);
    setEditValues(initialValues);
    setChangedFields({});
    setSubmitError("");
    setActiveTab("Summary");
  };

  const handleFieldChange = (field, value) => {
    if (selectedDoc?.isLocked) return;
    setEditValues((prev) => ({ ...prev, [field]: value }));
    setChangedFields((prev) => {
      const next = { ...prev };
      if (value !== originalValues[field]) {
        next[field] = value;
      } else {
        delete next[field];
      }
      return next;
    });
  };

  const handleSubmit = async () => {
    if (!selectedDoc || selectedDoc.isLocked || isSubmitting) return;
    const changedKeys = Object.keys(changedFields);

    setSubmitError("");
    setIsSubmitting(true);
    try {
      // Unedited transcripts keep their AI annotations; edited ones mark the changes in purple
      const transcript = changedKeys.includes("transcript")
        ? buildDiffTranscript(originalValues.transcript, editValues.transcript)
        : selectedDoc.transcript || "";

      const historianOutput = {
        ...Object.fromEntries(EDITABLE_FIELDS.map((field) => [field, editValues[field] ?? ""])),
        transcript,
        overallAccuracy: selectedDoc.overallAccuracy ?? null,
        locations: selectedDoc.locations || [],
        aiPredictions: selectedDoc.aiPredictions || [],
        reconstructionNeeded: selectedDoc.reconstructionNeeded || []
      };

      const reviewerUid = auth.currentUser?.uid;
      if (!reviewerUid) {
        throw new Error("You must be signed in as a historian to submit a verification.");
      }

      const docRef = doc(db, "documents", selectedDoc.id);
      const correctionRef = doc(db, "corrections", selectedDoc.id);
      const reviewedAt = serverTimestamp();

      await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(docRef);
        if (!snap.exists()) {
          throw new Error("This document no longer exists.");
        }
        const current = snap.data();
        if (current.editedOnce === true || current.status === "verified") {
          throw new Error("This document has already been verified by another historian.");
        }
        transaction.update(docRef, {
          historian_output: historianOutput,
          historianEdits: changedFields,
          highlightedFields: changedKeys,
          editedOnce: true,
          status: "verified",
          reviewedAt
        });
        transaction.set(correctionRef, {
          docId: selectedDoc.id,
          reviewerUid,
          reviewerEmail: auth.currentUser?.email || "",
          originalAiOutput: originalValues,
          historianEdits: changedFields,
          highlightedFields: changedKeys,
          diffTranscript: transcript,
          editedFieldCount: changedKeys.length,
          reviewedAt
        });
      });

      clearTimeout(toastTimerRef.current);
      setToastMsg("Document Verified Successfully");
      toastTimerRef.current = setTimeout(() => setToastMsg(null), TOAST_DURATION_MS);
      closeDocument();
    } catch (error) {
      console.error("Submission failed:", error);
      const message = error?.message || "Failed to submit review.";
      if (message.includes("already been verified")) {
        setSelectedDoc((prev) => (prev ? { ...prev, isLocked: true } : null));
      }
      setSubmitError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderInput = (key, label, type = "text", rows) => {
    const isChanged = key in changedFields;
    const colorStyle = isChanged ? { color: "#7C3AED" } : { color: theme.text };
    return (
      <div className="w-full">
        <label className="block text-[10px] font-black tracking-widest uppercase mb-2" style={{ color: theme.subtext }}>
          {label}
        </label>
        {type === "textarea" ? (
          <textarea
            value={editValues[key] ?? ""}
            onChange={(e) => handleFieldChange(key, e.target.value)}
            disabled={selectedDoc?.isLocked}
            rows={rows || 4}
            className="w-full rounded-xl px-4 py-3 focus:outline-none transition-colors resize-none mb-4 border"
            style={{ ...colorStyle, backgroundColor: theme.surface, borderColor: theme.border }}
          />
        ) : (
          <input
            type={type}
            value={editValues[key] ?? ""}
            onChange={(e) => handleFieldChange(key, e.target.value)}
            disabled={selectedDoc?.isLocked}
            className="w-full rounded-xl px-4 py-3 focus:outline-none transition-colors mb-4 border"
            style={{ ...colorStyle, backgroundColor: theme.surface, borderColor: theme.border }}
          />
        )}
      </div>
    );
  };

  const changeCount = Object.keys(changedFields).length;
  const isLight = theme.name === "LIGHT";

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 min-h-screen">
      {!selectedDoc && (
        <div className="mb-10 animate-[fadeIn_0.5s_ease-out] flex justify-between items-end">
          <div>
            <h1 className="text-4xl md:text-5xl font-heading font-black mb-2" style={{ color: theme.accent }}>Historian Review Queue</h1>
            <p className="tracking-[0.2em] uppercase text-xs" style={{ color: theme.subtext }}>Documents pending scholarly verification</p>
          </div>
        </div>
      )}

      {!selectedDoc && documents.length === 0 ? (
        <div className="flex flex-col items-center justify-center min-h-[50vh] text-center animate-[fadeIn_0.5s_ease-out]">
          <div className="text-lg font-light tracking-wide" style={{ color: theme.subtext }}>
            All documents have been reviewed.
          </div>
        </div>
      ) : !selectedDoc ? (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 animate-[fadeIn_0.5s_ease-out]">
            {documents.map((docItem) => (
              <div
                key={docItem.id}
                role="button"
                tabIndex={0}
                className="p-5 rounded-3xl border transition-all cursor-pointer backdrop-blur-xl"
                style={{
                  backgroundColor: theme.headerBg,
                  borderColor: theme.border,
                  boxShadow: theme.cardShadow
                }}
                onClick={() => handleOpenDoc(docItem)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleOpenDoc(docItem);
                  }
                }}
              >
                <DocumentImage src={docItem.thumbSrc || docItem.imageSrc} className="w-full h-48 object-cover rounded-2xl mb-4" theme={theme} />
                <div className="flex justify-between items-start mb-4">
                  <div className="bg-amber-500/10 border border-amber-500/30 text-[10px] font-black tracking-widest uppercase px-3 py-1 rounded-full" style={{ color: isLight ? "#92400e" : "#fbbf24" }}>
                    Pending Review
                  </div>
                  <div className="font-heading text-lg font-bold" style={{ color: theme.accent }}>{parseAccuracy(docItem.overallAccuracy)}%</div>
                </div>
                <div className="font-black tracking-widest uppercase text-sm mb-1" style={{ color: theme.text }}>{docItem.script || "Unknown Script"}</div>
                <div className="text-xs tracking-[0.2em] uppercase mb-1" style={{ color: theme.subtext }}>{docItem.era || "Unknown Era"}</div>
                <div className="text-[10px] tracking-widest uppercase opacity-80" style={{ color: theme.subtext }}>Searched: {docItem.searchCount} times</div>
              </div>
            ))}
          </div>

          {hasMore && (
            <div className="mt-10 flex justify-center">
              <button
                type="button"
                onClick={() => setLimitCount((prev) => prev + PAGE_SIZE)}
                className="px-8 py-3 rounded-xl border text-xs font-black uppercase tracking-widest transition-all hover:opacity-80"
                style={{ backgroundColor: theme.surface, borderColor: theme.border, color: theme.accent }}
              >
                Load More Documents
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 mt-2 animate-[fadeIn_0.5s_ease-out]">
          {/* Left Column */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <button
              type="button"
              onClick={closeDocument}
              className="self-start transition-colors text-sm font-black tracking-widest uppercase mb-2 hover:opacity-80"
              style={{ color: theme.subtext }}
            >
              &larr; Back to Queue
            </button>
            <div
              className="p-5 rounded-2xl border backdrop-blur-xl"
              style={{ backgroundColor: theme.headerBg, borderColor: theme.border, boxShadow: theme.cardShadow }}
            >
              <div className="flex items-center justify-between mb-4 px-1">
                <div className="text-[10px] font-black tracking-[0.3em] uppercase" style={{ color: theme.subtext }}>Document Specimen</div>
                {selectedDoc.imageSrc && (
                  <button
                    type="button"
                    onClick={() => setLightboxOpen(true)}
                    className="text-[10px] font-bold uppercase tracking-widest underline hover:opacity-80"
                    style={{ color: theme.accent }}
                  >
                    Inspect Full Scan
                  </button>
                )}
              </div>
              {selectedDoc.imageSrc ? (
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  aria-label="Open full-resolution manuscript specimen lightbox"
                  className="block w-full bg-transparent border-0 p-0 cursor-zoom-in group"
                >
                  <DocumentImage src={selectedDoc.imageSrc} className="w-full h-auto min-h-48 rounded-xl object-contain max-h-[600px] shadow-inner transition-transform group-hover:scale-[1.01]" theme={theme} />
                </button>
              ) : (
                <DocumentImage src={null} className="w-full h-auto min-h-48 rounded-xl object-contain max-h-[600px] shadow-inner" theme={theme} />
              )}
              {selectedDoc.isLocked && (
                <div className="mt-6 bg-purple-500/10 border border-purple-500/30 p-4 rounded-2xl text-center font-black tracking-widest text-sm" style={{ color: isLight ? "#6d28d9" : "#c084fc" }}>
                  This document has already been reviewed.
                </div>
              )}
            </div>
          </div>

          {/* Right Column */}
          <div className="lg:col-span-7 flex flex-col h-full">
            {/* Tabs */}
            <div className="flex border-b mb-6 gap-8 pb-1 overflow-x-auto no-scrollbar" style={{ borderColor: theme.border }}>
              {["Summary", "Linguistic Analysis"].map((tab) => (
                <button
                  type="button"
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className="pb-3 text-[10px] font-black tracking-[0.2em] uppercase transition-all whitespace-nowrap"
                  style={{
                    color: activeTab === tab ? theme.accent : theme.subtext,
                    borderBottom: activeTab === tab ? `2px solid ${theme.accent}` : "2px solid transparent"
                  }}
                >
                  {tab}
                  {tab === "Linguistic Analysis" && (
                    <span className="text-xs font-black ml-2" style={{ color: theme.accent }}>{parseAccuracy(selectedDoc.overallAccuracy)}%</span>
                  )}
                </button>
              ))}
            </div>

            {/* Tab Content */}
            <div
              className="backdrop-blur-xl p-8 md:p-12 rounded-[2.5rem] border flex-1 flex flex-col min-h-[500px] mb-8"
              style={{ backgroundColor: theme.headerBg, borderColor: theme.border, boxShadow: theme.cardShadow }}
            >
              {activeTab === "Summary" && (
                <div className="animate-[fadeIn_0.3s]">
                  <div className="flex flex-col md:flex-row gap-6 mb-8 pb-8 border-b" style={{ borderColor: theme.border }}>
                    <div className="flex-1 space-y-2">
                      {renderInput("script", "Script Type")}
                    </div>
                    <div className="flex-1 space-y-2">
                      {renderInput("era", "Chronological Era")}
                    </div>
                  </div>
                  <div>
                    {renderInput("summary", "Abstract / Summary", "textarea", 3)}
                  </div>
                </div>
              )}
              {activeTab === "Linguistic Analysis" && (
                <div className="animate-[fadeIn_0.3s]">
                  <div className="mb-8">
                    {renderInput("transcript", "Edit Transcript — changes turn purple", "textarea", 8)}
                  </div>

                  <div className="mb-8">
                    <div className="text-xs font-bold tracking-[0.3em] uppercase mb-6" style={{ color: theme.subtext }}>Original Paleographic Transcript</div>
                    <div
                      className="backdrop-blur-2xl p-10 md:p-16 rounded-3xl border leading-[2.5] text-xl font-heading mb-6"
                      style={{ backgroundColor: theme.surface, borderColor: theme.border, boxShadow: theme.cardShadow }}
                    >
                      {renderAnnotatedTranscript(selectedDoc.transcript, theme)}
                    </div>
                    <div className="flex flex-row gap-6 text-[10px] uppercase tracking-widest" style={{ color: theme.subtext }}>
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full inline-block bg-[#7C3AED]"></span>
                        Historian Verified
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full inline-block bg-gold-500"></span>
                        AI Prediction
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full inline-block bg-red-500"></span>
                        Reconstruction Needed
                      </div>
                    </div>
                  </div>

                  {renderInput("modernMarathi", "Modern Translation", "textarea", 5)}
                </div>
              )}
            </div>

            {submitError && (
              <div
                role="alert"
                className="mb-4 flex items-center justify-between gap-4 rounded-xl border border-red-500/60 bg-red-900/25 px-5 py-4 text-sm"
                style={{ color: isLight ? "#7f1d1d" : "#fecaca" }}
              >
                <span>{submitError}</span>
                <button
                  type="button"
                  onClick={() => setSubmitError("")}
                  className="shrink-0 text-xs font-bold uppercase tracking-wider underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Submit Button */}
            <div className="mt-auto pt-4">
              <button
                type="button"
                onClick={handleSubmit}
                disabled={selectedDoc.isLocked || isSubmitting}
                className="w-full bg-[#7C3AED] text-white px-8 py-4 rounded-xl font-black tracking-widest uppercase hover:bg-purple-600 transition-all shadow-xl disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? "Submitting..." : changeCount > 0 ? `Verify & Submit (${changeCount} edited)` : "Verify as Correct"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ScanLightbox
        open={lightboxOpen && Boolean(selectedDoc?.imageSrc)}
        src={selectedDoc?.imageSrc}
        title={selectedDoc ? `${selectedDoc.script || "Manuscript"} — Full Specimen` : ""}
        theme={theme}
        onClose={() => setLightboxOpen(false)}
      />

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-8 left-1/2 transform -translate-x-1/2 z-50 border border-purple-500/40 px-6 py-4 rounded-2xl shadow-2xl animate-[fadeIn_0.3s_ease-out]"
          style={{ backgroundColor: theme.surface }}
        >
          <span className="text-sm font-black tracking-widest uppercase" style={{ color: "#7C3AED" }}>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
