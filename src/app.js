// ---------- the app
function startApp(D) {
const $ = id => document.getElementById(id);
const err = m => { $("err").textContent += m + "\n"; };
window.addEventListener("error", e => err("Fel: " + e.message));
if (typeof L === "undefined") err("Kartbiblioteket kunde inte laddas (kräver internet första gången).");
const S = D.static;
const SC = D.scen;
const BASEMAP = D.basemap;
// v27: stands within 50 m of each other are one stand, as in QGIS (list in the encrypted map block). The plans were
// calculated with all of them but never use two from the same spot. A plan moves to the kept point if that point is
// usable in the drive; if not, it keeps the calculated spot under the kept name.
const DUP = S.perm.map(p => { const r = S.perm.findIndex(q => D.map && q.name === (D.map.samma || {})[p.name]);
  return r >= 0 && Math.hypot(S.perm[r].x - p.x, S.perm[r].y - p.y) <= 50 ? r : -1; });
for (const sc of Object.values(SC)) for (const op of sc.opts) {
  const kept = i => DUP[i] >= 0 && op.st[DUP[i]] === 0 ? DUP[i] : i;
  op.a = [...new Set(op.a.map(kept))];
  op.b.forEach(b => { if (b.p >= 0 && kept(b.p) !== b.p) { const p = S.perm[b.p = kept(b.p)];
    for (const k of Object.keys(b)) if (k !== "p" && k in p) b[k] = p[k]; } });
}
S.perm.forEach((p, i) => { if (DUP[i] >= 0) { p.name = S.perm[DUP[i]].name; if (S.perm[DUP[i]].label) p.label = S.perm[DUP[i]].label; } });
const BUILT = "{{plans_built}}";
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const M = S.meta;
const DIRS = ["N", "NNO", "NO", "ONO", "O", "OSO", "SO", "SSO", "S", "SSV", "SV", "VSV", "V", "VNV", "NV", "NNV"];
const dirName = d => DIRS[Math.round((((d % 360) + 360) % 360) / 22.5) % 16];
const STATUS = ["Användbart", "Utanför drevet (över 200 m från flykterna)", "I drevkärnan – gå inte dit",
                "Vittringen blåser över drevkärnan", "För nära släppet", "Under 180° säkert skjutfält",
                `Mer än ${M.max_behind_m} m bakom släpplinjen (bakom hunden)`];
const WCLS = ["svag eller vridande", "måttlig", "stark"], TCLS = ["milt (3 °C eller mer)", "kallt (under 3 °C)"];
const fmt1 = v => v.toFixed(1).replace(".", ",");

// ---------- coordinates: local metres (SWEREF 99 TM minus the grid corner) <-> lat/lon.
// Second-order polynomials fitted to pyproj in 09_build_app_v1.py (error listed in build_check_v1.txt).
const W = M.size[0], H = M.size[1];
const P2 = (c, a, b) => c[0] + c[1] * a + c[2] * b + c[3] * a * a + c[4] * a * b + c[5] * b * b;
const ll = (x, y) => [P2(M.fwd.lat, x / W, y / H), P2(M.fwd.lon, x / W, y / H)];
const toLocal = (lat, lon) => { const s = (lat - M.inv.lat0) / M.inv.dlat, t = (lon - M.inv.lon0) / M.inv.dlon;
  return [P2(M.inv.x, s, t), P2(M.inv.y, s, t)]; };
const selfTest = M.test.reduce((mx, [x, y, la, lo]) => { const [px, py] = toLocal(la, lo), [pla, plo] = ll(x, y);
  return Math.max(mx, Math.hypot(px - x, py - y), Math.hypot((pla - la) * 111320, (plo - lo) * 111320 * Math.cos(la * Math.PI / 180))); }, 0);
const bearing = (dx, dy) => (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// ---------- scent cone (same rule as 07_wind_hunt_plan_v2.py and v3)
function sigProd(x) { const h = M.hanna_d, l = Math.log(x);
  return Math.exp(h.Iy + h.Jy * l + h.Ky * l * l) * Math.exp(h.Iz + h.Jz * l + h.Kz * l * l); }
function scentCone(ms, steady) {
  const half = (ms < M.light_ms || steady < M.steady_min) ? 60 : (ms <= M.strong_ms ? 30 : 20);
  const u = Math.max(ms, 0.5), target = M.ref_len[1] * sigProd(M.ref_len[0]);
  let best = 20, bd = Infinity;
  for (let x = 20; x < 1000; x++) { const d = Math.abs(u * sigProd(x) - target); if (d < bd) { bd = d; best = x; } }
  return [Math.min(Math.max(best, M.cone_clip[0]), M.cone_clip[1]), half];
}

// ---------- state (hunters, plan, manual wind and base map are remembered on the phone)
const store = (() => { try { return JSON.parse(localStorage.getItem("jaktplan.v1") || "{}"); } catch (e) { return {}; } })();
const st = { src: "forecast", n: store.n || 6, plan: store.plan || "A", base: store.base20 || (D.map ? "karta" : "terrain"), opt: 0,
             fc: null, obs: [], day: null, manual: store.manual || { dir: 225, wc: 1, tc: 1 }, gps: null, current: null };
// v5: optional map layers; the boundary is always shown (v35: the plan has its own button)
const LAYER_DEFAULTS = { search: true, fields: true, scent: false, spare: false, hints: false, flights: false, hunted: true, parking: false,
                         notes: true, wet: false,  // v14
                         satar: true, vagar: true, stigar: true, punkter: true,  // v20
                         ownpark: true, kraft: true };  // v31
st.layers = { ...LAYER_DEFAULTS, ...(store.layers || {}) };
if (!store.v32) st.layers.spare = false;  // v32: hidden from the start, once also on phones that had saved it as shown
const save = () => { try { localStorage.setItem("jaktplan.v1", JSON.stringify({ n: st.n, plan: st.plan, base20: st.base, manual: st.manual, layers: st.layers, v32: true })); } catch (e) {} };

// ---------- v8: hunted ground (from v7, changed 2026-12-10 after reports/Roe deer behaviour in hound drives.md).
// "Markera som jagat" saves the 100 m squares (SWEREF 99 TM) the drive's simulated flights passed through.
// A later drive "shares ground" by how close its flights run: full weight within 100 m of hunted squares,
// falling to none at REACH_M. Same day (user's rule): a drive sharing >= DISTURB_SHARE is "störd" and never
// picked by default. Earlier days: the disturbance fades linearly to nothing over FADE_DAYS; a drive whose
// faded share is >= DISTURB_SHARE is "jagad" and avoided unless it is the best drive in this wind (user's rule).
// Season counter: how often this ground has been driven since 1 October (shown, not used in the score).
const CELL_M = 100;
const CORE_M = 100;          // full weight within this distance of hunted squares (v7 scale)
const REACH_M = 450;         // no weight beyond this: Grimsö drives stayed within ~60 ha and deer ended ~450 m
                             // from their home-range centre (Svensk Jakt 6/1990 via Jägareförbundet). Linear in between: ASSUMED
const FADE_DAYS = 7;         // upper bound: roe deer back near their home range 7.39 +- 0.70 days after capture
                             // drives (Morellet et al. 2009) - a harsher disturbance than a slow-dog drive
const DISTURB_SHARE = 0.25;  // ASSUMPTION (no source): threshold on the (faded) shared share
const HUNT_KEY = "jaktplan.hunted.v1";  // same store as v7; v7 marks hold squares already grown by one square
const KEEP_DAYS = 150;       // keep the whole season (1 Oct - 31 Jan)
const dateKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const keyDate = k => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const daysBetween = (a, b) => Math.round((keyDate(b) - keyDate(a)) / 864e5);
const seasonStart = d => new Date(d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1, 9, 1);
let hunted = (() => { try { return JSON.parse(localStorage.getItem(HUNT_KEY) || "[]"); } catch (e) { return []; } })();
hunted = hunted.filter(h => Date.now() - h.t < KEEP_DAYS * 864e5);
const saveHunted = () => { try { localStorage.setItem(HUNT_KEY, JSON.stringify(hunted)); } catch (e) {} };
// v10: the dog used for each hunt. The last name typed is remembered on this phone.
const DOG_KEY = "jaktplan.dog.v1", DOG_MAX = 30;
const lastDog = () => { try { return localStorage.getItem(DOG_KEY) || ""; } catch (e) { return ""; } };
const setLastDog = v => { try { localStorage.setItem(DOG_KEY, String(v).trim().slice(0, DOG_MAX)); } catch (e) {} };
const fpCache = new WeakMap();
function flightPoints(opt) {  // the stored flights, densified to about 20 m, in SWEREF 99 TM metres
  if (fpCache.has(opt)) return fpCache.get(opt);
  const out = [], [ox, oy] = M.origin;
  for (const f of opt.fl) {
    for (let i = 0; i + 3 < f.length; i += 2) {
      const x0 = f[i], y0 = f[i + 1], x1 = f[i + 2], y1 = f[i + 3], n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 20));
      for (let k = 0; k < n; k++) out.push([ox + x0 + (x1 - x0) * k / n, oy + y0 + (y1 - y0) * k / n]);
    }
    if (f.length >= 2) out.push([ox + f[f.length - 2], oy + f[f.length - 1]]);
  }
  fpCache.set(opt, out);
  return out;
}
const cellOf = (x, y) => `${Math.floor(x / CELL_M)}_${Math.floor(y / CELL_M)}`;
function footprint(opt) { return [...new Set(flightPoints(opt).map(([x, y]) => cellOf(x, y)))]; }
const reachCache = new Map();
function reachWeights(h) {  // square -> weight (1 near the hunted squares, 0 at REACH_M), cached per mark
  if (reachCache.has(h.t)) return reachCache.get(h.t);
  const wmap = new Map(), R = Math.ceil(REACH_M / CELL_M);
  for (const c of h.cells) {
    const [cx, cy] = c.split("_").map(Number);
    for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) {
      const d = Math.hypot(dx, dy) * CELL_M;
      const wt = d <= CORE_M ? 1 : Math.max(0, (REACH_M - d) / (REACH_M - CORE_M));
      if (wt <= 0) continue;
      const k = `${cx + dx}_${cy + dy}`;
      if ((wmap.get(k) || 0) < wt) wmap.set(k, wt);
    }
  }
  reachCache.set(h.t, wmap);
  return wmap;
}
function sharedGround(opt, h) {  // mean closeness of this drive's flight points to one hunted drive (0-1)
  const p = flightPoints(opt), wmap = reachWeights(h);
  return p.length ? p.reduce((s, [x, y]) => s + (wmap.get(cellOf(x, y)) || 0), 0) / p.length : 0;
}
const fade = age => age <= 0 ? 1 : Math.max(0, 1 - age / FADE_DAYS);
const planDay = () => (st.src === "forecast" && st.day) ? st.day : new Date();
function huntContext() {
  const pd = planDay(), dk = dateKey(pd), s0 = dateKey(seasonStart(pd));
  const season = hunted.filter(h => h.date >= s0 && h.date <= dk);
  return { dk, isToday: dk === dateKey(new Date()), season, same: season.filter(h => h.date === dk),
           earlier: season.filter(h => h.date < dk && daysBetween(h.date, dk) < FADE_DAYS) };
}
function driveStates(sc, ctx) {
  return sc.opts.map(o => {
    const same = Math.max(0, ...ctx.same.map(h => sharedGround(o, h)));
    let prev = 0, prevMark = null;
    for (const h of ctx.earlier) { const v = sharedGround(o, h) * fade(daysBetween(h.date, ctx.dk)); if (v > prev) { prev = v; prevMark = h; } }
    const nSeason = ctx.season.filter(h => sharedGround(o, h) >= DISTURB_SHARE).length;
    return { same, prev, prevMark, nSeason, state: same >= DISTURB_SHARE ? "stord" : prev >= DISTURB_SHARE ? "jagad" : "ok" };
  });
}
function autoPick(ds) {
  if (ds[0].state !== "stord") return 0;  // drive 1 is the best in this wind; kept even if hunted on an earlier day
  const ok = ds.findIndex(d => d.state === "ok");
  if (ok >= 0) return ok;
  const jag = ds.findIndex(d => d.state === "jagad");
  return jag >= 0 ? jag : 0;
}
const prevLabel = dk => dayLabel(keyDate(dk));
const timeLabel = t => new Date(t).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" });

