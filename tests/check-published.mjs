// Checks that the files in the public repository hold no unencrypted model, map or hunting data, and that both encrypted
// blocks in index.html are well formed. GitHub Pages publishes every file on main, so every file is checked.
// Usage: node check-published.mjs [folder]   (the default is the repository this file is in)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deriveKey, readBlock, TEST_PASSWORD } from "./lib/test-copy.mjs";

const BLOCKS = {
  "d-enc": { fields: ["v", "salt", "iter", "iv", "aad", "ct"], aad: "jaktplan-v3" },
  "d-mapenc": { fields: ["v", "iv", "aad", "ct"], aad: "jaktplan-map-v1" },
};
const MIN_ITERATIONS = 600000, MIN_BYTES = 1000, MAX_PICTURE_BYTES = 100_000;

const DATA_FILES = new Set([".gpkg", ".geojson", ".gpx", ".kml", ".kmz", ".shp", ".shx", ".dbf", ".prj", ".qgs", ".qgz", ".tif", ".tiff", ".asc",
  ".las", ".laz", ".csv", ".tsv", ".xlsx", ".parquet", ".sqlite", ".db", ".npy", ".npz", ".pkl", ".zip", ".gz", ".7z"]);
const PICTURES = new Set([".png", ".jpg", ".jpeg", ".webp", ".ico"]);

