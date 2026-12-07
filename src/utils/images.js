export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const COMPRESSION_THRESHOLD_BYTES = 3 * 1024 * 1024;

const MAX_UPLOAD_SIDE = 2048;
const UPLOAD_JPEG_QUALITY = 0.85;
const FALLBACK_JPEG_QUALITY = 0.72;
// Keeps the JSON body safely under Vercel's 4.5 MB serverless request limit
const MAX_UPLOAD_BASE64_CHARS = 4000000;

const THUMB_MAX_SIDE = 800;
const THUMB_QUALITY = 0.7;
// Keeps the thumbnail well under Firestore's 1 MB document limit
const THUMB_MAX_CHARS = 300000;

export function isSupportedImage(file) {
  return Boolean(file && ALLOWED_IMAGE_TYPES.includes(file.type));
}

export function isWithinSizeLimit(file) {
  return Boolean(file && file.size > 0 && file.size <= MAX_IMAGE_BYTES);
}

// Reads a File into the base64 payload the analyze API expects
export function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error || new Error("Could not read the image file."));
    reader.readAsDataURL(file);
  });
}

function compressFileForUpload(file) {
  return new Promise((resolve, reject) => {
    const tempUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(tempUrl);
      const scale = Math.min(1, MAX_UPLOAD_SIDE / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Could not initialize image compression canvas."));
        return;
      }

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      let base64 = canvas.toDataURL("image/jpeg", UPLOAD_JPEG_QUALITY).split(",")[1];
      if (base64.length > MAX_UPLOAD_BASE64_CHARS) {
        base64 = canvas.toDataURL("image/jpeg", FALLBACK_JPEG_QUALITY).split(",")[1];
      }
      if (base64.length > MAX_UPLOAD_BASE64_CHARS) {
        reject(new Error("Compressed image is still too large to upload. Please crop or resize it."));
        return;
      }

      resolve({ base64, mimeType: "image/jpeg" });
    };

    img.onerror = () => {
      URL.revokeObjectURL(tempUrl);
      reject(new Error("Could not decode the image file."));
    };

    img.src = tempUrl;
  });
}

// Downscales large (> 3 MB) images deterministically so transmitted payloads stay under Vercel's 4.5 MB limit
export async function prepareImageForAnalysis(file) {
  if (file.size <= COMPRESSION_THRESHOLD_BYTES) {
    return {
      base64: await readFileAsBase64(file),
      mimeType: file.type
    };
  }
  return compressFileForUpload(file);
}

// Downscaled JPEG data URL for the historian queue; null if it cannot be made small enough
export function createThumbnail(imageSrc) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, THUMB_MAX_SIDE / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", THUMB_QUALITY);
      resolve(dataUrl.length <= THUMB_MAX_CHARS ? dataUrl : null);
    };
    img.onerror = () => resolve(null);
    img.src = imageSrc;
  });
}