// ---------- map
const map = L.map("map", { zoomSnap: 0.5, minZoom: 12, maxZoom: 20, maxBounds: L.latLngBounds(M.overlay).pad(0.3) });
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
const terrainLayer = L.imageOverlay(BASEMAP, M.overlay, { pane: "tilePane", attribution: "Terräng: Lantmäteriet, NMD" });
const photoLayer = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
                               { maxNativeZoom: 18, maxZoom: 20, attribution: "Flygfoto: Esri World Imagery" });
const G = D.map;  // v20: layers from the QGIS project, or null
const BASES = { ...(G ? { karta: ["Karta", L.imageOverlay(G.karta, G.kartb, { pane: "tilePane", attribution: "Karta: Lantmäteriet" })] } : {}),
                terrain: ["Terräng", terrainLayer], photo: ["Flygfoto", photoLayer] }, BKEYS = Object.keys(BASES);
const nextBase = () => BKEYS[(BKEYS.indexOf(st.base) + 1) % BKEYS.length];
function setBase(b) {
  st.base = BASES[b] ? b : BKEYS[0]; save();
  BKEYS.forEach(k => { if (k !== st.base) map.removeLayer(BASES[k][1]); });
  BASES[st.base][1].addTo(map);
  $("baseTxt").textContent = BASES[nextBase()][0];  // the button names the map you get next
}
setBase(st.base);
// v18: hunting areas (t = "jakt") and crossed-out areas (t = "undantag"), each with rings in local metres (first = outer)
for (const a of S.grounds) L.polygon(a.rings.map(r => r.map(([x, y]) => ll(x, y))), a.t === "jakt"
  ? { color: "#00802b", weight: 3.5, fill: false, interactive: false }
  : { color: "#c00000", weight: 1.5, fillOpacity: 0.28, interactive: false }).addTo(map);
const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
  const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const inArea = (a, x, y) => a.rings.reduce((c, r) => c !== inRing(r, x, y), false);  // holes flip it back
const edgeDist = (a, x, y) => Math.min(...a.rings.map(r => { let m = Infinity; for (let i = 1; i < r.length; i++) {
  const [x0, y0] = r[i - 1], dx = r[i][0] - x0, dy = r[i][1] - y0, k = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
  m = Math.min(m, Math.hypot(x - x0 - k * dx, y - y0 - k * dy)); } return m; }));
const EDGE_M = 10;
const groundDist = (x, y) => { const J = S.grounds.filter(a => a.t === "jakt");
  return J.some(a => inArea(a, x, y)) ? 0 : Math.max(1, Math.round(Math.min(...J.map(a => edgeDist(a, x, y))))); };
function outside(x, y) {  // "" when the point is on hunting ground, else what is wrong (the drawn lines are simplified by up to 1 m)
  if (S.grounds.some(a => a.t === "undantag" && inArea(a, x, y) && edgeDist(a, x, y) > 1.5)) return "I ett undantag (ingen jakt)";
  const d = groundDist(x, y);
  return d > EDGE_M ? `${d} m utanför jaktmarken` : "";
}
const edgeNote = (x, y) => { const d = groundDist(x, y); return d > 1.5 && d <= EDGE_M || d === 1 ? `på gränsen (${d} m utanför enligt kartan) – kontrollera` : ""; };
// v5: one layer group per optional layer, drawn in this order; "layer" holds the always-shown items
const groups = {};
// v14: "wet" (SLU soil moisture, drawn once) and "notes" (saved positions and sightings, drawn by renderNotes) are
// not cleared by renderAll
const KEEP_GROUPS = ["wet", "notes", "satar", "vagar", "stigar", "punkter", "newpass", "ownpark", "kraft"];  // v20: the map layers are drawn once
for (const id of ["satar", "stigar", "vagar", "punkter", "newpass", "ownpark", "kraft", "wet", "search", "flights", "fields", "scent", "spare", "hints", "hunted", "parking", "notes"]) groups[id] = L.layerGroup();
if (D.wet) { $("wetLbl").hidden = false; L.imageOverlay(D.wet, M.overlay, { opacity: 0.8, interactive: false, attribution: "Markfuktighet: SLU" }).addTo(groups.wet); }
// v20: areas, paths and roads lie under the plan; names lie above it
const vagLines = [];
if (G) {
  $("mapLayers").hidden = false;
  [["pSat", 310], ["pStig", 338], ["pVag", 340], ["pKraft", 345], ["pVagText", 595], ["pText", 640]].forEach(([n, z]) => { const p = map.createPane(n); p.style.zIndex = z; p.style.pointerEvents = "none"; });
  const text = (cls, s, at, rot) => L.marker(at, { pane: cls === "tx-vag" ? "pVagText" : "pText", interactive: false, keyboard: false,
    icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<div class="tx ${cls}"${rot ? ` style="transform:translate(-50%,-50%) rotate(${rot}deg)"` : ""}>${esc(s)}</div>` }) });
  G.satar.forEach(s => { L.polygon(s.f, { pane: "pSat", interactive: false, stroke: false, fillColor: s.farg, fillOpacity: 0.28 }).addTo(groups.satar);  // v22: without marsh
    L.polygon(s.g, { pane: "pSat", interactive: false, color: s.farg, weight: 2, dashArray: "7 5", fill: false }).addTo(groups.satar);
    text("tx-sat", s.namn, s.lab).addTo(groups.satar); });
  const VAG = { // class: [outline px, fill px, fill colour, dash] at zoom 16
    "Stig": [4.5, 2, "#6b3a12", [5, 4]], "Skogsväg": [6.5, 3.6, "#6b3a12", [11, 5]], "Infart": [4, 2, "#fff"],
    "Mindre väg": [8, 5, "#fff"], "Större väg": [10.5, 7, "#ffd23f"], "Motorväg": [14, 10, "#ff9f1c"] };
  const roads = (names, pane, group) => { const renderer = L.canvas({ pane, padding: 0.3 });
    for (const i of [0, 1]) for (const k of names) { if (!G.vagar[k]) continue;  // all outlines first, then the fills
      const [o, f, c, dash] = VAG[k];
      const l = L.polyline(G.vagar[k], { renderer, interactive: false, lineCap: dash && i ? "butt" : "round", lineJoin: "round", color: i ? c : (dash ? "#fff" : "#1a1a1a") }).addTo(group);
      vagLines.push([l, i ? f : o, i && dash]); } };
  roads(["Stig", "Skogsväg"], "pStig", groups.stigar);
  roads(["Infart", "Mindre väg", "Större väg", "Motorväg"], "pVag", groups.vagar);
  G.vagnamn.forEach(([n, la, lo, r]) => text("tx-vag", n, [la, lo], r).addTo(groups.vagar));
  const PFARG = { "Saltsten": "#b85c00", "Pass GPS 1": "#0b3c8c", "Pass GPS 2": "#6a1b8e" };
  G.punkter.forEach(([k, n, la, lo]) => { const pass = k.startsWith("Pass"), salt = k === "Saltsten", [x, y] = toLocal(la, lo);
    if (pass && S.perm.some(p => Math.hypot(p.x - x, p.y - y) < 5)) return;  // already a stand in the model
    L.marker([la, lo], { zIndexOffset: salt ? -400 : -200, icon: L.divIcon({ className: "", iconSize: [28, 28], iconAnchor: [salt ? 7 : 11, 14],
      html: `<div class="pk${salt ? " salt" : ""}"><img src="${G.ikon[k]}" alt=""><span style="color:${PFARG[k] || "#222"}">${esc(n)}</span></div>` }) })
      .bindPopup(`<b>${esc(n)}</b><br>${pass ? "Pass som inte är med i modellen ännu" : esc(k)}<br><a href="https://www.google.com/maps/dir/?api=1&destination=${la},${lo}&travelmode=walking" target="_blank" rel="noopener">Navigera</a>`).addTo(pass ? groups.newpass : groups.punkter); });
  // v31: the hunting team's own parking spots and the power line; older map data has neither
  if (G.kraft) { $("kraftLbl").hidden = false;
    for (const o of [{ color: "#fff", weight: 5, opacity: 0.8 }, { color: "#37474f", weight: 2 }, { color: "#37474f", weight: 10, dashArray: "2 30", lineCap: "butt" }])  // casing, line, cross lines
      L.polyline(G.kraft, { pane: "pKraft", interactive: false, ...o }).addTo(groups.kraft); }
  // v40: also the spots that only the plans have (saved in the app after the map export). Where both have a spot, the
  // map's position is used; the two lists can differ by some metres, and different spots are over 100 m apart.
  const planPark = M.parking_source === "user" ? (S.parking || []) : [], SAME_PARK_M = 50;
  const mapPark = (G.parkering || []).map(at => { const [x, y] = toLocal(...at);
    return { at, x, y, plan: planPark.find(p => Math.hypot(p.x - x, p.y - y) <= SAME_PARK_M) }; });
  const ownPark = [...mapPark.map(({ at, plan }) => ({ at, src: "Ungefärlig plats", release: plan?.release })),
    ...planPark.filter(p => !mapPark.some(m => Math.hypot(p.x - m.x, p.y - m.y) <= SAME_PARK_M)).map(p => ({ at: ll(p.x, p.y), src: "Sparad i appen", release: p.release }))];
  if (ownPark.length) { $("ownparkLbl").hidden = false;
    ownPark.forEach(({ at, src, release }) => L.marker(at, { title: "Egen parkering", zIndexOffset: -300, icon: L.divIcon({ className: "", iconSize: [20, 20], html: '<div class="mk-park own">P</div>' }) })
      .bindPopup(() => `<b>Er parkering</b><br>${src}${release === false ? "<br>Hunden släpps inte härifrån" : ""}<br><a href="${navD(...at)}" target="_blank" rel="noopener">Kör hit</a>`).addTo(groups.ownpark)); }
  map.attributionControl.addAttribution(`Vägar${G.kraft ? " och kraftledning" : ""}: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>`);
}
const layer = L.layerGroup(), gpsLayer = L.layerGroup().addTo(map);
// v35: the plan (stands to man, release, its parking, and the layers drawn around them) is hidden each time the app
// opens; the button on the map shows it. Not saved on the phone, so it is always hidden at the start.
const PLAN_GROUPS = ["search", "fields", "scent", "flights", "hints"];
let planShown = false;
function applyLayers() {
  if (planShown) layer.addTo(map); else layer.remove();
  $("planBtn").setAttribute("aria-pressed", planShown);
  for (const [id, g] of Object.entries(groups)) { if (st.layers[id === "newpass" ? "spare" : id] && (planShown || !PLAN_GROUPS.includes(id)))  /* v32: all stands outside the plan share one box */ { if (!map.hasLayer(g)) g.addTo(map); } else map.removeLayer(g); }
  document.querySelectorAll("[data-layer]").forEach(c => { c.checked = !!st.layers[c.dataset.layer]; });
}
document.querySelectorAll("[data-layer]").forEach(c => c.onchange = () => { st.layers[c.dataset.layer] = c.checked; save();
  if (c.checked && PLAN_GROUPS.includes(c.dataset.layer)) planShown = true;  // a ticked box must show something
  applyLayers(); });
