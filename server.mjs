import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  aggregateFlows,
  getEtfFlow,
  getEtfSummaries,
  getEtfs,
  getSnapshotDates,
  getStockDetails,
  loadStore
} from "./src/flowEngine.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");
const port = Number(globalThis.FLOW_PORT || (typeof process !== "undefined" && process.env?.PORT) || 4173);

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

let store = await loadStore();

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function parseUrl(req) {
  return new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
}

async function handleApi(req, res, url) {
  if (url.pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      snapshotDates: getSnapshotDates(store),
      etfCount: getEtfs(store).length
    });
    return;
  }

  if (url.pathname === "/api/reload" && req.method === "POST") {
    store = await loadStore();
    sendJson(res, 200, { ok: true, snapshotDates: getSnapshotDates(store) });
    return;
  }

  if (url.pathname === "/api/etfs") {
    sendJson(res, 200, {
      etfs: getEtfSummaries(store, Object.fromEntries(url.searchParams)),
      snapshotDates: getSnapshotDates(store)
    });
    return;
  }

  const etfFlowMatch = url.pathname.match(/^\/api\/etfs\/([^/]+)\/flows$/);
  if (etfFlowMatch) {
    const filters = Object.fromEntries(url.searchParams);
    const flow = getEtfFlow(store, decodeURIComponent(etfFlowMatch[1]), filters);
    if (!flow) {
      sendJson(res, 404, { error: "etf_not_found" });
      return;
    }
    sendJson(res, 200, flow);
    return;
  }

  if (url.pathname === "/api/flows") {
    const filters = Object.fromEntries(url.searchParams);
    sendJson(res, 200, aggregateFlows(store, filters));
    return;
  }

  const detailMatch = url.pathname.match(/^\/api\/stocks\/([^/]+)$/);
  if (detailMatch) {
    const filters = Object.fromEntries(url.searchParams);
    const detail = getStockDetails(store, decodeURIComponent(detailMatch[1]), filters);
    if (!detail) {
      sendJson(res, 404, { error: "stock_not_found" });
      return;
    }
    sendJson(res, 200, detail);
    return;
  }

  sendJson(res, 404, { error: "not_found" });
}

async function serveStatic(res, url) {
  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const normalized = path.normalize(decodeURIComponent(requested)).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(publicDir, normalized);

  if (!filePath.startsWith(publicDir) || !existsSync(filePath)) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(filePath);
  const body = await readFile(filePath);
  res.writeHead(200, { "content-type": mimeTypes[ext] || "application/octet-stream" });
  res.end(body);
}

createServer(async (req, res) => {
  try {
    const url = parseUrl(req);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    await serveStatic(res, url);
  } catch (error) {
    sendJson(res, 500, { error: "server_error", message: error.message });
  }
}).listen(port, () => {
  console.log(`ETF flow service running at http://localhost:${port}`);
});
