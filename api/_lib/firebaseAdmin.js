import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

// Keep in sync with src/services/gemini.js ANALYSIS_VERSION
export const ANALYSIS_VERSION = 2;

const RESULT_FIELDS = [
  "script", "era", "overallAccuracy", "transcript", "aiPredictions",
  "reconstructionNeeded", "modernMarathi", "summary", "locations"
];

let cachedDb = null;
let warnedMissingCredentials = false;
let testDbOverride;

export function _setAdminDbForTests(db) {
  testDbOverride = db;
}

function pickResultFields(source) {
  const picked = {};
  for (const field of RESULT_FIELDS) {
    if (source?.[field] !== undefined && source?.[field] !== null) {
      picked[field] = source[field];
    }
  }
  return picked;
}

export function toResult(data) {
  return {
    ...pickResultFields(data?.ai_output),
    ...pickResultFields(data),
    ...pickResultFields(data?.historian_output)
  };
}

function readServiceAccount() {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed.private_key === "string") {
        parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
      }
      return parsed;
    } catch (err) {
      console.warn("Invalid FIREBASE_SERVICE_ACCOUNT_JSON:", err.message);
      return null;
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();

  if (projectId && clientEmail && privateKey) {
    return {
      projectId,
      clientEmail,
      privateKey: privateKey.replace(/\\n/g, "\n")
    };
  }

  return null;
}

export function getAdminFirestore() {
  if (testDbOverride !== undefined) {
    return testDbOverride;
  }
  if (cachedDb) return cachedDb;

  if (getApps().length > 0) {
    cachedDb = getFirestore();
    return cachedDb;
  }

  const serviceAccount = readServiceAccount();
  if (!serviceAccount) {
    if (!warnedMissingCredentials) {
      warnedMissingCredentials = true;
      console.warn("Firebase Admin credentials are not configured; server-side Firestore persistence is disabled.");
    }
    return null;
  }

  const app = initializeApp({
    credential: cert(serviceAccount)
  });
  cachedDb = getFirestore(app);
  return cachedDb;
}

export async function getCachedDocument(hash) {
  const db = getAdminFirestore();
  if (!db) return null;

  try {
    const docRef = db.collection("documents").doc(hash);
    const snap = await docRef.get();
    if (!snap.exists) return null;

    const data = snap.data() || {};
    const isVerified = data.status === "verified" || data.editedOnce === true;
    const hasCurrentVersion = typeof data.analysis_version === "number" && data.analysis_version >= ANALYSIS_VERSION;
    if (!isVerified && !hasCurrentVersion) {
      return null;
    }

    await docRef.update({ searchCount: FieldValue.increment(1) }).catch((err) => {
      console.warn("Server searchCount increment failed:", err.message);
    });

    return {
      ...toResult(data),
      _cached: true,
      _persisted: true
    };
  } catch (err) {
    console.warn("Server Firestore cache check failed:", err.message);
    return null;
  }
}

export async function persistAnalyzedDocument({ hash, geminiResult, imageThumb, imageUrl = null }) {
  const db = getAdminFirestore();
  if (!db) return false;

  try {
    const docRef = db.collection("documents").doc(hash);
    await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(docRef);
      if (existing.exists) {
        const data = existing.data() || {};
        const isVerified = data.status === "verified" || data.editedOnce === true;
        const hasCurrentOrNewer = typeof data.analysis_version === "number" && data.analysis_version >= ANALYSIS_VERSION;
        if (isVerified || hasCurrentOrNewer) {
          return;
        }

        transaction.update(docRef, {
          analysis_version: ANALYSIS_VERSION,
          ai_output: geminiResult,
          image_thumb: imageThumb || data.image_thumb || null,
          imageUrl: imageUrl || data.imageUrl || null,
          timestamp: FieldValue.serverTimestamp()
        });
        return;
      }

      transaction.set(docRef, {
        searchCount: 1,
        status: "pending",
        priority_score: 80,
        analysis_version: ANALYSIS_VERSION,
        uploaded_by_role: "public",
        ai_output: geminiResult,
        historian_output: null,
        image_thumb: imageThumb || null,
        imageUrl: imageUrl || null,
        timestamp: FieldValue.serverTimestamp()
      });
    });
    return true;
  } catch (err) {
    console.warn("Server Firestore persistence failed:", err.message);
    return false;
  }
}