const showPlan = on => { planShown = on; applyLayers(); };
$("planBtn").onclick = () => showPlan(!planShown);
const showPanel = open => { $("layerPanel").hidden = !open; $("layerBtn").setAttribute("aria-expanded", open); };
$("layerBtn").onclick = () => showPanel($("layerPanel").hidden);
$("layerClose").onclick = () => showPanel(false);
map.on("click", e => { showPanel(false); if (st.pickCb) { const cb = st.pickCb; st.pickCb = null; $("app").classList.remove("picking"); cb(e.latlng); } });
// names of stands that are not manned show only when zoomed in (like scale-dependent labels in QGIS)
const nearZoom = () => { const z = map.getZoom(), k = Math.min(1.5, Math.max(0.4, Math.pow(2, (z - 16) * 0.5)));
  [["near", z >= 16], ["z-mid", z < 15.2], ["z-far", z < 14.5]].forEach(([c, on]) => $("map").classList.toggle(c, on));
  vagLines.forEach(([l, w, dash]) => l.setStyle({ weight: Math.max(1, w * k), dashArray: dash ? dash.map(d => d * k) : null })); };
map.on("zoomend", nearZoom);
map.fitBounds(M.overlay);
nearZoom();
applyLayers();
const icon = (cls, html, size) => L.divIcon({ className: "", html: `<div class="mk ${cls}">${html}</div>`, iconSize: size, iconAnchor: [size[0] / 2, size[1] / 2] });
function wedge(x, y, centre, half, r1, r0 = 0) {  // a sector in local metres, returned as lat/lon
  if (half >= 180) {  // v13: all directions (light wind) = a full ring; Leaflet draws [outer, inner] with a hole
    const circ = r => { const p = []; for (let i = 0; i < 48; i++) { const a = i * 7.5 * Math.PI / 180; p.push(ll(x + r * Math.sin(a), y + r * Math.cos(a))); } return p; };
    return r0 > 0 ? [circ(r1), circ(r0)] : circ(r1);
  }
  const arc = r => { const p = []; for (let i = 0; i <= 24; i++) { const a = (centre - half + i * half / 12) * Math.PI / 180; p.push(ll(x + r * Math.sin(a), y + r * Math.cos(a))); } return p; };
  return r0 > 0 ? arc(r1).concat(arc(r0).reverse()) : arc(r1).concat([ll(x, y)]);
}

// ---------- weather (SMHI open data; both APIs allow cross-origin requests)
const FC_URL = `https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/${M.centre_ll[1]}/lat/${M.centre_ll[0]}/data.json`;
const OBS = M.obs;  // v3: inside the encrypted data (the distances would reveal where the ground is)
function summarise(steps) {
  if (!steps.length) return null;
  let sx = 0, cy = 0, ms = 0, t = 0, rh = 0, g = 0;
  for (const s of steps) { const r = s.dir * Math.PI / 180; sx += Math.sin(r); cy += Math.cos(r); ms += s.ms; t += s.t; rh += s.rh; g = Math.max(g, s.g); }
  const k = steps.length;
  return { dir: bearing(sx / k, cy / k), steady: Math.hypot(sx / k, cy / k), ms: ms / k, t: t / k, rh: rh / k, g, n: k };
}
async function loadForecast() {
  try {
    const r = await fetch(FC_URL); if (!r.ok) throw new Error("HTTP " + r.status);
    const js = await r.json();
    st.fc = js.timeSeries.map(s => ({ time: new Date(s.time), dir: s.data.wind_from_direction, ms: s.data.wind_speed,
      g: s.data.wind_speed_of_gust, t: s.data.air_temperature, rh: s.data.relative_humidity }));
    st.fcCreated = new Date(js.createdTime);
    const days = [...new Set(st.fc.map(s => s.time.toDateString()))].map(d => new Date(d));
    const now = new Date();
    // v38: keep the day the user picked, if still ahead; on a new date the app starts on today again
    const prev = st.day && st.fcLoaded && dateKey(new Date(st.fcLoaded)) === dateKey(now) ? st.day.toDateString() : null;
    st.fcLoaded = +now;
    st.days = days.filter(d => { const end = new Date(d); end.setHours(14, 0, 0, 0); return end > now; }).slice(0, 8);
    if (!st.days.length) throw new Error("den sparade prognosen är för gammal");
    st.day = st.days.find(d => d.toDateString() === prev) || st.days[0];  // today, or tomorrow after 14:00
  } catch (e) { st.fc = null; st.fcErr = "Kunde inte hämta SMHI-prognosen (" + e.message + "). Välj Manuell vind."; }
}
async function loadObs() {
  st.obs = [];
  for (const [id, name, km] of OBS) {
    try {
      const v = {};
      for (const [p, k] of [[3, "dir"], [4, "ms"], [1, "t"]]) {
        const r = await fetch(`https://opendata-download-metobs.smhi.se/api/version/1.0/parameter/${p}/station/${id}/period/latest-hour/data.json`);
        const js = await r.json(); const x = js.value[js.value.length - 1]; v[k] = parseFloat(x.value); v.time = new Date(x.date);
      }
      st.obs.push({ name, km, ...v });
    } catch (e) { st.obs.push({ name, km, err: true }); }
  }
}
const huntSteps = day => st.fc.filter(s => s.time.toDateString() === day.toDateString() && s.time.getHours() >= 9 && s.time.getHours() <= 14);
function currentWind() {
  if (st.src === "manual") { const m = st.manual; return { dir: m.dir, ms: [1, 3, 7][m.wc], steady: 1, t: [8, -2][m.tc] }; }
  if (st.src === "obs") { const o = st.obs.find(o => !o.err); return o ? { dir: o.dir, ms: o.ms, steady: 1, t: o.t } : null; }
  return st.fc && st.day ? summarise(huntSteps(st.day)) : null;
}
function scenarioKey(w) {
  const d = Math.round(w.dir / 22.5) % 16;
  const wc = (w.ms < M.light_ms || w.steady < M.steady_min) ? 0 : (w.ms <= M.strong_ms ? 1 : 2);
  const tc = w.t >= 3 ? 0 : 1;
  return { key: `${d}_${wc}_${tc}`, d, wc, tc };
}
const arrowSvg = (dir, size, col) => `<svg viewBox="-32 -32 64 64" width="${size}" height="${size}" aria-hidden="true"><g transform="rotate(${(dir + 180) % 360})"><path d="M0 -26 L11 -5 L3 -7 L3 26 L-3 26 L-3 -7 L-11 -5 Z" fill="${col}"/></g></svg>`;

// ---------- wind card
const dayLabel = d => d.toLocaleDateString("sv-SE", { weekday: "short", day: "numeric", month: "numeric" });
function renderSource() {
  document.querySelectorAll("[data-src]").forEach(b => b.setAttribute("aria-pressed", b.dataset.src === st.src));
  const el = $("srcBody");
  if (st.src === "forecast") {
    if (!st.fc) { el.innerHTML = `<p class="note warn">${esc(st.fcErr || "Hämtar prognos …")}</p>`; return; }
    const chips = st.days.map((d, i) => `<button type="button" class="chip" data-day="${i}" aria-pressed="${d.toDateString() === st.day.toDateString()}">${esc(dayLabel(d))}${[3, 6].includes(d.getDay()) ? " · jakt" : ""}</button>`).join("");
    const steps = huntSteps(st.day);
    const rows = steps.map(s => `<tr><td>${s.time.getHours()}:00</td><td>${dirName(s.dir)} ${Math.round(s.dir)}°</td><td>${fmt1(s.ms)}</td><td>${fmt1(s.g)}</td><td>${fmt1(s.t)}</td></tr>`).join("");
    el.innerHTML = `<div class="seg" style="margin-top:10px">${chips}</div>
      <table><thead><tr><th>Kl</th><th>Från</th><th>m/s</th><th>Byar</th><th>°C</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Inga prognossteg kl 9–14</td></tr>'}</tbody></table>
      <p class="sub">SMHI-prognos skapad ${esc(st.fcCreated.toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" }))}.${steps.length < 6 ? " Bara var 6:e timme så långt fram." : ""}</p>`;
    el.querySelectorAll("[data-day]").forEach(b => b.onclick = () => { st.day = st.days[+b.dataset.day]; renderAll(); });
  } else if (st.src === "obs") {
    el.innerHTML = st.obs.map(o => o.err ? `<p class="sub">${esc(o.name)}: ingen data</p>` :
      `<p style="margin:8px 0"><b>${esc(o.name)}</b> <span class="sub">(${o.km} km bort, mätt ${esc(stamp(o.time))})</span>${Date.now() - o.time > 2 * 3600e3 ? ` <b class="warn">Gammal mätning</b>` : ""}<br>
       från ${dirName(o.dir)} ${Math.round(o.dir)}°, ${fmt1(o.ms)} m/s, ${fmt1(o.t)} °C</p>`).join("") +
      `<p class="note">Stationerna står 13–25 km bort och planen använder den första. Känn efter vinden på plats och välj Manuell om den skiljer sig.</p>`;
  } else {
    const m = st.manual;
    el.innerHTML = `${st.fc ? "" : `<p class="note warn"><b>Ingen prognos.</b> Planen följer vinden du väljer här. Kontrollera att den stämmer med vinden på plats.</p>`}<p class="sub" style="margin:10px 0 0">Vinden kommer FRÅN:</p><div class="compass">${DIRS.map((d, i) => `<button type="button" data-d="${i}" aria-pressed="${Math.round(m.dir / 22.5) % 16 === i}">${d}</button>`).join("")}</div>
      <div class="seg">${WCLS.map((w, i) => `<button type="button" data-wc="${i}" aria-pressed="${m.wc === i}">${w}</button>`).join("")}</div>
      <div class="seg" style="margin-top:6px">${TCLS.map((w, i) => `<button type="button" data-tc="${i}" aria-pressed="${m.tc === i}">${w}</button>`).join("")}</div>`;
    el.querySelectorAll("[data-d]").forEach(b => b.onclick = () => { m.dir = +b.dataset.d * 22.5; save(); renderAll(); });
    el.querySelectorAll("[data-wc]").forEach(b => b.onclick = () => { m.wc = +b.dataset.wc; save(); renderAll(); });
    el.querySelectorAll("[data-tc]").forEach(b => b.onclick = () => { m.tc = +b.dataset.tc; save(); renderAll(); });
  }
}

// ---------- stands to man: plan A = permanent stands, plan B = the model's setup
// v5: a stand's display name is its real name when the build was given a names file, else its number
const label = p => p.label || p.name;
function planStands(opt, plan, n) {
  if (plan === "A") return opt.a.slice(0, n).map(i => { const p = S.perm[i];
    return { name: p.name, label: label(p), kind: "perm", x: p.x, y: p.y, lat: p.lat, lon: p.lon, vis: p.vis, walk: p.walk, dist: opt.pd[i] }; });
  let k = 0;
  return opt.b.slice(0, n).map(b => b.p >= 0 ? { ...b, name: S.perm[b.p].name, label: label(S.perm[b.p]), kind: "perm", dist: opt.pd[b.p] }
                                             : { ...b, name: "F" + (++k), label: "Förslag F" + k, kind: "new" });
}
// a stand marker with an optional name tag to its right; minor tags hide until zoomed in
const standIcon = (cls, inner, size, tag, minor) => L.divIcon({ className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  html: `<div class="mkw"><div class="mk ${cls}">${inner}</div>${tag ? `<span class="tag${minor ? " minor" : ""}">${esc(tag)}</span>` : ""}</div>` });
const standTitle = s => s.kind === "perm" ? (s.label !== s.name ? `${esc(s.label)} <span class="sub">(${esc(s.name)})</span>` : "Pass " + esc(s.name)) : esc(s.label);
const median = v => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const navD = (la, lo) => `https://www.google.com/maps/dir/?api=1&destination=${la},${lo}&travelmode=driving`;
const navW = (la, lo) => `https://www.google.com/maps/dir/?api=1&destination=${la},${lo}&travelmode=walking`;

