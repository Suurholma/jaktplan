// ---------- unlock (runs first; the app starts only after the data is decrypted)
{
const $ = id => document.getElementById(id);
const ENC = JSON.parse($("d-enc").textContent);
const KEY_STORE = "jaktplan.key";
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64e = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
async function deriveKey(pw) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64d(ENC.salt), iterations: ENC.iter, hash: "SHA-256" },
                                 base, { name: "AES-GCM", length: 256 }, true, ["decrypt"]);
}
async function openBlock(enc, key) {  // throws if the key is wrong
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(enc.iv), additionalData: new TextEncoder().encode(enc.aad) },
                                            key, b64d(enc.ct));
  const text = await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  return JSON.parse(text);
}
async function openWith(key) {
  const D = await openBlock(ENC, key);
  const m = JSON.parse($("d-mapenc").textContent);  // v20: the plan must open even if the map layers cannot
  try { D.map = m ? await openBlock(m, key) : null; } catch (e) { D.map = null; }
  return D;
}
function show(D) { $("lock").hidden = true; $("app").hidden = false; startApp(D); }
async function tryStored() {
  const raw = localStorage.getItem(KEY_STORE);
  if (!raw) return false;
  let D;
  try {
    const key = await crypto.subtle.importKey("raw", b64d(raw), "AES-GCM", false, ["decrypt"]);
    D = await openWith(key);
  } catch (e) { localStorage.removeItem(KEY_STORE); return false; }  // new password or damaged key
  show(D); return true;  // outside the try: an error in the app itself must not throw away a working key
}
$("lockForm").onsubmit = async ev => {
  ev.preventDefault();
  $("lockMsg").textContent = "Öppnar …"; $("unlockBtn").disabled = true;
  try {
    const key = await deriveKey($("pw").value);
    const D = await openWith(key);
    if ($("remember").checked) localStorage.setItem(KEY_STORE, b64e(await crypto.subtle.exportKey("raw", key)));
    $("pw").value = ""; $("lockMsg").textContent = "";
    show(D);
  } catch (e) {
    $("lockMsg").textContent = e && e.name === "OperationError" ? "Fel lösenord." : "Kunde inte öppna: " + (e && e.message);
  }
  $("unlockBtn").disabled = false;
};
$("lockBtn").onclick = () => {
  localStorage.removeItem(KEY_STORE);
  location.reload();  // a fresh page holds nothing that was decrypted
};
if (!window.crypto || !crypto.subtle || typeof DecompressionStream === "undefined") {
  $("lockMsg").textContent = "Den här webbläsaren kan inte låsa upp sidan. Öppna appen från webbadressen (https) i Chrome eller Samsung Internet, inte som fil.";
  $("unlockBtn").disabled = true;
} else {
  tryStored();
}
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
}
