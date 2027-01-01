// The map library in src/vendor must be the exact files of the version that package-lock.json pins with a checksum.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const published = dirname(createRequire(import.meta.url).resolve("leaflet"));
const vendor = join(dirname(fileURLToPath(import.meta.url)), "../../src/vendor");

for (const name of ["leaflet.js", "leaflet.css"]) test(`${name} is the official file`, () =>
  assert.ok(readFileSync(join(vendor, name)).equals(readFileSync(join(published, name))), `src/vendor/${name} differs from the npm package`));
