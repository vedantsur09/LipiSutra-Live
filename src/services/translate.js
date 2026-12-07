import { postApi } from "./geminiClient";

const TRANSLATE_TIMEOUT_MS = 60000;

export async function translateText(text, targetLang) {
  const data = await postApi("/api/translate", { text, targetLang }, TRANSLATE_TIMEOUT_MS);
  if (!data.translation) {
    throw new Error("Gemini returned an empty translation.");
  }
  return data.translation;
}
