// Local development server. No dependencies.
//   node dev-server.mjs   ->  http://localhost:8787/?mode=demo
//
// It serves the static app and answers /api/rhythm with 401, exactly like a
// deployment whose live mode is off, so the consent screen can be reviewed
// without touching Hevy.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const ROOT = new URL("./public/", import.meta.url).pathname;
const PORT = Number(process.env.PORT || 8787);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (url.pathname === "/api/rhythm") {
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_connected" }));
    return;
  }
  if (url.pathname === "/api/disconnect") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (url.pathname === "/oauth/start") {
    res.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
    res.end("Live mode is not enabled on this deployment. Open /?mode=demo instead.");
    return;
  }

  const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\//, "");
  const file = join(ROOT, normalize(rel).replace(/^(\.\.[/\\])+/, ""));
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
});

server.listen(PORT, () => {
  console.log(`Session Rhythm on http://localhost:${PORT}/?mode=demo`);
});
