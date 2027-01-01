// Puts invented data, encrypted with a throwaway password, into a copy of the published page.
import { webcrypto } from "node:crypto";
import { gzipSync } from "node:zlib";
import { makeTestData } from "./test-data.mjs";

export const TEST_PASSWORD = "only-for-tests";
const b64 = bytes => Buffer.from(bytes).toString("base64");
const blockPattern = id => new RegExp(`(<script type="application/json" id="${id}">)([\\s\\S]*?)(</script>)`);

/** The parsed contents of an encrypted block in the page. */
export function readBlock(html, id) {
  const m = html.match(blockPattern(id));
  if (!m) throw new Error(`index.html has no block with id "${id}"`);
  return JSON.parse(m[2]);
}

export async function deriveKey(password, salt, iterations) {
  const base = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return webcrypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** Returns the page with both encrypted blocks replaced. Salt, iterations and aad follow the page itself. */
export async function makeTestCopy(html) {
  const { plan, map } = makeTestData();
  const enc = readBlock(html, "d-enc"), mapEnc = readBlock(html, "d-mapenc");
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(TEST_PASSWORD, salt, enc.iter);
  const encrypt = async (data, aad) => {
    const iv = webcrypto.getRandomValues(new Uint8Array(12));
    const ct = await webcrypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(aad) }, key, gzipSync(JSON.stringify(data)));
    return { iv: b64(iv), aad, ct: b64(ct) };
  };
  const put = (page, id, block) => page.replace(blockPattern(id), (_, open, __, close) => open + JSON.stringify(block) + close);
  const withPlan = put(html, "d-enc", { v: enc.v, salt: b64(salt), iter: enc.iter, ...await encrypt(plan, enc.aad) });
  const copy = put(withPlan, "d-mapenc", { v: mapEnc.v, ...await encrypt(map, mapEnc.aad) });
  // the added script lets a test read what is drawn on the map; it runs just before the app's own script
  const at = copy.lastIndexOf("<script>");
  return copy.slice(0, at) + "<script>window.L?.Map.addInitHook(function () { window.testMap = this; });</script>\n" + copy.slice(at);
}
