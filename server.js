import http from "node:http";
import { pathToFileURL } from "node:url";
import analyzeHandler from "./api/analyze.js";
import translateHandler from "./api/translate.js";
import { sendJson } from "./api/_lib/geminiProxy.js";

const DEFAULT_PORT = 3001;
const REQUEST_TIMEOUT_MS = 190000;
const HEADERS_TIMEOUT_MS = 60000;

export async function handleApiRequest(req, res) {
  const pathname = new URL(req.url || "/", "http://localhost").pathname;

  try {
    if (req.method === "GET" && pathname === "/healthz") {
      sendJson(res, 200, { status: "ok" });
      return;
    }

    if (pathname === "/api/analyze") {
      await analyzeHandler(req, res);
      return;
    }

    if (pathname === "/api/translate") {
      await translateHandler(req, res);
      return;
    }

    sendJson(res, 404, { error: "Not found." });
  } catch (err) {
    console.error("Unhandled API server error:", err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: "Internal server error." });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}

export function createApiServer() {
  const server = http.createServer(handleApiRequest);
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  return server;
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  const host = process.env.HOST || "0.0.0.0";
  const server = createApiServer();

  server.listen(port, host, () => {
    console.log(`LipiSutra API server listening on http://${host}:${port}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
