import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import analyzeHandler from "./api/analyze.js";
import translateHandler from "./api/translate.js";

function geminiDevProxyPlugin() {
  return {
    name: "gemini-dev-proxy",
    configureServer(server) {
      server.middlewares.use("/api/analyze", (req, res) => analyzeHandler(req, res));
      server.middlewares.use("/api/translate", (req, res) => translateHandler(req, res));
    }
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Expose server-only variables to Node middleware without leaking them via import.meta.env
  const env = loadEnv(mode, process.cwd(), "");
  if (env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY) {
    process.env.GEMINI_API_KEY = env.GEMINI_API_KEY;
  }
  if (env.GEMINI_MODEL && !process.env.GEMINI_MODEL) {
    process.env.GEMINI_MODEL = env.GEMINI_MODEL;
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      geminiDevProxyPlugin()
    ]
  };
});
