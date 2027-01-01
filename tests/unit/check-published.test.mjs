// Gives the check broken pages and files, to see that it reports each kind of leak or damage.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { checkFiles } from "../check-published.mjs";
import { makeTestCopy, readBlock } from "../lib/test-copy.mjs";

const random = n => randomBytes(n).toString("base64");
const plan = () => ({ v: 1, salt: random(16), iter: 600000, iv: random(12), aad: "jaktplan-v3", ct: random(5000) });
const map = () => ({ v: 1, iv: random(12), aad: "jaktplan-map-v1", ct: random(5000) });
const page = (p, m, extra = "") => `<html><script type="application/json" id="d-enc">${JSON.stringify(p)}</script>
<script type="application/json" id="d-mapenc">${JSON.stringify(m)}</script><script>const dash = [5, 4]; ${extra}</script></html>`;
const problems = (html, files = {}) => checkFiles(new Map(Object.entries({ "index.html": html, ...files }).map(([k, v]) => [k, Buffer.from(v)])));
const reports = async (pattern, html, files) => assert.match((await problems(html, files)).join("\n"), pattern);

test("a healthy page has no problems", async () => assert.deepEqual(await problems(page(plan(), map())), []));

describe("encrypted blocks", () => {
  test("missing map block", () => reports(/d-mapenc/, page(plan(), map()).replace("d-mapenc", "d-other")));
  test("block that is not JSON", () => reports(/d-enc.*JSON/, page(plan(), map()).replace('{"v":1,"salt"', '{"v":1,,"salt"')));
  test("extra field, such as a password", () => reports(/d-enc.*fields/, page({ ...plan(), pw: "x" }, map())));
  test("unencrypted data in place of the text", () => reports(/d-enc.*fields/, page({ static: {}, scen: {} }, map())));
  test("too few iterations", () => reports(/iterations/, page({ ...plan(), iter: 1000 }, map())));
  test("short salt", () => reports(/salt/, page({ ...plan(), salt: random(4) }, map())));
  test("short iv", () => reports(/iv/, page(plan(), { ...map(), iv: random(8) })));
  test("same iv in both blocks", () => { const m = map(); return reports(/same iv/, page({ ...plan(), iv: m.iv }, m)); });
  test("wrong label", () => reports(/aad/, page(plan(), { ...map(), aad: "jaktplan-v3" })));
  test("cut-off base64", () => reports(/d-enc.*base64/, page({ ...plan(), ct: random(5000).slice(0, -3) }, map())));
  test("almost empty block", () => reports(/bytes/, page({ ...plan(), ct: random(20) }, map())));
  test("zipped but not encrypted", () => reports(/not encrypted/, page({ ...plan(), ct: gzipSync(randomBytes(5000)).toString("base64") }, map())));
  test("plain text as base64", () => reports(/not encrypted/, page({ ...plan(), ct: Buffer.from('{"namn":"x"} '.repeat(500)).toString("base64") }, map())));
});

describe("unencrypted data", () => {
  const ok = () => page(plan(), map());
  // the numbers are put together here so that this file does not hold a Swedish coordinate itself
  const north = ["65", "00000"].join(""), radius = ["637", "8137"].join(""), lat = ["59", "123456"].join("."), lon = ["15", "123456"].join(".");
  test("third data block in the page", () => reports(/d-extra/, ok() + '<script type="application/json" id="d-extra">{}</script>'));
  test("the Earth's radius is not a coordinate", async () => assert.deepEqual(await problems(page(plan(), map(), `const R = ${radius}, r = 635${"6752.314245179"};`)), []));
  test("a coordinate next to the Earth's radius", () => reports(/index\.html.*coordinate/, page(plan(), map(), `const p = [${radius}, ${north}];`)));
  test("SWEREF 99 TM coordinate", () => reports(/index\.html.*coordinate/, page(plan(), map(), `const p = [500000, ${north}];`)));
  test("latitude and longitude", () => reports(/coordinate/, page(plan(), map(), `const p = [${lat}, ${lon}];`)));
  test("long list of numbers", () => reports(/list of numbers/, page(plan(), map(), `const v = [${Array.from({ length: 40 }, (_, i) => i * 7)}];`)));
  test("list of points in local metres", () => reports(/list of numbers/, page(plan(), map(), `const v = ${JSON.stringify(Array.from({ length: 20 }, (_, i) => [i * 7, i * 3]))};`)));
  test("field names from the decrypted data", () => reports(/field/, page(plan(), map(), `const D = {${JSON.stringify("grounds")}: []};`)));
  test("picture inside the page", () => reports(/picture|base64/, page(plan(), map(), `const b = "data:image/png;base64,${random(3000)}";`)));
  test("map file", () => reports(/stands\.gpkg/, ok(), { "stands.gpkg": "x" }));
  test("track file", () => reports(/track\.GPX/, ok(), { "track.GPX": "x" }));
  test("large picture", () => reports(/map\.png/, ok(), { "map.png": randomBytes(300000) }));
  test("binary file", () => reports(/model\.dat/, ok(), { "model.dat": Buffer.from([0, 1, 2, 0]) }));
  test("coordinate in another file", () => reports(/notes\.md.*coordinate/, ok(), { "notes.md": `Stand at ${lat}, ${lon}` }));
  test("damaged encrypted source file", () => reports(/data\/plans\.enc\.json/, ok(), { "data/plans.enc.json": JSON.stringify({ scen: {} }) }));
  test("healthy encrypted source files", async () => assert.deepEqual(await problems(ok(), { "data/plans.enc.json": JSON.stringify(plan()), "data/map.enc.json": JSON.stringify(map()) }), []));
});

describe("test data", () => {
  let copy;
  before(async () => { copy = await makeTestCopy(page({ ...plan(), iter: 600000 }, map())); });
  test("test copy published by mistake", () => reports(/test data/, copy));
  test("the copy keeps the page's own format", () => {
    assert.deepEqual(Object.keys(readBlock(copy, "d-enc")), ["v", "salt", "iter", "iv", "aad", "ct"]);
    assert.deepEqual(Object.keys(readBlock(copy, "d-mapenc")), ["v", "iv", "aad", "ct"]);
  });
});
