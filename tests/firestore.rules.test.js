import { after, before, beforeEach, describe, it } from "node:test";
import { readFileSync } from "node:fs";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc
} from "firebase/firestore";

const VALID_HASH = "a".repeat(64);
const SECOND_HASH = "b".repeat(64);
const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;

function buildPendingDoc(overrides = {}) {
  return {
    searchCount: 1,
    status: "pending",
    priority_score: 80,
    analysis_version: 2,
    uploaded_by_role: "public",
    ai_output: {
      script: "Modi",
      era: "18th Century",
      overallAccuracy: "85%",
      transcript: "श्री गणेशाय नमः",
      aiPredictions: [],
      reconstructionNeeded: [],
      modernMarathi: "श्री गणेशाला नमन.",
      summary: "Opening invocation.",
      locations: []
    },
    historian_output: null,
    image_thumb: null,
    timestamp: new Date(),
    ...overrides
  };
}

function buildVerificationUpdate(overrides = {}) {
  return {
    historian_output: {
      script: "Modi",
      era: "18th Century",
      summary: "Verified opening invocation.",
      transcript: "श्री <verified>गणेशाय</verified> नमः",
      modernMarathi: "श्री गणेशाला नमन.",
      overallAccuracy: "85%",
      locations: [],
      aiPredictions: [],
      reconstructionNeeded: []
    },
    historianEdits: {
      summary: "Verified opening invocation."
    },
    highlightedFields: ["summary"],
    editedOnce: true,
    status: "verified",
    reviewedAt: serverTimestamp(),
    ...overrides
  };
}

function buildCorrectionDoc(reviewerUid, docId = VALID_HASH, overrides = {}) {
  return {
    docId,
    reviewerUid,
    reviewerEmail: `${reviewerUid}@example.org`,
    originalAiOutput: {
      script: "Modi",
      era: "18th Century",
      summary: "Opening invocation.",
      transcript: "श्री गणेशाय नमः",
      modernMarathi: "श्री गणेशाला नमन."
    },
    historianEdits: {
      summary: "Verified opening invocation."
    },
    highlightedFields: ["summary"],
    diffTranscript: "श्री <verified>गणेशाय</verified> नमः",
    editedFieldCount: 1,
    reviewedAt: serverTimestamp(),
    ...overrides
  };
}

