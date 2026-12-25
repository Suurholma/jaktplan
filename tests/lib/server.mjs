// Serves a folder like GitHub Pages does, with index.html swapped for the test copy.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };

export async function serve(dir, page) {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://localhost").pathname));
    try {
      const body = path === "/" || path === "/index.html" ? page : await readFile(join(dir, path));
      res.writeHead(200, { "content-type": TYPES[extname(path)] || TYPES[".html"] }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(ok => server.listen(0, "localhost", ok));
  return { url: `http://localhost:${server.address().port}/`,
           stop: () => new Promise(ok => { server.close(ok); server.closeAllConnections(); }) };
}