function renderAll() {
  renderSource();
  layer.clearLayers();
  Object.entries(groups).forEach(([id, g]) => { if (!KEEP_GROUPS.includes(id)) g.clearLayers(); });
  const w = currentWind();
  if (!w) { $("windNow").innerHTML = ""; $("badge").textContent = "ingen vind"; $("scenTxt").textContent = "Välj vindkälla."; return; }
  const sk = scenarioKey(w), sc = SC[sk.key];
  // v7: choose the drive again when the weather case, the plan day or the hunted marks change
  const ctx = huntContext(), ds = driveStates(sc, ctx);
  const autoKey = `${sk.key}|${ctx.dk}|${st.huntRev || 0}`;
  if (autoKey !== st.autoKey) { st.autoKey = autoKey; st.opt = autoPick(ds); }
  st.opt = Math.min(st.opt, sc.opts.length - 1);
  const opt = sc.opts[st.opt], dsel = ds[st.opt];
  const optName = i => sc.opts[i].kind === "permanent" ? "Drev " + (i + 1) : "Modellens område";
  const [clen, chalf] = scentCone(w.ms, w.steady);
  const down = (w.dir + 180) % 360;
  $("badge").innerHTML = `${arrowSvg(w.dir, 26, "#ffb37f")}<span>${st.src === "manual" ? "Manuell: " : ""}${dirName(w.dir)} ${fmt1(w.ms)} m/s</span>`;
  $("windNow").innerHTML = `${arrowSvg(w.dir, 60, "#ff6a13")}<div class="big">från ${dirName(w.dir)} · ${fmt1(w.ms)} m/s</div>
    <div class="sub">${Math.round(w.dir)}° · ${fmt1(w.t)} °C${w.g != null ? ` · byar ${fmt1(w.g)} m/s` : ""}${w.steady < 0.99 ? ` · stadighet ${w.steady.toFixed(2)}` : ""} · vittring ca ${clen} m ±${chalf}°</div>`;
  $("scenTxt").textContent = `Planen är beräknad för vind från ${DIRS[sk.d]} (${sk.d * 22.5}°), ${WCLS[sk.wc]}, ${TCLS[sk.tc]}.`;

  // drives
  const tagTxt = { stord: " · störd", jagad: " · jagad", ok: "" };
  $("optSeg").innerHTML = sc.opts.map((o, i) => `<button type="button" data-opt="${i}" class="${ds[i].state}" aria-pressed="${i === st.opt}">${optName(i)}${tagTxt[ds[i].state]}</button>`).join("");
  $("optSeg").querySelectorAll("[data-opt]").forEach(b => b.onclick = () => { st.opt = +b.dataset.opt; renderAll(); fit(); });
  const huntNote = dsel.state === "stord"
    ? `<p class="note warn">Flykterna i detta drev går över eller nära (inom ${REACH_M} m) mark som redan drivits ${ctx.isToday ? "idag" : "denna dag"}. Rådjuren där är störda – välj ett annat drev om det går.</p>`
    : dsel.state === "jagad"
      ? `<p class="note">Detta drev går delvis över mark som drevs ${esc(prevLabel(dsel.prevMark.date))}${dsel.prevMark.dog ? ` med ${esc(dsel.prevMark.dog)}` : ""} (${daysBetween(dsel.prevMark.date, ctx.dk)} ${daysBetween(dsel.prevMark.date, ctx.dk) === 1 ? "dag" : "dagar"} sedan); störningen klingar av på ungefär en vecka. ${st.opt === 0 ? "Det är ändå det bästa drevet i denna vind." : "Välj hellre ett annat drev om det går."}</p>`
      : "";
  const seasonNote = dsel.nSeason ? `<div class="sub">Marken här har drivits ${dsel.nSeason} ${dsel.nSeason === 1 ? "gång" : "gånger"} denna säsong.</div>` : "";
  // v9 (user 2026-12-10): "Redan jagat" on every drive card, in any view; it marks the drive shown as hunted TODAY.
  // Today's marks can be undone from any view.
  const todayKey = dateKey(new Date());
  const todayMarks = hunted.filter(h => h.date === todayKey);
  const undoBtn = h => `<button type="button" data-undo="${h.t}">Ångra</button>`;
  const dogTxt = h => h.dog ? ` · ${esc(h.dog)}` : "";  // v10: the dog used, if one was given
  const huntList = `<div class="hunts">
    ${todayMarks.length ? `<div>Jagat idag: ${todayMarks.map(h => `${esc(h.label)} kl ${timeLabel(h.t)}${dogTxt(h)}${undoBtn(h)}`).join(", ")}</div>` : ""}
    ${!ctx.isToday && ctx.same.length ? `<div>Jagat ${esc(dayLabel(planDay()))}: ${ctx.same.map(h => esc(h.label) + dogTxt(h)).join(", ")}</div>` : ""}
    ${ctx.earlier.filter(h => h.date !== todayKey).length ? `<div class="sub">Senaste veckan: ${ctx.earlier.filter(h => h.date !== todayKey).map(h => `${esc(h.label)} ${esc(prevLabel(h.date))}${dogTxt(h)}`).join(", ")}</div>` : ""}
    ${seasonNote}</div>`;
  const markedToday = todayMarks.some(h => h.key === sk.key && h.opt === st.opt);
  // v10 (user 2026-12-10): the dog's name is saved with each mark; the last name is remembered and
  // names used before are offered as suggestions. Leaving it empty is fine.
  const dogNames = [...new Set([lastDog(), ...hunted.map(h => h.dog)].filter(Boolean))];
  const markRow = markedToday
    ? `<p class="sub" style="margin:0 0 8px">${esc(optName(st.opt))} är markerat som jagat idag.</p>`
    : `<div class="markrow"><button type="button" class="chip" id="markBtn">Redan jagat</button>
         <label class="sub">Hund <input id="dogIn" class="dog" list="dogList" maxlength="${DOG_MAX}" autocomplete="off"
           placeholder="namn" value="${esc(lastDog())}"></label>
         <datalist id="dogList">${dogNames.map(n => `<option value="${esc(n)}">`).join("")}</datalist></div>
       <span class="sub">markerar ${esc(optName(st.opt))} som jagat idag</span>`;
  $("optBody").innerHTML = `${markRow}${huntNote}<p>${opt.kind === "permanent" ? "Drev där era permanenta pass står." : "Modellens bästa område i denna vind, oavsett var era pass står."}
    Släpp hunden vid den blå stjärnan, ${opt.walk} m att gå från bilen. Gå in mot vinden när skyttarna har gått på pass.${sc.search_half >= 180 ? " Svag vind: hunden kan söka åt alla håll, så passen ligger runt om släppet." : ""}</p>
    <div class="row"><a href="${navD(...opt.park_ll)}" target="_blank" rel="noopener">Kör till parkeringen</a>
    <a href="${navW(...opt.rel_ll)}" target="_blank" rel="noopener">Gå till släppet</a></div>${outside(...opt.rel)
      ? `<p class="note warn"><b>Släppet: ${outside(...opt.rel)}.</b> Välj ett annat drev eller en annan plats att släppa.</p>` : ""}${huntList}`;
  const bump = () => { saveHunted(); st.huntRev = (st.huntRev || 0) + 1; renderAll(); fit(); };
  if ($("dogIn")) $("dogIn").oninput = e => setLastDog(e.target.value);
  if ($("markBtn")) $("markBtn").onclick = () => {
    const dog = ($("dogIn") ? $("dogIn").value : "").trim().slice(0, DOG_MAX);
    setLastDog(dog);
    hunted.push({ date: dateKey(new Date()), t: Date.now(), label: optName(st.opt), key: sk.key, opt: st.opt, dog, cells: footprint(opt) });
    bump();
  };
  $("optBody").querySelectorAll("[data-undo]").forEach(b => b.onclick = () => { hunted = hunted.filter(h => h.t !== +b.dataset.undo); bump(); });
  // map: hunted ground; the 100 m squares of each row are merged into strips, so few shapes are drawn
  const drawCells = (marks, op) => {
    const rows = new Map(), [ox, oy] = M.origin;
    for (const h of marks) for (const c of h.cells) { const [cx, cy] = c.split("_").map(Number); if (!rows.has(cy)) rows.set(cy, new Set()); rows.get(cy).add(cx); }
    for (const [cy, set] of rows) {
      const xs = [...set].sort((a, b) => a - b);
      for (let i = 0; i < xs.length; ) {
        let j = i; while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
        const x0 = xs[i] * CELL_M - ox, x1 = (xs[j] + 1) * CELL_M - ox, y0 = cy * CELL_M - oy, y1 = y0 + CELL_M;
        L.polygon([ll(x0, y0), ll(x1, y0), ll(x1, y1), ll(x0, y1)],
                  { stroke: false, fillColor: "#3c3c3c", fillOpacity: op, interactive: false }).addTo(groups.hunted);
        i = j + 1;
      }
    }
  };
  for (const h of ctx.earlier) drawCells([h], 0.35 * fade(daysBetween(h.date, ctx.dk)));  // v8: fades with age
  drawCells(ctx.same, 0.45);

  // map: dog search sector (actual wind), flights, release, parking
  const [sx, sy] = opt.rel;
  // v6: one band per dog-reach profile; the nearer (more likely) band is darker
  let r0 = M.search[0];
  [...M.dog_reach].sort((a, b) => a[1] - b[1]).forEach(([share, reach], i) => {
    L.polygon(wedge(sx, sy, w.dir, sc.search_half, reach, r0), { color: "#2f6fd6", weight: i ? 1 : 1.5, dashArray: i ? "2 5" : "6 5",
      fillOpacity: i ? 0.03 : 0.09, interactive: false }).addTo(groups.search);
    r0 = reach;
  });
  // v12: the release line, across the dog's search direction for the wind the plan was computed for;
  // no stand lies more than M.max_behind_m behind it. v13: none in light wind (the dog searches all round)
  if (sc.search_half < 180) { const a = sk.d * 22.5 * Math.PI / 180, px = Math.cos(a), py = -Math.sin(a), half = 600;
    L.polyline([ll(sx - px * half, sy - py * half), ll(sx + px * half, sy + py * half)],
               { color: "#2f6fd6", weight: 2, dashArray: "10 6", opacity: 0.8, interactive: false }).addTo(groups.search); }
  for (const f of opt.fl) { const pts = []; for (let i = 0; i < f.length; i += 2) pts.push(ll(f[i], f[i + 1])); L.polyline(pts, { color: "#e07b00", weight: 1.3, opacity: 0.45, interactive: false }).addTo(groups.flights); }
  L.marker(ll(sx, sy), { icon: L.divIcon({ className: "", html: '<div class="mk-rel">★</div>', iconSize: [32, 32], iconAnchor: [16, 16] }), zIndexOffset: 900 }).bindPopup("<b>Släpp hunden här</b>").addTo(layer);
  L.marker(ll(...opt.park), { icon: icon("mk-park", "P", [24, 24]) }).bindPopup(`<b>Parkering</b><br>${M.parking_source === "user" ? "Er egen parkeringsplats." : "Korsning eller vägslut på landsväg eller småväg."} ${opt.walk} m att gå till släppet.`).addTo(layer);
  // v11: all parking spots the model can choose from (layer off by default)
  for (const p of (S.parking || [])) L.circleMarker(ll(p.x, p.y), { radius: 5, color: "#2f6fd6", weight: 2, fillColor: "#fff", fillOpacity: 1 })
    .bindPopup(`<b>Möjlig parkering</b><br>${p.kind === "user" ? `Er egen plats${p.release === false ? ". Används inte för släpp" : ""}` : p.kind === "junction" ? "Korsning" : "Vägslut"}`).addTo(groups.parking);

  // stands: shooting sector closed towards visible houses (vis = -1) and towards neighbours within the danger range
  const man = planStands(opt, st.plan, st.n);
  man.forEach(s => { s.out = outside(s.x, s.y); });  // v18
  const nOut = man.filter(s => s.out).length;
  man.forEach((s, i) => {
    const closed = new Array(M.n_rays).fill(false);
    man.forEach((o, j) => { if (j === i) return; const dx = o.x - s.x, dy = o.y - s.y;
      if (Math.hypot(dx, dy) <= M.danger_m) { const b = bearing(dx, dy); for (let r = 0; r < M.n_rays; r++) if (angDiff(r * 360 / M.n_rays, b) <= M.neighbour_closed_deg) closed[r] = true; } });
    const pts = s.vis.map((v, r) => { const d = (v > 0 && !closed[r]) ? v : 0, a = r * 360 / M.n_rays * Math.PI / 180; return ll(s.x + d * Math.sin(a), s.y + d * Math.cos(a)); });
    s.open = Math.round(100 * s.vis.filter((v, r) => v >= 0 && !closed[r]).length / M.n_rays);
    L.polygon(pts, { color: "#c0392b", weight: 1, opacity: 0.5, fillOpacity: 0.22, interactive: false }).addTo(groups.fields);
    L.polygon(wedge(s.x, s.y, down, chalf, clen), { color: "#8e44ad", weight: 1, fillOpacity: 0.08, dashArray: "3 3", interactive: false }).addTo(groups.scent);
  });
  S.perm.forEach((p, i) => {
    if (DUP[i] >= 0 || man.some(s => s.kind === "perm" && s.name === p.name)) return;
    L.marker(ll(p.x, p.y), { icon: standIcon(`mk-sq ${opt.st[i] === 0 ? "" : "off"}${outside(p.x, p.y) ? " out" : ""}`, "", 14, label(p), true) })
      .bindPopup(`<b>${p.label ? esc(p.label) + ` <span class="sub">(${esc(p.name)})</span>` : "Pass " + esc(p.name)}</b><br>${outside(p.x, p.y) ? `<b class="warn">${outside(p.x, p.y)}</b><br>` : ""}${STATUS[opt.st[i]]}<br>Närmaste simulerade flykt ${opt.pd[i]} m`).addTo(groups.spare);
  });
  if (st.plan === "A") {  // the model's new spots, as hints
    planStands(opt, "B", st.n).filter(s => s.kind === "new").forEach(s =>
      L.marker(ll(s.x, s.y), { icon: standIcon("mk-hint" + (outside(s.x, s.y) ? " out" : ""), "", 14, s.name, true) })
        .bindPopup(`<b>${esc(s.label)}</b><br>Välj "Modellens förslag" för hela den uppställningen.`).addTo(groups.hints));
  }
  man.forEach((s, i) => {
    // v11 (user 2026-12-11): a stand is a 20 m area - a phone GPS cannot place it more precisely
    L.circle(ll(s.x, s.y), { radius: M.stand_buffer_m, color: s.kind === "perm" ? "#1f5f3a" : "#e2571e", weight: 1.5,
      dashArray: "4 3", fillOpacity: 0.12, interactive: false }).addTo(layer);
    s.marker = L.marker(ll(s.x, s.y), { icon: s.kind === "perm" ? standIcon("mk-perm" + (s.out ? " out" : ""), i + 1, 30, s.label, false) : standIcon("mk-new" + (s.out ? " out" : ""), `<span>${i + 1}</span>`, 24, s.label, false), zIndexOffset: 1000 })
      .bindPopup(`<b>${i + 1}. ${standTitle(s)}</b><br>${s.out ? `<b class="warn">${s.out} – använd inte</b><br>` : ""}Stå inom ${M.stand_buffer_m} m från punkten (cirkeln)<br>Säkert skjutfält ${s.open} %<br>${s.walk} m att gå från parkering`).addTo(layer);
  });

  // coverage and list
  const idx = Math.min(st.n, 10) - 4, covA = opt.a_cov[idx], covB = opt.b_cov[idx];
  const medD = median(opt.pd.filter((d, i) => opt.st[i] === 0));
  $("covTxt").innerHTML = `<p class="sub" style="margin:10px 0 4px">Andel simulerade flykter som passerar inom ${M.shot_m} m från en skytt någonstans i passets ${M.stand_buffer_m} m-cirkel (alltså ${M.cover_m} m från punkten), synligt, i säker riktning och utan att korsa skyttens vittring:</p>
    <div class="row" style="justify-content:space-between"><span>Permanenta pass</span><b>${covA} %</b></div><div class="bar"><i style="width:${covA}%"></i></div>
    <div class="row" style="justify-content:space-between;margin-top:6px"><span>Modellens förslag</span><b>${covB} %</b></div><div class="bar b"><i style="width:${covB}%"></i></div>
    ${st.plan === "A" && opt.a.length === 0 ? `<p class="note warn">Inga av era permanenta pass går att använda i detta drev i denna vind. Välj "Modellens förslag" för pass här.</p>`
      : st.plan === "A" && opt.a.length < st.n ? `<p class="note">Bara ${opt.a.length} av era pass går att använda i detta drev i denna vind.</p>` : ""}
    <details class="sub" style="margin-top:8px"><summary style="font:600 15px Barlow,system-ui,sans-serif;min-height:40px">Om siffrorna</summary>
    <p style="margin:4px 0 0">${medD != null ? `Era användbara pass här ligger i median ${Math.round(medD)} m från närmaste simulerade flykt, och bara flykter inom ${M.cover_m} m räknas. ` : ""}Modellens förslag bedöms mot samma flykter som de valdes efter, så den siffran gynnar modellen. Varje simulerad flykt har sitt eget troliga beteende (se Om planen), så andelen är ett medel över flera sorters drev. Väg siffrorna mot er erfarenhet.</p></details>`;
  $("standList").innerHTML = man.length ? (nOut ? `<p class="note warn"><b>${nOut} av ${man.length} pass ligger utanför gränsen eller i ett undantag.</b> Använd dem inte.</p>` : "") + man.map((s, i) => `<div class="stand">
      <div class="num ${s.kind}"><span>${i + 1}</span></div>
      <div><b>${standTitle(s)}</b>${s.out ? `<div class="warn"><b>${s.out} – använd inte</b></div>` : s.kind === "perm" && edgeNote(s.x, s.y) ? `<div class="sub">${edgeNote(s.x, s.y)}</div>` : ""}
        <div class="sub">${s.walk} m från parkering · skjutfält ${s.open} %${s.dist != null ? ` · flykt ${s.dist} m bort` : ""}</div></div>
      <div style="text-align:right"><a href="${navW(s.lat, s.lon)}" target="_blank" rel="noopener">Navigera</a><br><button type="button" class="chip" data-show="${i}" style="min-height:38px">Visa</button></div>
    </div>`).join("") : `<p class="note">Inga av era pass går att använda i detta drev i denna vind. Välj ett annat drev eller Modellens förslag.</p>`;
  $("standList").querySelectorAll("[data-show]").forEach(b => b.onclick = () => { const s = man[+b.dataset.show]; showPlan(true); map.setView(ll(s.x, s.y), 17); s.marker.openPopup(); $("mapwrap").scrollIntoView({ behavior: "smooth" }); });
  $("permList").innerHTML = S.perm.map((p, i) => DUP[i] >= 0 ? "" : `<div><span class="dot" style="background:${opt.st[i] === 0 ? "#2f6b45" : (opt.st[i] === 1 || opt.st[i] === 6) ? "#b9bdb6" : "#c0392b"}"></span><b>${esc(label(p))}</b>${p.label ? ` <span class="sub">(${esc(p.name)})</span>` : ""} – ${outside(p.x, p.y) ? `<span class="warn">${outside(p.x, p.y)}</span>` : STATUS[opt.st[i]] + (edgeNote(p.x, p.y) ? ", " + edgeNote(p.x, p.y) : "")}</div>`).join("");
  document.querySelectorAll("[data-plan]").forEach(b => b.setAttribute("aria-pressed", b.dataset.plan === st.plan));
  $("nVal").textContent = st.n;
  st.current = { opt, man };
  renderGps();
}