describe("Firestore security rules", {
  skip: EMULATOR_HOST ? false : "FIRESTORE_EMULATOR_HOST is not set; skipping Firestore rules tests."
}, () => {
  let testEnv;

  before(async () => {
    const [host, rawPort] = EMULATOR_HOST.split(":");
    const port = Number(rawPort) || 8080;
    testEnv = await initializeTestEnvironment({
      projectId: "demo-lipisutra",
      firestore: {
        host,
        port,
        rules: readFileSync("firestore.rules", "utf8")
      }
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  after(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  it("allows public reads on documents, denies all client creates/deletes and unknown collections", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "documents", VALID_HASH), buildPendingDoc());
      await setDoc(doc(ctx.firestore(), "secrets", "config"), { secret: true });
    });

    const anonDb = testEnv.unauthenticatedContext().firestore();
    const adminDb = testEnv.authenticatedContext("admin-1", { role: "admin" }).firestore();

    await assertSucceeds(getDoc(doc(anonDb, "documents", VALID_HASH)));
    await assertSucceeds(getDocs(collection(anonDb, "documents")));

    await assertFails(setDoc(doc(anonDb, "documents", SECOND_HASH), buildPendingDoc()));
    await assertFails(setDoc(doc(adminDb, "documents", SECOND_HASH), buildPendingDoc()));
    await assertFails(deleteDoc(doc(anonDb, "documents", VALID_HASH)));
    await assertFails(deleteDoc(doc(adminDb, "documents", VALID_HASH)));

    await assertFails(getDoc(doc(anonDb, "secrets", "config")));
    await assertFails(setDoc(doc(adminDb, "secrets", "new"), { secret: true }));
  });

  it("restricts users/{uid} to owner get only and denies list and all writes", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users", "user-a"), { role: "historian" });
      await setDoc(doc(ctx.firestore(), "users", "user-b"), { role: "museum" });
    });

    const userADb = testEnv.authenticatedContext("user-a").firestore();
    const anonDb = testEnv.unauthenticatedContext().firestore();

    await assertSucceeds(getDoc(doc(userADb, "users", "user-a")));
    await assertFails(getDoc(doc(userADb, "users", "user-b")));
    await assertFails(getDoc(doc(anonDb, "users", "user-a")));
    await assertFails(getDocs(collection(userADb, "users")));
    await assertFails(setDoc(doc(userADb, "users", "user-a"), { role: "admin" }));
    await assertFails(updateDoc(doc(userADb, "users", "user-a"), { role: "admin" }));
    await assertFails(deleteDoc(doc(userADb, "users", "user-a")));
  });

  it("allows +1 searchCount increment on documents but denies +2 or extra field mutations", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "documents", VALID_HASH), buildPendingDoc());
    });

    const anonDb = testEnv.unauthenticatedContext().firestore();
    const docRef = doc(anonDb, "documents", VALID_HASH);

    await assertSucceeds(updateDoc(docRef, { searchCount: increment(1) }));
    await assertFails(updateDoc(docRef, { searchCount: increment(2) }));
    await assertFails(updateDoc(docRef, { searchCount: increment(1), status: "verified" }));
  });

  it("gates historian verification to historian/admin (claims and users/{uid} fallback) once only", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "documents", VALID_HASH), buildPendingDoc());
      await setDoc(doc(ctx.firestore(), "documents", SECOND_HASH), buildPendingDoc());
      await setDoc(doc(ctx.firestore(), "users", "fallback-hist"), { role: "historian" });
    });

    const anonDb = testEnv.unauthenticatedContext().firestore();
    const plainDb = testEnv.authenticatedContext("plain-user").firestore();
    const museumDb = testEnv.authenticatedContext("museum-1", { role: "museum" }).firestore();
    const historianDb = testEnv.authenticatedContext("hist-1", { role: "historian" }).firestore();
    const adminDb = testEnv.authenticatedContext("admin-1", { role: "admin" }).firestore();
    const fallbackDb = testEnv.authenticatedContext("fallback-hist").firestore();

    await assertFails(updateDoc(doc(anonDb, "documents", VALID_HASH), buildVerificationUpdate()));
    await assertFails(updateDoc(doc(plainDb, "documents", VALID_HASH), buildVerificationUpdate()));
    await assertFails(updateDoc(doc(museumDb, "documents", VALID_HASH), buildVerificationUpdate()));

    // Invalid schema is rejected even for historian
    await assertFails(updateDoc(
      doc(historianDb, "documents", VALID_HASH),
      buildVerificationUpdate({
        historian_output: { script: "x".repeat(201) }
      })
    ));

    // Custom claim historian succeeds once; second verification attempt fails even for admin
    await assertSucceeds(updateDoc(doc(historianDb, "documents", VALID_HASH), buildVerificationUpdate()));
    await assertFails(updateDoc(doc(adminDb, "documents", VALID_HASH), buildVerificationUpdate()));

    // Fallback users/{uid} historian succeeds on SECOND_HASH
    await assertSucceeds(updateDoc(doc(fallbackDb, "documents", SECOND_HASH), buildVerificationUpdate()));
  });

  it("enforces immutable staff-readable, historian-created corrections/{docId} logs", async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();
    const plainDb = testEnv.authenticatedContext("plain-user").firestore();
    const museumDb = testEnv.authenticatedContext("museum-1", { role: "museum" }).firestore();
    const historianDb = testEnv.authenticatedContext("hist-1", { role: "historian" }).firestore();
    const adminDb = testEnv.authenticatedContext("admin-1", { role: "admin" }).firestore();

    // Historian create rejected for invalid docId or mismatched reviewerUid
    await assertFails(setDoc(doc(historianDb, "corrections", "not-sha256"), buildCorrectionDoc("hist-1", "not-sha256")));
    await assertFails(setDoc(doc(historianDb, "corrections", VALID_HASH), buildCorrectionDoc("other-uid")));

    // Museum and plain user cannot create correction logs
    await assertFails(setDoc(doc(museumDb, "corrections", VALID_HASH), buildCorrectionDoc("museum-1")));
    await assertFails(setDoc(doc(plainDb, "corrections", VALID_HASH), buildCorrectionDoc("plain-user")));

    // Valid historian create succeeds
    await assertSucceeds(setDoc(doc(historianDb, "corrections", VALID_HASH), buildCorrectionDoc("hist-1")));

    // Read allowed for museum/historian/admin; denied for anon and plain user
    await assertSucceeds(getDoc(doc(museumDb, "corrections", VALID_HASH)));
    await assertSucceeds(getDoc(doc(historianDb, "corrections", VALID_HASH)));
    await assertFails(getDoc(doc(anonDb, "corrections", VALID_HASH)));
    await assertFails(getDoc(doc(plainDb, "corrections", VALID_HASH)));

    // Strictly immutable: updates and deletes denied even for admin
    await assertFails(updateDoc(doc(adminDb, "corrections", VALID_HASH), { editedFieldCount: 0 }));
    await assertFails(deleteDoc(doc(adminDb, "corrections", VALID_HASH)));
  });
});
