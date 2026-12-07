import { initializeApp } from "firebase/app";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "firebase/auth";
import {
  doc,
  getDoc,
  getFirestore,
  increment,
  runTransaction,
  serverTimestamp,
  updateDoc
} from "firebase/firestore";
import { ANALYSIS_VERSION } from "./gemini";
import { toResult } from "../utils/documents";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

const VALID_ROLES = new Set(["historian", "museum", "admin"]);

function normalizeRole(claims, userDocData) {
  if (claims?.role === "admin" || claims?.admin === true) return "admin";
  if (claims?.role === "museum" || claims?.museum === true) return "museum";
  if (claims?.role === "historian" || claims?.historian === true) return "historian";
  const docRole = userDocData?.role;
  return VALID_ROLES.has(docRole) ? docRole : null;
}

export async function resolveUserRole(user) {
  if (!user) return null;
  const tokenResult = await user.getIdTokenResult();
  const claimRole = normalizeRole(tokenResult?.claims, null);
  if (claimRole) return claimRole;

  try {
    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (userSnap.exists()) {
      return normalizeRole(null, userSnap.data());
    }
  } catch (err) {
    console.warn("Could not read user role document:", err.message);
  }
  return null;
}

export function hasViewAccess(role, targetView) {
  if (targetView === "public" || targetView === "archives") return true;
  if (targetView === "historian") return role === "historian" || role === "admin";
  if (targetView === "museum") return role === "museum" || role === "admin";
  return false;
}

export async function signInWithEmail(email, password) {
  const credential = await signInWithEmailAndPassword(auth, email, password);
  const role = await resolveUserRole(credential.user);
  return { user: credential.user, role };
}

export async function signOutUser() {
  await signOut(auth);
}

export function subscribeToAuthState(callback) {
  let seq = 0;
  return onAuthStateChanged(auth, async (user) => {
    const currentSeq = ++seq;
    if (!user) {
      callback({ user: null, role: null, loading: false });
      return;
    }

    let role = null;
    try {
      role = await resolveUserRole(user);
    } catch (err) {
      console.error("Failed to resolve user role:", err);
    }

    if (currentSeq === seq) {
      callback({ user, role, loading: false });
    }
  });
}

// Returns a stored result for this image, or null when it must be (re-)analysed.
// Historian-verified records always win; unverified AI results are reused only
// if they were produced by the current prompts.
export async function checkExistingHash(hash) {
  try {
    const docSnap = await getDoc(doc(db, "documents", hash));
    if (!docSnap.exists()) return null;

    const data = docSnap.data();
    const isVerified = data.status === "verified" || data.editedOnce === true;
    if (isVerified || data.analysis_version === ANALYSIS_VERSION) {
      updateDoc(docSnap.ref, { searchCount: increment(1) })
        .catch((e) => console.warn("searchCount increment failed:", e.message));
      return toResult(data);
    }
    return null;
  } catch (err) {
    console.error("Firestore cache check failed:", err);
    return null;
  }
}

export async function saveDocument(geminiResult, role, hash, imageThumb, imageUrl = null) {
  const docRef = doc(db, "documents", hash);
  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(docRef);
    if (existing.exists()) {
      const data = existing.data();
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
        timestamp: serverTimestamp()
      });
      return;
    }

    transaction.set(docRef, {
      searchCount: 1,
      status: "pending",
      priority_score: 80,
      analysis_version: ANALYSIS_VERSION,
      uploaded_by_role: role,
      ai_output: geminiResult,
      historian_output: null,
      image_thumb: imageThumb || null,
      imageUrl: imageUrl || null,
      timestamp: serverTimestamp()
    });
  });
}
