import { postApi } from "./geminiClient";

// Bump whenever the server prompts change so cached AI results from older prompts are re-analysed
export const ANALYSIS_VERSION = 2;

export async function analyzeDocument(
  base64Image,
  mimeType = "image/jpeg",
  imageThumb = null,
  imageUrl = null
) {
  return postApi("/api/analyze", { base64Image, mimeType, imageThumb, imageUrl });
}