function fit() {
  if (!st.current) return;
  const { opt, man } = st.current;
  map.invalidateSize();  // the map box may have changed size since Leaflet measured it
  map.fitBounds(L.latLngBounds(man.map(s => ll(s.x, s.y)).concat([ll(...opt.rel), ll(...opt.park)])).pad(0.2));
}

// ---------- GPS
// v4: returns true when the position is inside the map area. Outside it (e.g. at home), say how far
// away the hunting ground is instead of moving the map to an empty corner (maxBounds clamps setView).
function renderGps() {
  gpsLayer.clearLayers();
  if (!st.gps) return false;
  const { lat, lon, acc } = st.gps, old = gpsOld();
  if (!map.options.maxBounds.contains([lat, lon])) {
    const c = L.latLngBounds(M.overlay).getCenter();
    const km = map.distance([lat, lon], c) / 1000, kmTxt = km < 10 ? fmt1(km) : String(Math.round(km));
    const toArea = bearing((c.lng - lon) * Math.cos(lat * Math.PI / 180), c.lat - lat);
    $("gpsBtn").textContent = `Position: ${kmTxt} km bort`;
    gpsMsg(`GPS fungerar, men du är utanför kartan. Jaktmarken ligger ${kmTxt} km åt ${dirName(toArea)}. Din position visas när du är inom kartan.`);
    return false;
  }
  if (!old) gpsMsg(acc > 100 ? `Ungefärlig position (±${Math.round(acc)} m). Väntar på bättre GPS. Blir den inte bättre: tillåt exakt plats för webbläsaren.` : "");
  L.circle([lat, lon], { radius: acc, color: "#2f6fd6", weight: 1, fillOpacity: 0.1, interactive: false }).addTo(gpsLayer);
  L.marker([lat, lon], { icon: L.divIcon({ className: "", html: `<div class="gpsdot${old ? " old" : ""}"></div>`, iconSize: [24, 24], iconAnchor: [12, 12] }),
    zIndexOffset: 3000, interactive: false, keyboard: false }).addTo(gpsLayer);
  if (old) { $("gpsBtn").textContent = "Söker …"; gpsMsg(old); return true; }
  if (st.current && st.current.man.length) {
    const [x, y] = toLocal(lat, lon);
    const near = st.current.man.map((s, i) => ({ i, d: Math.hypot(s.x - x, s.y - y), b: bearing(s.x - x, s.y - y) })).sort((a, b) => a.d - b.d)[0];
    $("gpsBtn").textContent = `Pass ${near.i + 1}: ${Math.round(near.d)} m ${dirName(near.b)}`;
  } else $("gpsBtn").textContent = "Min position";
  return true;
}
let watch = null;
// v3: say why GPS fails right next to the button (v2 printed it at the bottom of the page)
const IOS = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
// v29: each browser on the iPhone has its own line under Platstjänster; Safari and (by reports) the home
// screen app share one. Safari also has a setting of its own (Inställningar > Appar > Safari > Plats) that can refuse without asking
const IOS_OTHER = /CriOS/.test(navigator.userAgent) ? "Chrome" : /FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|GSA\//.test(navigator.userAgent) ? "webbläsaren" : "";
const IOS_APP = IOS_OTHER || "Safari-webbplatser";
const GPS_SILENT = "Telefonen har inte svarat ännu.\n1. Kommer det upp en fråga om plats? Svara Tillåt.\n2. Kontrollera att "
  + (IOS ? `Platstjänster är på, och att ${IOS_APP} får använda plats (Inställningar → Integritet och säkerhet → Platstjänster).` : "Plats är på i telefonen.")
  + "\n3. Gå utomhus, det går snabbare där.";
