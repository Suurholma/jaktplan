// Invented data in the same shape as the decrypted data in index.html. Nothing here comes from the real ground:
// the "ground" is a 3 x 3 km square in the sea at latitude 1, longitude 1, and every name starts with "Test".
// The data is made when the tests run and is never written to a file.

export const DIRECTIONS = 16, STRENGTHS = 3, TEMPERATURES = 2, DRIVES = 4;

const SIZE = 3000, M_PER_DEG = 111320, LAT0 = 1, LON0 = 1, RAYS = 36;
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const toLatLon = (x, y) => [LAT0 + y / M_PER_DEG, LON0 + x / M_PER_DEG];
/** Metres between two [lat, lon] points on the invented ground. */
export const metresBetween = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * M_PER_DEG;

const place = (x, y) => { const [lat, lon] = toLatLon(x, y); return { x, y, lat, lon }; };
const openView = i => Array.from({ length: RAYS }, (_, r) => (r + i) % 9 === 0 ? -1 : 60);  // -1 = towards a house
const stand = (name, x, y, i) => ({ name, ...(i % 3 ? {} : { label: `Testpasset ${name}` }), ...place(x, y), vis: openView(i), walk: 200 + 10 * i });

// Stands 0-15 are a grid 400 m apart. Stands 16-18 are second points for stands 0, 5 and 10, less than 50 m away.
const GRID = 16;
const SECOND_POINTS = [[0, 20, 10], [5, -30, 25], [10, 0, 48]];  // [kept stand, metres east, metres north]
function permanentStands() {
  const list = Array.from({ length: GRID }, (_, i) => stand(`Test${i + 1}`, 700 + 400 * (i % 4), 700 + 400 * Math.floor(i / 4), i));
  SECOND_POINTS.forEach(([kept, dx, dy], k) => list.push(stand(`Test${kept + 1}b`, list[kept].x + dx, list[kept].y + dy, GRID + k)));
  return list;
}

// The hunting team's own parking as the plans have it: [metres east, metres north, the dog can be released from it].
// The first two are also in the map data, the first one 13 m away; the last two are only in the plans.
const OWN_PARKING = [[712, 705, true], [2200, 1500, false], [1250, 1100, true], [2000, 600, false]];

/** The walk from car to release point, in metres. Each drive has its own, so a test can tell which drive is shown. */
export const walkOf = (d, wc, tc, drive) => 100 + ((d * STRENGTHS + wc) * TEMPERATURES + tc) * DRIVES + drive;

function drive(perm, d, wc, tc, n) {
  const variant = (d + wc + tc + n) % 4, k = d % SECOND_POINTS.length;
  const kept = SECOND_POINTS[k][0], second = GRID + k;
  const status = perm.map((_, i) => i % 7 === 6 ? 1 : 0);
  const others = Array.from({ length: GRID }, (_, i) => (i * 5 + d) % GRID).filter(i => i !== kept && status[i] === 0);
  let a;
  if (variant === 0) { status[kept] = 5; status[second] = 0; a = [second, ...others.slice(0, 9)]; }  // only the second point is usable
  else if (variant === 1) { status[kept] = status[second] = 0; a = [others[0], second, ...others.slice(1, 9)]; }  // both usable
  else if (variant === 2) { status[kept] = status[second] = 0; a = [kept, ...others.slice(0, 9)]; }
  else a = d % 2 ? others.slice(0, 3) : [];  // fewer stands than hunters, or none
  const own = i => { const { x, y, lat, lon, vis, walk } = perm[i]; return { p: i, x, y, lat, lon, vis, walk }; };
  // the model's own spots lie between the grid points, 283 m from the nearest stand
  const spot = i => ({ p: -1, ...place(900 + 400 * (i % 3), 900 + 400 * Math.floor(i / 3)), vis: openView(i), walk: 300 + i });
  const b = [variant < 2 ? own(second) : own(kept), spot(0), own(others[1]), spot(4), spot(8), own(others[2]), spot(2), spot(6), own(others[3]), spot(1)];
  const rel = [1300 + 20 * n, 1300 + 10 * d], park = [1250, 1100 + 50 * n];
  const cover = start => Array.from({ length: 7 }, (_, i) => start + 5 * i);
  return { kind: n < DRIVES - 1 ? "permanent" : "model", a, b, st: status, pd: perm.map((_, i) => 15 + 10 * i), a_cov: cover(20 + n), b_cov: cover(40 + n),
           fl: [[...rel, 1500, 1600 + 20 * n, 1900, 1500], [...rel, 1100, 1000, 800 + 50 * n, 900]],
           rel, park, rel_ll: toLatLon(...rel), park_ll: toLatLon(...park), walk: walkOf(d, wc, tc, n) };
}

