// Serves a folder like GitHub Pages does, with index.html swapped for the test copy.
// coverage("hangs" | "breaks" | "error") makes it answer like a weak connection: never, half a page, or HTTP 503.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };

export async function serve(dir, page) {
  let trouble = null;
  const server = createServer(async (req, res) => {
    if (trouble === "hangs") return;
    if (trouble === "error") return res.writeHead(503).end();
    if (trouble === "breaks") {
      res.writeHead(200, { "content-type": TYPES[".html"], "content-length": Buffer.byteLength(page) });
      res.write(page.slice(0, 60_000));
      return setTimeout(() => res.destroy(), 200);
    }
    const path = normalize(decodeURIComponent(new URL(req.url, "http://localhost").pathname));
    try {
      const body = path === "/" || path === "/index.html" ? page : await readFile(join(dir, path));
      res.writeHead(200, { "content-type": TYPES[extname(path)] || TYPES[".html"] }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(ok => server.listen(0, "localhost", ok));
  return { url: `http://localhost:${server.address().port}/`,
           coverage: kind => { trouble = kind; },
           stop: () => new Promise(ok => { server.close(ok); server.closeAllConnections(); }) };
}
