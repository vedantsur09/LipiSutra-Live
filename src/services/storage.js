import { getDownloadURL, getStorage, ref, uploadBytes } from "firebase/storage";
import { app } from "./firebase";

const MAX_STORAGE_BYTES = 5 * 1024 * 1024;
const STORAGE_UPLOAD_TIMEOUT_MS = 6000;

function base64ToBlob(base64, mimeType) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function dataUrlToBlob(dataUrl) {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  return base64ToBlob(base64, mimeMatch?.[1] || "image/jpeg");
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error("Firebase Storage upload timed out")), ms);
    })
  ]);
}

// Uploads full scan and thumbnail to Firebase Storage keyed by SHA-256 hash; returns null if unavailable.
export async function uploadManuscriptAssets(hash, base64Image, mimeType, thumbnailDataUrl) {
  if (!hash || !base64Image || !import.meta.env.VITE_FIREBASE_STORAGE_BUCKET) {
    return null;
  }

  try {
    const storage = getStorage(app);
    const scanBlob = base64ToBlob(base64Image, mimeType || "image/jpeg");
    if (scanBlob.size === 0 || scanBlob.size > MAX_STORAGE_BYTES) {
      return null;
    }

    const scanRef = ref(storage, `manuscripts/${hash}/scan.jpg`);
    const tasks = [
      uploadBytes(scanRef, scanBlob, { contentType: mimeType || "image/jpeg" })
        .then((snap) => getDownloadURL(snap.ref))
    ];

    let hasThumb = false;
    if (typeof thumbnailDataUrl === "string" && thumbnailDataUrl.startsWith("data:image/")) {
      const thumbBlob = dataUrlToBlob(thumbnailDataUrl);
      if (thumbBlob && thumbBlob.size > 0 && thumbBlob.size <= MAX_STORAGE_BYTES) {
        hasThumb = true;
        const thumbRef = ref(storage, `manuscripts/${hash}/thumb.jpg`);
        tasks.push(
          uploadBytes(thumbRef, thumbBlob, { contentType: thumbBlob.type || "image/jpeg" })
            .then((snap) => getDownloadURL(snap.ref))
        );
      }
    }

    const [imageUrl, thumbUrl = null] = await withTimeout(Promise.all(tasks), STORAGE_UPLOAD_TIMEOUT_MS);
    return { imageUrl, thumbUrl: hasThumb ? thumbUrl : null };
  } catch (err) {
    console.warn("Firebase Storage upload unavailable, falling back to inline thumbnail:", err.message);
    return null;
  }
}