const IOS_STEPS = ["Öppna Inställningar → Integritet och säkerhet → Platstjänster. Slå på.",
  `Välj ${IOS_APP} längre ner på samma sida. Tillåt när appen används och slå på Exakt platsinformation.`,
  ...(IOS_OTHER ? [] : ["Öppna Inställningar → Appar → Safari → Plats (äldre iPhone: Inställningar → Safari → Plats). Välj Fråga eller Tillåt, inte Neka."]),
  "Stäng appen helt, öppna den igen och svara Tillåt.",
  ...(navigator.standalone ? ["Hjälper det inte: öppna sidan i Safari i stället för från hemskärmen."] : [])];
const GPS_ERR = {
  1: IOS
    ? "Telefonen släpper inte fram din position.\n" + IOS_STEPS.map((s, i) => `${i + 1}. ${s}`).join("\n")
    : "Telefonen släpper inte fram din position.\n1. Slå på Plats i telefonen.\n2. Öppna Inställningar → Appar → webbläsaren → Behörigheter → Plats. Tillåt, med exakt plats.\n3. Öppna sidan i webbläsaren, tryck på symbolen vid adressen → Behörigheter → Plats → Tillåt.",
  2: "Ingen position just nu, försöker igen. Kontrollera att Plats är på i telefonen, och gå gärna utomhus.",
  3: "GPS har inte svarat ännu, försöker igen. Det går snabbare utomhus."
};
const gpsMsg = m => { $("gpsMsg").textContent = m || ""; $("gpsMsg").hidden = !m; };
$("gpsMsg").onclick = () => gpsMsg("");  // a tap closes the message
$("gpsBtn").onclick = () => {
  gpsMsg("");
  if (!window.isSecureContext) { gpsMsg("GPS fungerar bara när appen öppnas från webbadressen (https), inte som fil."); return; }
  if (!navigator.geolocation) { gpsMsg("Den här webbläsaren har ingen GPS-funktion."); return; }
  if (watch != null) { gpsOff(); return; }
  $("gpsBtn").classList.remove("blocked"); $("gpsBtn").classList.add("on"); $("gpsBtn").textContent = "Söker …";
  gpsFirst = true;
  gpsStart();
};
// v21: a temporary error (no signal, slow answer) no longer switches GPS off; only a refused permission does
let gpsFirst = true;
// v29: Safari says nothing when the positions stop coming (its timeout only covers the first one), so the age is
// checked here: after GPS_RETRY_MS the phone is asked again, after GPS_OLD_MS the position is shown as old
const GPS_RETRY_MS = 60000, GPS_OLD_MS = 75000;
let gpsT0 = 0;  // when the phone was last asked
const gpsAge = () => st.gps ? Date.now() - st.gpsT : Infinity;
const gpsOld = () => st.gps && gpsAge() > GPS_OLD_MS ? `Din senaste position är ${Math.max(1, Math.floor(gpsAge() / 60000))} min gammal. Söker igen …` : "";
function gpsOff() {
  navigator.geolocation.clearWatch(watch); watch = null; st.gps = null;
  $("gpsBtn").textContent = "Min position"; $("gpsBtn").classList.remove("on"); renderGps();
}
function gpsFix(p) {
  st.gps = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }; st.gpsT = Date.now();  // v14: fix age
  const inside = renderGps();
  // v4: centre the map the first time the position is inside the map (also later, after driving there)
  if (gpsFirst && inside) { map.setView([st.gps.lat, st.gps.lon], Math.max(map.getZoom(), 16)); gpsFirst = false; }
}
// v24: say it plainly when the phone refuses the position; also when the app is opened, before anyone needs it
function gpsBlocked(on) {
  $("gpsBtn").classList.toggle("blocked", on);
  if (watch == null) $("gpsBtn").textContent = on ? "Position avstängd" : "Min position";
  gpsMsg(on ? GPS_ERR[1] : "");
}
if (navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: "geolocation" }).then(p => {
  if (p.state === "denied") gpsBlocked(true);
  p.onchange = () => { if (p.state === "denied") gpsBlocked(true); else if ($("gpsBtn").classList.contains("blocked")) gpsBlocked(false); };
}).catch(() => {});  // older phones cannot be asked; they are told when they tap the button
function gpsNoAnswer(why) {  // with an old position on the map: say how old it is first
  renderGps();
  $("gpsBtn").textContent = "Söker …"; gpsMsg([gpsOld(), why].filter(Boolean).join("\n"));
}
function gpsStart() {
  const t0 = gpsT0 = Date.now();
  const id = watch = navigator.geolocation.watchPosition(p => { if (watch === id) gpsFix(p); }, e => {
    if (watch !== id) return;
    if (e.code === 1) { gpsOff(); gpsBlocked(true); return; }
    if (gpsAge() > GPS_RETRY_MS) gpsNoAnswer(GPS_ERR[e.code] || "GPS: " + e.message);
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
  setTimeout(() => { if (watch === id && !(st.gps && st.gpsT >= t0) && gpsAge() > GPS_OLD_MS && ($("gpsMsg").hidden || gpsOld())) gpsNoAnswer(GPS_SILENT); }, 12000);  // some phones never answer
  // a rough position (mobile masts, wifi) comes quickly; used only until the GPS answers
  navigator.geolocation.getCurrentPosition(p => { if (watch === id && gpsAge() > GPS_RETRY_MS) gpsFix(p); }, () => {}, { enableHighAccuracy: false, maximumAge: 60000, timeout: 20000 });
}
// phones may stop the GPS while the screen is off: start it again when the app is back
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && watch != null) { gpsRestart(); if (gpsOld()) renderGps(); } });
function gpsRestart() { navigator.geolocation.clearWatch(watch); gpsStart(); }
setInterval(() => {
  if (watch == null || !st.gps || document.visibilityState !== "visible" || gpsAge() <= GPS_RETRY_MS) return;
  if (Date.now() - gpsT0 > GPS_RETRY_MS) gpsRestart();
  else if (gpsOld() && $("gpsBtn").textContent !== "Söker …") renderGps();
}, 5000);

// ---------- v14: saved positions and roe deer sightings (user 2026-12-13). Stored on this phone only;
// export as GPX (Garmin BaseCamp, QGIS) or CSV (with SWEREF 99 TM coordinates) to keep or share them.
const NOTE_KEY = "jaktplan.notes.v1", NOTE_MAX = 80;
const COMPASS8 = ["N", "NO", "O", "SO", "S", "SV", "V", "NV"];
let notes = (() => { try { return JSON.parse(localStorage.getItem(NOTE_KEY) || "[]"); } catch (e) { return []; } })();
const saveNotes = () => { try { localStorage.setItem(NOTE_KEY, JSON.stringify(notes)); } catch (e) { obsMsg("Kunde inte spara i telefonen: " + e.message); } };
const obsMsg = m => { $("obsMsg").textContent = m || ""; };
const sweref = (lat, lon) => { const [x, y] = toLocal(lat, lon); return [Math.round(M.origin[0] + x), Math.round(M.origin[1] + y)]; };
const stamp = t => new Date(t).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });

// A short name for a saved item: shown on the map, in the list and as the GPX waypoint name
// (a Garmin handheld shows only the first characters of a waypoint name).
// Sighting: count and direction first (what matters at a glance), then day and time so a Garmin list keeps
// them apart. Position: the note if there is one (cut to 14 characters), else "Pos" with day and time.
function noteName(o) {
  const d = new Date(o.t), when = `${d.getDate()}/${d.getMonth() + 1} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (o.kind === "obs") return `${o.n} rådjur${o.dir != null ? " " + COMPASS8[Math.round(o.dir / 45) % 8] : ""} ${when}`;
  return o.note ? o.note.slice(0, 14) : `Pos ${when}`;
}

// one GPS fix: the running "Min position" fix if it is recent, else ask the phone once
// onWait is called with a text if the phone has not answered: a permission question left open never times out
function getFix(onWait) {
  return new Promise((ok, fail) => {
    if (st.gps && st.gpsT && Date.now() - st.gpsT < 30000) return ok({ ...st.gps });
    if (!window.isSecureContext || !navigator.geolocation) return fail(new Error("GPS fungerar bara när appen öppnas från webbadressen (https)."));
    const wait = setTimeout(() => onWait(GPS_SILENT), 12000);
    navigator.geolocation.getCurrentPosition(p => { clearTimeout(wait); ok({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }); },
      e => { clearTimeout(wait); fail(new Error(e.code === 1 ? GPS_ERR[1] : "Telefonen hittade ingen position. Gå utomhus och tryck på Min position (GPS) igen, eller välj Tryck på kartan.")); }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  });
}
function renderNotes() {
  groups.notes.clearLayers();
  for (const o of notes) {
    const pos = [o.lat, o.lon];
    if (o.kind === "obs" && o.dir != null) {  // a short arrow the way the deer went
      const [x, y] = toLocal(o.lat, o.lon), a = o.dir * Math.PI / 180;
      L.polyline([pos, ll(x + 60 * Math.sin(a), y + 60 * Math.cos(a))], { color: "#8a4b14", weight: 3, opacity: 0.9, interactive: false }).addTo(groups.notes);
    }
    const ic = o.kind === "obs" ? standIcon("mk-obs", o.n || "", 26, noteName(o), true) : standIcon("mk-pos", "", 18, noteName(o), true);
    L.marker(pos, { icon: ic, zIndexOffset: 800 }).bindPopup(`<b>${esc(noteName(o))}</b><br>${esc(stamp(o.t))}` +
      (o.kind === "obs" ? `<br>${o.n} rådjur${o.dir != null ? `, gick mot ${COMPASS8[Math.round(o.dir / 45) % 8]}` : ""}` : "") +
      (o.note ? `<br>${esc(o.note)}` : "") + `<br><span class="sub">${o.src === "gps" && o.acc != null ? `GPS ±${Math.round(o.acc)} m` : o.src === "fil" ? "importerad från GPX" : "satt på kartan"}</span>`).addTo(groups.notes);
  }
  const list = [...notes].sort((a, b) => b.t - a.t);
  $("obsList").innerHTML = list.length ? list.map(o => `<div class="obsitem"><div><b>${esc(noteName(o))}</b>${o.kind === "pos" && o.note ? ` <span class="sub">${esc(stamp(o.t))}</span>` : ""}
      ${o.note ? `<div class="sub">${esc(o.note)}</div>` : ""}</div>
      <div><button type="button" class="chip" data-nshow="${o.id}">Visa</button> <button type="button" class="chip" data-ndel="${o.id}">Ta bort</button></div></div>`).join("")
    : `<p class="sub">Inget sparat ännu. Det du sparar finns bara i den här telefonen tills du exporterar det. En exporterad fil kan du importera nedan.</p>`;
  $("obsList").querySelectorAll("[data-nshow]").forEach(b => b.onclick = () => { const o = notes.find(n => n.id === +b.dataset.nshow); map.setView([o.lat, o.lon], 17); $("mapwrap").scrollIntoView({ behavior: "smooth" }); });
  $("obsList").querySelectorAll("[data-ndel]").forEach(b => b.onclick = () => {
    const o = notes.find(n => n.id === +b.dataset.ndel);
    if (!confirm(`Ta bort ${noteName(o)} (${stamp(o.t)})? Det går inte att ångra.`)) return;
    notes = notes.filter(n => n.id !== o.id); saveNotes(); renderNotes();
  });
  $("obsExport").innerHTML = notes.length ? `<button type="button" class="chip" id="gpxBtn">Exportera GPX</button><button type="button" class="chip" id="csvBtn">Exportera CSV</button>` : "";
  if (notes.length) { $("gpxBtn").onclick = () => download("gpx"); $("csvBtn").onclick = () => download("csv"); }
  // v15: items carry x = true once they have been in an export (or came from an imported file)
  const unexp = notes.filter(o => !o.x).length;
  $("obsUnexp").textContent = !notes.length ? "" : unexp
    ? `${unexp} av ${notes.length} är inte exporterade än. Exportera för att ha dem kvar om telefonen byts eller rensas.`
    : `Allt är exporterat (${notes.length}).`;
}
// the form for a new item; `kind` is "pos" or "obs"
function openForm(kind) {
  obsMsg("");
  const f = { kind, n: 1, dir: null, place: null };
  const now = new Date(), hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  $("obsForm").innerHTML = `<div class="obsform">
    <b>${kind === "obs" ? "Ny observation" : "Spara position"}</b>
    <div class="seg"><button type="button" class="chip" data-place="gps">Min position (GPS)</button><button type="button" class="chip" data-place="map">Tryck på kartan</button></div>
    <div class="sub" id="placeTxt">Välj plats.</div>
    ${kind === "obs" ? `<div class="row"><span>Antal</span><div class="stepper"><button type="button" id="cMinus" aria-label="Färre">−</button><span class="big" id="cVal">1</span><button type="button" id="cPlus" aria-label="Fler">+</button></div></div>
    <div class="sub">Gick mot (valfritt):</div><div class="compass">${COMPASS8.map((d, i) => `<button type="button" data-od="${i}" aria-pressed="false">${d}</button>`).join("")}</div>` : ""}
    <label class="sub">Klockan <input type="time" id="oTime" value="${hhmm}" class="dog" style="width:7em"></label>
    <input type="text" id="oNote" maxlength="${NOTE_MAX}" placeholder="${kind === "obs" ? "Anteckning, t.ex. get och kid, låg i granen" : "Namn eller anteckning"}" autocomplete="off">
    <div class="row"><button type="button" class="chip" id="oSave" aria-pressed="true" disabled>Spara</button><button type="button" class="chip" id="oCancel">Avbryt</button></div></div>`;
  const setPlace = p => { f.place = p; $("oSave").disabled = false;
    $("placeTxt").textContent = p.src === "gps" ? `GPS-position, noggrannhet ±${Math.round(p.acc)} m.` : "Plats satt på kartan."; };
  $("obsForm").querySelector('[data-place="gps"]').onclick = async () => {
    const ask = f.ask = {}, mine = () => f.ask === ask;  // v29: a late answer must not replace a place chosen on the map
    $("placeTxt").textContent = "Söker GPS …";
    try { const p = await getFix(m => { if (mine()) $("placeTxt").textContent = m; }); if (mine()) setPlace({ ...p, src: "gps" }); }
    catch (e) { if (mine()) $("placeTxt").textContent = e.message; }
  };
  $("obsForm").querySelector('[data-place="map"]').onclick = () => {
    f.ask = null; $("placeTxt").textContent = "Tryck på kartan där det var.";
    $("app").classList.add("picking"); $("mapwrap").scrollIntoView({ behavior: "smooth" });
    st.pickCb = latlng => { setPlace({ lat: latlng.lat, lon: latlng.lng, acc: null, src: "karta" }); $("obsCard").scrollIntoView({ behavior: "smooth" }); };
  };
  if (kind === "obs") {
    $("cMinus").onclick = () => { f.n = Math.max(1, f.n - 1); $("cVal").textContent = f.n; };
    $("cPlus").onclick = () => { f.n = Math.min(20, f.n + 1); $("cVal").textContent = f.n; };
    $("obsForm").querySelectorAll("[data-od]").forEach(b => b.onclick = () => {
      const d = +b.dataset.od * 45; f.dir = f.dir === d ? null : d;  // tap again to clear
      $("obsForm").querySelectorAll("[data-od]").forEach(c => c.setAttribute("aria-pressed", f.dir === +c.dataset.od * 45));
    });
  }
  const close = () => { f.ask = null; $("obsForm").innerHTML = ""; st.pickCb = null; $("app").classList.remove("picking"); };
  $("oCancel").onclick = close;
  $("oSave").onclick = () => {
    const [hh, mm] = ($("oTime").value || hhmm).split(":").map(Number), t = new Date(); t.setHours(hh, mm, 0, 0);
    const o = { id: Date.now(), kind, t: t.getTime(), lat: f.place.lat, lon: f.place.lon, acc: f.place.acc, src: f.place.src,
                note: $("oNote").value.trim().slice(0, NOTE_MAX) };
    if (kind === "obs") { o.n = f.n; o.dir = f.dir; }
    notes.push(o); saveNotes(); close(); renderNotes();
    if (!st.layers.notes) { st.layers.notes = true; save(); applyLayers(); }
    obsMsg(`Sparat: ${noteName(o)}.`);
  };
}
// export: GPX waypoints, or CSV with lat/lon and SWEREF 99 TM (EPSG:3006) coordinates
const xmlEsc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));
const csvCell = v => v == null ? "" : /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
function download(fmt) {
  const list = [...notes].sort((a, b) => a.t - b.t);
  let text, type;
  if (fmt === "gpx") {
    text = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Jaktplan" xmlns="http://www.topografix.com/GPX/1/1">\n` +
      list.map(o => `<wpt lat="${o.lat.toFixed(6)}" lon="${o.lon.toFixed(6)}"><time>${new Date(o.t).toISOString()}</time><name>${xmlEsc(noteName(o))}</name>` +
        `<desc>${xmlEsc([o.kind === "obs" ? `${o.n} rådjur${o.dir != null ? " mot " + COMPASS8[Math.round(o.dir / 45) % 8] : ""}` : "Position", o.note].filter(Boolean).join(". "))}</desc>` +
        `<type>${o.kind === "obs" ? "Observation" : "Position"}</type></wpt>`).join("\n") + `\n</gpx>\n`;
    type = "application/gpx+xml";
  } else {
    const head = ["typ", "tid", "lat", "lon", "x_sweref99tm", "y_sweref99tm", "noggrannhet_m", "kalla", "antal", "riktning_grader", "namn", "anteckning"];
    text = "﻿" + [head.join(";")].concat(list.map(o => { const [x, y] = sweref(o.lat, o.lon);
      return [o.kind === "obs" ? "observation" : "position", stamp(o.t) /* local phone time */, o.lat.toFixed(6), o.lon.toFixed(6), x, y,
              o.acc != null ? Math.round(o.acc) : "", o.src, o.n, o.dir, noteName(o), o.note].map(csvCell).join(";"); })).join("\r\n") + "\r\n";
    type = "text/csv";
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = `jaktplan_${dateKey(new Date())}.${fmt}`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  notes.forEach(o => { o.x = true; }); saveNotes(); renderNotes();  // v15: counts as exported from now on
  obsMsg(`Exporterade ${list.length} punkter som ${fmt.toUpperCase()}.`);
}

// ---------- v15: import a GPX or CSV that this app exported (or any GPX waypoints). An item already in the
// list (same kind, same minute, same place to about 1 m) is skipped, so importing the same file twice adds nothing.
const noteKey = o => `${o.kind}|${Math.round(o.t / 60000)}|${o.lat.toFixed(5)}|${o.lon.toFixed(5)}`;
const dirFromText = s => { const i = COMPASS8.indexOf(s); return i < 0 ? null : i * 45; };
function parseCsv(text) {  // ";" between cells, "..." around cells that hold ; or ", with "" for a quote inside
  const rows = [[]]; let cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ";") { rows[rows.length - 1].push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; rows[rows.length - 1].push(cell); cell = ""; rows.push([]); }
    else cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows.filter(r => r.some(v => v.trim() !== ""));
}
function itemsFromCsv(text) {
  const rows = parseCsv(text.replace(/^﻿/, "")), head = (rows.shift() || []).map(h => h.trim().toLowerCase());
  const col = n => head.indexOf(n);
  if (col("lat") < 0 || col("lon") < 0) throw new Error("CSV-filen saknar kolumnerna lat och lon.");
  const num = s => parseFloat(String(s).replace(",", "."));
  return rows.map(r => {
    const get = n => col(n) < 0 ? "" : (r[col(n)] || "").trim();
    const m = get("tid").match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);  // local phone time, as exported
    const acc = get("noggrannhet_m") === "" ? null : num(get("noggrannhet_m"));
    const o = { kind: get("typ") === "observation" ? "obs" : "pos", t: m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime() : NaN,
                lat: num(get("lat")), lon: num(get("lon")), acc, src: get("kalla") === "gps" && acc != null ? "gps" : get("kalla") === "fil" ? "fil" : "karta",
                note: get("anteckning").slice(0, NOTE_MAX) };
    if (o.kind === "obs") { o.n = Math.min(20, Math.max(1, parseInt(get("antal"), 10) || 1)); o.dir = get("riktning_grader") === "" ? null : num(get("riktning_grader")); }
    return o;
  });
}
function itemsFromGpx(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("GPX-filen gick inte att läsa.");
  return [...doc.getElementsByTagName("wpt")].map(w => {
    const tx = n => ((w.getElementsByTagName(n)[0] || {}).textContent || "").trim();
    const desc = tx("desc"), obs = tx("type") === "Observation", t = Date.parse(tx("time"));
    // a waypoint without a time (some handhelds) gets the time of the import
    const o = { kind: obs ? "obs" : "pos", t: isFinite(t) ? t : Math.floor(Date.now() / 60000) * 60000,
                lat: parseFloat(w.getAttribute("lat")), lon: parseFloat(w.getAttribute("lon")), acc: null, src: "fil" };
    if (obs) {  // desc as written by download(): "3 rådjur mot NO. note"
      const m = desc.match(/^(\d+) rådjur(?: mot (N|NO|O|SO|S|SV|V|NV))?(?:\. ([\s\S]*))?$/);
      o.n = m ? Math.min(20, +m[1]) : 1; o.dir = m && m[2] ? dirFromText(m[2]) : null; o.note = m ? m[3] || "" : desc;
    } else o.note = /^Position(\. |$)/.test(desc) ? desc.replace(/^Position(\. )?/, "") : desc || tx("name");
    o.note = o.note.slice(0, NOTE_MAX);
    return o;
  });
}
$("impBtn").onclick = () => { $("impFile").value = ""; $("impFile").click(); };
$("impFile").onchange = async () => {
  const file = $("impFile").files[0];
  if (!file) return;
  try {
    const text = await file.text(), isGpx = /\.gpx$/i.test(file.name) || /<gpx[\s>]/.test(text.slice(0, 2000));
    const items = isGpx ? itemsFromGpx(text) : itemsFromCsv(text);
    const have = new Set(notes.map(noteKey));
    let added = 0, dup = 0, bad = 0;
    const id0 = Date.now() * 1000;  // ids far above the Date.now() ids of items saved by hand
    for (const o of items) {
      if (!isFinite(o.lat) || !isFinite(o.lon) || !isFinite(o.t) || Math.abs(o.lat) > 90 || Math.abs(o.lon) > 180) { bad++; continue; }
      const k = noteKey(o);
      if (have.has(k)) { dup++; continue; }
      have.add(k); notes.push({ id: id0 + added, ...o, x: true }); added++;
    }
    if (added) { saveNotes(); if (!st.layers.notes) { st.layers.notes = true; save(); applyLayers(); } }
    renderNotes();
    obsMsg(`Importerade ${added} från ${file.name}` + (dup ? `, ${dup} fanns redan` : "") + (bad ? `, ${bad} rader gick inte att läsa` : "") + ".");
  } catch (e) { obsMsg("Importen misslyckades: " + e.message); }
};
$("posBtn").onclick = () => openForm("pos");
$("obsBtn").onclick = () => openForm("obs");
renderNotes();