const NOT_IN_NUMBER = String.raw`(?<![\w.+/=-])`, END = String.raw`(?![\w+/=])`;
const EARTH_RADIUS = String.raw`(?:637(?:8137)|635(?:6752\.314245179))(?![\d.])`;  // 2 constants in the map library, not places
const LEAKS = [
  ["a coordinate in SWEREF 99 TM", new RegExp(`${NOT_IN_NUMBER}(?!${EARTH_RADIUS})(6[1-9]|7[0-6])\\d{5}(\\.\\d+)?${END}`)],
  ["a coordinate in latitude or longitude", new RegExp(`${NOT_IN_NUMBER}(5[5-9]|6\\d|1\\d|2[0-4])\\.\\d{4,}\\D{1,12}?(5[5-9]|6\\d|1\\d|2[0-4])\\.\\d{4,}`)],
  ["a long list of numbers", /(-?\d+(\.\d+)?[\s\[\]]*,[\s\[\]]*){24}/],
  ["a field name from the decrypted data", /"(perm|scen|grounds|basemap|satar|vagar|vagnamn|punkter|samma|rel_ll|park_ll)"\s*:/],
  ["a picture inside the text", /data:image\/(?!svg)[^"']{2000}/],
  ["long base64 text outside the encrypted blocks", /[A-Za-z0-9+/]{1000}/],
];

/** Encrypted bytes are evenly spread; text, pictures and most zipped data are not. Chi-square over the 256 byte values. */
function looksRandom(bytes) {
  const count = new Array(256).fill(0), expected = bytes.length / 256;
  for (const b of bytes) count[b]++;
  return count.reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0) < 400;  // 255 +- 23 for random bytes
}

function decode(text) {  // null unless it is complete, standard base64
  if (typeof text !== "string") return null;
  const bytes = Buffer.from(text, "base64");
  return bytes.toString("base64") === text ? bytes : null;
}

function checkBlock(where, block, { fields, aad }) {
  if (block === null || typeof block !== "object" || Object.keys(block).sort().join() !== [...fields].sort().join())
    return [`${where}: the fields must be exactly ${fields.join(", ")}`];
  const out = [], ct = decode(block.ct);
  if (block.v !== 1) out.push(`${where}: unknown version`);
  if (block.aad !== aad) out.push(`${where}: aad must be "${aad}"`);
  if (decode(block.iv)?.length !== 12) out.push(`${where}: iv must be 12 bytes`);
  if (fields.includes("salt") && !(decode(block.salt)?.length >= 16)) out.push(`${where}: salt must be at least 16 bytes`);
  if (fields.includes("iter") && !(Number.isInteger(block.iter) && block.iter >= MIN_ITERATIONS)) out.push(`${where}: at least ${MIN_ITERATIONS} iterations are needed`);
  if (!ct) out.push(`${where}: ct is not complete base64`);
  else if (ct.length < MIN_BYTES) out.push(`${where}: ct holds only ${ct.length} bytes`);
  else if ((ct[0] === 0x1f && ct[1] === 0x8b) || !looksRandom(ct)) out.push(`${where}: ct is not encrypted`);
  return out;
}

async function opensWithTestPassword(block) {
  try {
    const key = await deriveKey(TEST_PASSWORD, decode(block.salt), block.iter);
    await webcrypto.subtle.decrypt({ name: "AES-GCM", iv: decode(block.iv), additionalData: new TextEncoder().encode(block.aad) }, key, decode(block.ct));
    return true;
  } catch { return false; }
}

async function checkPage(html) {
  const out = [], good = {};
  for (const [id, rule] of Object.entries(BLOCKS)) {
    let block;
    try { block = readBlock(html, id); } catch { out.push(`index.html: ${id} is missing or not JSON`); continue; }
    const found = checkBlock(`index.html ${id}`, block, rule);
    out.push(...found);
    if (!found.length) good[id] = block;
  }
  for (const [, id] of html.matchAll(/<script[^>]*type="application\/json"[^>]*id="([^"]*)"/g))
    if (!(id in BLOCKS)) out.push(`index.html: unknown data block ${id}`);
  if (good["d-enc"] && good["d-enc"].iv === good["d-mapenc"]?.iv) out.push("index.html: the same iv in both blocks breaks the encryption");
  if (good["d-enc"] && await opensWithTestPassword(good["d-enc"])) out.push("index.html: this is the test copy, with test data");
  return out;
}

/** files: Map of path -> Buffer. Returns a list of problems, empty when all is well. */
export async function checkFiles(files) {
  const out = [];
  if (!files.has("index.html")) out.push("index.html is missing");
  for (const [path, bytes] of files) {
    const type = extname(path).toLowerCase();
    if (DATA_FILES.has(type)) { out.push(`${path}: map and data files must not be public`); continue; }
    if (PICTURES.has(type)) { if (bytes.length > MAX_PICTURE_BYTES) out.push(`${path}: too large for an icon, it may be a map picture`); continue; }
    if (bytes.includes(0)) { out.push(`${path}: unknown binary file`); continue; }
    let text = bytes.toString("utf8");
    if (path === "index.html") {
      out.push(...await checkPage(text));
      text = text.replace(/"ct"\s*:\s*"[^"]*"/g, '"ct":""');  // the encrypted text itself was checked above
    } else if (path.endsWith(".enc.json")) {
      let block = null;
      try { block = JSON.parse(text); } catch { /* reported by checkBlock */ }
      out.push(...checkBlock(path, block, Object.values(BLOCKS).find(b => b.aad === block?.aad) || BLOCKS["d-enc"]));
      continue;
    }
    // never print the text itself: the log of a public repository is public
    for (const [what, pattern] of LEAKS) {
      const at = text.search(pattern);
      if (at >= 0) out.push(`${path} line ${text.slice(0, at).split("\n").length}: ${what}`);
    }
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), ".."));
  const paths = execFileSync("git", ["-C", dir, "ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\0").filter(Boolean);
  const files = new Map([...new Set(paths)].filter(p => existsSync(join(dir, p))).map(p => [p, readFileSync(join(dir, p))]));
  const problems = await checkFiles(files);
  if (problems.length) { console.error(`${problems.length} problem(s) in the files that would be published:\n- ${problems.join("\n- ")}`); process.exit(1); }
  console.log(`${files.size} files checked: nothing unencrypted found, both encrypted blocks are well formed.`);
}