/** Returns { plan, map }: the contents of the two encrypted blocks, d-enc and d-mapenc. */
export function makeTestData() {
  const perm = permanentStands(), span = SIZE / M_PER_DEG;
  const square = (lo, hi) => [[lo, lo], [hi, lo], [hi, hi], [lo, hi], [lo, lo]];
  const meta = {
    size: [SIZE, SIZE], origin: [1000, 2000], overlay: [toLatLon(0, 0), toLatLon(SIZE, SIZE)], centre_ll: toLatLon(SIZE / 2, SIZE / 2),
    fwd: { lat: [LAT0, 0, span, 0, 0, 0], lon: [LON0, span, 0, 0, 0, 0] },
    inv: { lat0: LAT0, lon0: LON0, dlat: span, dlon: span, x: [0, 0, SIZE, 0, 0, 0], y: [0, SIZE, 0, 0, 0, 0] },
    test: [[0, 0], [1500, 700], [SIZE, SIZE]].map(([x, y]) => [x, y, ...toLatLon(x, y)]),
    obs: [[1, "Teststationen", 13]],
    light_ms: 2, strong_ms: 5, steady_min: 0.8, ref_len: [150, 3], cone_clip: [50, 300],
    hanna_d: { Iy: -2.5, Jy: 1, Ky: -0.01, Iz: -3, Jz: 0.9, Kz: -0.01 },
    n_rays: RAYS, danger_m: 200, neighbour_closed_deg: 20, max_behind_m: 50, stand_buffer_m: 20, shot_m: 40, cover_m: 60, min_spacing_m: 100,
    search: [50], dog_reach: [[0.5, 300], [0.5, 900]], parking_source: "user", release_walk_max: 500,
    flight_bands: [[0.5, 500, 1500], [0.5, 1500, 3000]], return_radius_m: 300, hill_gain: [1, 3], open_near_human_m: 200, garden_m: 50,
  };
  const scen = {};
  for (let d = 0; d < DIRECTIONS; d++) for (let wc = 0; wc < STRENGTHS; wc++) for (let tc = 0; tc < TEMPERATURES; tc++) {
    scen[`${d}_${wc}_${tc}`] = { search_half: wc === 0 ? 180 : 60, opts: Array.from({ length: DRIVES }, (_, n) => drive(perm, d, wc, tc, n)) };
  }
  const ring = square(400, 2600).map(([x, y]) => toLatLon(x, y));
  return {
    plan: {
      static: { meta, perm, parking: OWN_PARKING.map(([x, y, release]) => ({ x, y, kind: "user", release })),
                grounds: [{ t: "jakt", rings: [square(300, 2700)] }, { t: "undantag", rings: [square(2400, 2600)] }] },
      scen, basemap: PIXEL, wet: PIXEL,
    },
    map: {
      karta: PIXEL, kartb: meta.overlay,
      satar: [{ namn: "Testsåten", farg: "#0099e6", f: ring, g: ring, lab: toLatLon(1500, 2500) }],
      vagar: { "Stig": [[toLatLon(500, 500), toLatLon(900, 1200)]], "Mindre väg": [[toLatLon(0, 1100), toLatLon(SIZE, 1100)]] },
      vagnamn: [["Testvägen", ...toLatLon(1800, 1100), 0]],
      ikon: { "Saltsten": PIXEL, "Pass GPS 1": PIXEL },
      punkter: [["Saltsten", "Testsalt", ...toLatLon(1600, 1650)],
                ["Pass GPS 1", "Testpass nytt", ...toLatLon(500, 2400)],
                ["Pass GPS 1", "Testpass samma", ...toLatLon(perm[3].x + 2, perm[3].y)]],  // already a stand: the app leaves it out
      parkering: [toLatLon(700, 700), toLatLon(2200, 1500)],
      kraft: [[toLatLon(100, 200), toLatLon(1400, 1700), toLatLon(2900, 1900)]],
      samma: Object.fromEntries(SECOND_POINTS.map(([kept], k) => [perm[GRID + k].name, perm[kept].name])),
    },
  };
}