// v3: fetch a new forecast when the app is opened again and the last one is over an hour old
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible") return;
  if (st.fcLoaded && Date.now() - st.fcLoaded < 3600e3) return;
  await loadForecast();
  if (st.src === "obs") await loadObs();
  renderAll();
});
$("fitBtn").onclick = fit;
window.addEventListener("resize", () => map.invalidateSize());
// v21: the header can grow (long wind text), so the map height follows it
const headEl = document.querySelector("header");
const setHead = () => document.documentElement.style.setProperty("--hh", headEl.offsetHeight + "px");
setHead();
if (window.ResizeObserver) { new ResizeObserver(setHead).observe(headEl); new ResizeObserver(() => map.invalidateSize()).observe($("mapwrap")); }
map.invalidateSize();
$("downBtn").onclick = () => document.querySelector(".cards").scrollIntoView({ behavior: "smooth" });
headEl.querySelector("h1").onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });
$("baseBtn").onclick = () => setBase(nextBase());

// ---------- controls
document.querySelectorAll("[data-src]").forEach(b => b.onclick = async () => {
  st.src = b.dataset.src;
  if (st.src === "obs") { $("srcBody").innerHTML = '<p class="sub">Hämtar …</p>'; await loadObs(); }
  renderAll(); fit();
});
document.querySelectorAll("[data-plan]").forEach(b => b.onclick = () => { st.plan = b.dataset.plan; save(); renderAll(); });
$("nMinus").onclick = () => { st.n = Math.max(4, st.n - 1); save(); renderAll(); };
$("nPlus").onclick = () => { st.n = Math.min(10, st.n + 1); save(); renderAll(); };

// v6: model v4 - a mix of behaviours, literature first; numbers come from the data (meta)
const pct = v => Math.round(100 * v) + " %";
const km = m => (m / 1000).toFixed(1).replace(".", ",") + " km";
const reach = [...M.dog_reach].sort((a, b) => a[1] - b[1]);
$("about").innerHTML = `<p>Planen bygger på terräng och vegetationshöjd från laserdata (skannad 2018-2023), marktäcke (NMD 2023) och SMHI:s väder.
  Hunden släpps nära en parkering (högst ${M.release_walk_max} m att gå, det tar annars för lång tid innan drevet kommer igång)
  och söker mot vinden. ${M.parking_source === "user" ? "Parkeringarna är era egna markerade platser." : "Parkeringen läggs vid en korsning eller ett vägslut på landsväg eller småväg, aldrig på bostadsgator eller vid hus; gångvägen mäts i terrängen därifrån. Lagret Möjliga parkeringar visar alla platser. Egna, riktiga parkeringsplatser kan läggas in senare och används då i stället."}</p>
  <p>Gränsen och undantagen kommer från era papperskartor (december 2026), inritade för hand och lagda mot fastighetsgränserna.
  De är inte juridiskt bindande. Pass och släpp läggs bara på den egna marken, och ett rådjur utanför gränsen räknas inte som
  skjutbart. Rådjuren själva kan ligga och springa utanför. Permanenta pass upp till ${EDGE_M} m utanför linjen är kvar, eftersom
  det är inom felet för GPS och karta; kontrollera dem på plats.</p>
  <p>Rådjurens beteende bygger i första hand på forskning, inte på våra få hundspår. Varje simulerad flykt får egna värden, så passen
  väljs för att fungera för flera troliga beteenden, inte för ett enda:</p>
  <ul style="padding-left:18px;margin:6px 0">
  <li>Hunden hittar rådjuret inom ${reach[0][1]} m i ${pct(reach[0][0])} av flykterna och upp till ${km(reach[reach.length - 1][1])} bort i resten
    (mörkare och ljusare blått på kartan). Det finns inga publicerade siffror för detta, så fördelningen är ett antagande;
    Charlie arbetade nära på ett av tre spårade drev och långt ut på två. I svag vind kan hunden söka åt alla håll: den 12 december
    gick Charlie mest med vinden.</li>
  <li>Rådjuret springer ${M.flight_bands[0][1]}–${M.flight_bands[0][2]} m i ${pct(M.flight_bands[0][0])} av flykterna och
    ${M.flight_bands[1][1]}–${M.flight_bands[1][2]} m i resten, och buktar sedan tillbaka till inom ${M.return_radius_m} m från där det
    stöttes (Charlies slingor slutade i median 150–360 m från där de började, på tre spårade drev). Längderna är antaganden. De stämmer med
    Grimsöstudien (27 rådjur, 160 drev, enligt Jägareförbundets sammanfattning): dreven höll sig inom ungefär 60 ha och rådjuren
    slutade ungefär 450 m från mitten av sitt hemområde.</li>
  <li>Rådjuren ligger gärna under hög skog, helst barrskog. I en norsk studie låg vinterbäddarna under tätare krontak än
    slumpade punkter (median 48 % mot 21 %), och 77 av 113 bäddar låg under barrträd (Mysterud &amp; Østbye 1995); vilande rådjur
    valde också högt krontak i en tysk studie (Ewald m.fl. 2014). Därför väger hög skog alltid in, mer när det är kallt eller blåsigt,
    och lövskog utan löv väger hälften. Vikterna är antaganden.</li>
  <li>Höjder väger ${1 + M.hill_gain[0]}–${(1 + M.hill_gain[1]).toFixed(1).replace(".", ",")} gånger mer: i samma norska studie låg 64 av 118 bäddplatser på små
    toppar (median 10 m höga) mot 13 av 118 slumpade punkter. Det är en studie i en dal, så spannet hålls brett.</li>
  <li>På dagen använder rådjur öppna fält mest långt från vägar och hus (Bonnot m.fl. 2013), så fält inom
    ${M.open_near_human_m} m från väg eller hus väger mindre.</li>
  <li>Under drev söker de sig ofta nära hus och trädgårdar (Ruco &amp; Marucco 2025). Trädgårdar (inom ${M.garden_m} m från hus) är rosa
    på kartan: där läggs inga pass och ett rådjur där räknas inte som skjutbart.</li>
  </ul>
  <p>Inga pass ligger mer än ${M.max_behind_m} m bakom släpplinjen, alltså linjen genom släppet tvärs hundens sökriktning (den streckade blå linjen genom stjärnan; hunden söker mot vinden). Pass framför rådjuren hamnar lätt i vittringen, så de flesta passen blir stående på sidorna av drevet. Era permanenta pass som ligger längre bakom används inte i det drevet. I svag vind finns ingen släpplinje, eftersom hunden kan söka åt alla håll.</p>
  <p>Ett pass är ett område med ${M.stand_buffer_m} m radie (cirkeln på kartan), eftersom en mobil-GPS inte kan placera det noggrannare. Modellen räknar med ${M.shot_m} m skjutavstånd från var som helst i cirkeln, alltså ${M.cover_m} m från punkten; i verkligheten skjuter ni aldrig längre än 20 m, resten är marginal för GPS-felet. Passen väljs så att de täcker olika flyktvägar, minst ${M.min_spacing_m} m isär, utan skjutriktning mot grannar inom ${M.danger_m} m (skottfarlig zon plus ${2 * M.stand_buffer_m} m för att båda kan stå upp till ${M.stand_buffer_m} m fel), ±${M.neighbour_closed_deg}° åt grannens håll,
  och med minst 180° fritt från synliga hus.</p>
  <p>Tryck "Redan jagat" på drevet ni har jagat, gärna med den vind ni hade vald (det går även på kvällen). Skriv hundens namn i fältet Hund, så sparas det med markeringen. Marken där flykterna gick räknas då som störd. Ett drev delar mark med ett jagat
  drev efter hur nära dess flykter går: fullt inom ${CORE_M} m, avtagande till inget vid ${REACH_M} m (ungefär ett hemområde, enligt
  Grimsöstudien). Samma dag väljs inget drev som delar minst ${Math.round(100 * DISTURB_SHARE)} % (strukna knappar). Från tidigare dagar
  klingar störningen av till inget på ${FADE_DAYS} dagar; drev som fortfarande delar mark undviks, utom när det drevet ändå är det bästa
  i vinden. Gränsen ${Math.round(100 * DISTURB_SHARE)} % och den raka avklingningen är antaganden. En vecka är en övre gräns: rådjur som drivits
  in i nät var tillbaka nära sitt hemområde efter 7,4 dygn i snitt (Morellet m.fl. 2009), och i Grimsö var get och kid
  tillsammans igen inom ett dygn efter drev med hund. Hos kronhinder tog det i median 34 timmar innan de kom tillbaka till det
  drivna området, mot 17 timmar utan jakt (Chassagneux m.fl. 2020). Appen visar också hur många gånger marken har drivits sedan
  1 oktober: rådjur i jagade områden rör sig mindre och är mindre aktiva på dagen (Picardi m.fl. 2019; Bonnot m.fl. 2020). Markeringarna sparas bara i denna telefon.</p>
  <p>Positioner och observationer sparas bara i den här telefonen. Exportera dem som GPX (Garmin BaseCamp, QGIS) eller CSV
  (med SWEREF 99 TM-koordinater) för att spara dem eller dela dem med laget. Exporterade observationer kan senare användas för att
  kontrollera modellen. Varje export är en ny fil med allt som är sparat. En exporterad fil kan importeras igen, till exempel
  i en ny telefon eller från någon annan i laget; det som redan finns i listan hoppas över.</p>
  <p>Vittringskonen följer hur vinden sprider lukt (EPA:s tabell för vindens vridning, Hanna/Seinfelds spridningsformler). Att den
  är 150 m vid 3 m/s är ett antagande.</p>
  <p>Prognosens vindriktning skilde sig 20–52° från uppmätt vind när den kontrollerades 7 december. Känn efter vinden på plats och byt till Manuell vid behov.</p>
  <p>Charlies GPS-spår används bara som kontroll. Den 21/11 höll sig hunden nära (median 239 m från släppet) och den 5/12 gick
  drevet 1–1,6 km bort, så båda hundbeteendena förekommer. Med blandningen ligger 82 % av hundens väg 5/12 inom 50 m från en
  simulerad flykt (första versionen 22 %, en version 92 % när den var anpassad efter just det spåret). 21/11 ligger flykterna längre ut
  än hundens drev (median 559 m från släppet mot hundens 239 m), och draget med vind från markens kant kan modellen fortfarande inte planera.
  Hunden byter ofta till ett annat rådjur utom hörhåll (Grimsö), så ett långt hundspår kan vara flera rådjur.
  Fler spår avgör hur blandningen ska vägas. Säkerheten avgör ni alltid själva på plats.</p>
  <p>Koordinatkontroll i telefonen: största avvikelse ${selfTest.toFixed(2)} m mot pyproj. App v40. Data byggd ${esc(BUILT)}. Planerna är räknade med modell v16: ${S.perm.length} pass från QGIS och appen${M.parking_source === "user" ? ` och era ${S.parking.length} egna parkeringar${S.parking.some(p => p.release === false) ? ` (hunden släpps inte från ${S.parking.filter(p => p.release === false).length} av dem)` : ""}` : ""}.${G ? ` Kartlager (såtar, vägar, saltstenar, torn, gryt${G.parkering ? ", parkeringar, kraftledning" : ""}) från QGIS {{map_date}}. ${G.parkering && M.parking_source === "user" ? "Av dem används bara parkeringarna i modellen." : "De används inte i modellen."} Såtarnas gränser är ungefärliga.` : ""}</p>`;

(async () => {
  await loadForecast();
  if (!st.fc) st.src = "manual";
  renderAll(); fit();
})();
}
