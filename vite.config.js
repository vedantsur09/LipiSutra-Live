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

const SERVER_ONLY_ENV_KEYS = [
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "FIREBASE_SERVICE_ACCOUNT_JSON",
  "FIREBASE_PROJECT_ID",
  "FIREBASE_CLIENT_EMAIL",
  "FIREBASE_PRIVATE_KEY"
];

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Expose server-only variables to Node middleware without leaking them via import.meta.env
  const env = loadEnv(mode, process.cwd(), "");
  for (const key of SERVER_ONLY_ENV_KEYS) {
    if (env[key] && !process.env[key]) {
      process.env[key] = env[key];
    }
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      geminiDevProxyPlugin()
    ]
  };
});
