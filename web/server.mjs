/**
 * web/server.mjs — a tiny HTTP server for the visual demo.
 *
 * It does two jobs:
 *   1. Serves the map page (web/index.html).
 *   2. Proxies the free Open Notify API server-side, so the browser never hits
 *      a CORS wall and the page has a single, reliable origin to talk to.
 *
 * Run with:  npm run web   ->   open http://localhost:3000
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

const ASTROS_URL = "http://api.open-notify.org/astros.json";
const ISS_URL = "http://api.open-notify.org/iss-now.json";
// CelesTrak serves orbital elements (TLE) for any tracked object, no key.
const TLE_URL = (id) =>
  `https://celestrak.org/NORAD/elements/gp.php?CATNR=${id}&FORMAT=tle`;

// Same resilient fetch used by the MCP server: generous timeout + one retry.
async function getJson(url, attempts = 2) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

// TLEs change slowly, so cache each one in memory for an hour to be kind to
// CelesTrak and keep the page snappy.
const tleCache = new Map(); // id -> { text, at }
async function getTle(id) {
  const cached = tleCache.get(id);
  if (cached && Date.now() - cached.at < 3600_000) return cached.text;
  const res = await fetch(TLE_URL(id), { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching TLE for ${id}`);
  const text = await res.text();
  tleCache.set(id, { text, at: Date.now() });
  return text;
}

const server = createServer(async (req, res) => {
  try {
    if (req.url === "/api/astros") {
      return sendJson(res, 200, await getJson(ASTROS_URL));
    }
    if (req.url === "/api/iss") {
      return sendJson(res, 200, await getJson(ISS_URL));
    }
    if (req.url.startsWith("/api/tle")) {
      const id = new URL(req.url, "http://x").searchParams.get("id");
      if (!id) return sendJson(res, 400, { error: "missing ?id=" });
      const text = await getTle(id);
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end(text);
    }

    // Everything else serves the single-page app.
    const html = await readFile(join(__dirname, "index.html"), "utf8");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
  } catch (err) {
    sendJson(res, 502, { error: String(err?.message || err) });
  }
});

server.listen(PORT, () => {
  console.log(`\n🛰️  Space map running at  http://localhost:${PORT}\n`);
});
