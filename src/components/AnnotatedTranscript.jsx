const DEFAULT_PREDICTION_CONFIDENCE = 0.5;
const ANNOTATION_SPLIT = /(<predict[^>]*>[\s\S]*?<\/predict>|<reconstruct[^>]*>[\s\S]*?<\/reconstruct>|<verified[^>]*>[\s\S]*?<\/verified>)/g;

export default function AnnotatedTranscript({ transcript, theme }) {
  if (!transcript) {
    return <span className="opacity-50">No transcript extracted.</span>;
  }

  const parts = transcript.split(ANNOTATION_SPLIT);
  const isLight = theme.name === "LIGHT";

  return parts.map((part, i) => {
    if (!part) return null;

    const predictMatch = part.match(/^<predict([^>]*)>([\s\S]*)<\/predict>$/);
    if (predictMatch) {
      const confidenceMatch = predictMatch[1].match(/confidence\s*=\s*["']?([\d.]+)/);
      const parsedConfidence = confidenceMatch ? parseFloat(confidenceMatch[1]) : NaN;
      const confidence = isNaN(parsedConfidence)
        ? DEFAULT_PREDICTION_CONFIDENCE
        : Math.min(parsedConfidence > 1 ? parsedConfidence / 100 : parsedConfidence, 1);
      const word = predictMatch[2];
      const opacity = Math.min(Math.max(confidence, 0.2), 0.9);

      return (
        <span
          key={i}
          className="relative group cursor-help transition-all"
          style={{
            display: "inline",
            padding: "1px 4px",
            borderRadius: "3px",
            fontSize: "inherit",
            color: theme.accent,
            backgroundColor: `rgba(212, 175, 55, ${opacity * 0.3})`,
            boxShadow: `0 0 ${opacity * 15}px rgba(212,175,55, ${opacity * 0.5})`
          }}
        >
          {word}
          <span className="absolute -top-10 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity bg-amber-900 border border-gold-500 text-gold-500 text-[10px] font-black uppercase tracking-[0.2em] px-3 py-1.5 rounded shadow-xl whitespace-nowrap z-50 pointer-events-none">
            AI Prediction ({Math.round(confidence * 100)}%)
          </span>
        </span>
      );
    }

    const reconstructMatch = part.match(/^<reconstruct[^>]*>([\s\S]*)<\/reconstruct>$/);
    if (reconstructMatch) {
      return (
        <span
          key={i}
          className="relative group cursor-help transition-all"
          style={{
            background: "rgba(220,38,38,0.15)",
            color: isLight ? "#991b1b" : "#FCA5A5",
            padding: "2px 5px",
            borderRadius: "4px",
            margin: "0 2px"
          }}
        >
          {reconstructMatch[1]}
          <span className="absolute -top-10 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity bg-red-900 border border-red-500 text-white text-[10px] font-black uppercase tracking-[0.2em] px-3 py-1.5 rounded shadow-xl whitespace-nowrap z-50 pointer-events-none">
            Reconstruction
          </span>
        </span>
      );
    }

    const verifiedMatch = part.match(/^<verified[^>]*>([\s\S]*)<\/verified>$/);
    if (verifiedMatch) {
      return (
        <span
          key={i}
          className="inline-block bg-purple-500/20 border border-purple-500 px-2 py-0.5 rounded-md mx-0.5 text-sm"
          style={{ color: isLight ? "#6d28d9" : "#d8b4fe" }}
        >
          {verifiedMatch[1]}
        </span>
      );
    }

    return <span key={i} style={{ whiteSpace: "pre-wrap" }}>{part}</span>;
  });
}
