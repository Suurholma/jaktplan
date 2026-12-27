// Opens the test copy in a phone-size browser. Every outside address is answered here, so the tests need no internet
// and fail if the page starts to use a new one.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect } from "@playwright/test";
import { makeTestCopy, TEST_PASSWORD } from "../lib/test-copy.mjs";
import { serve } from "../lib/server.mjs";

const APP_DIR = resolve(process.env.APP_DIR || join(dirname(fileURLToPath(import.meta.url)), "../.."));
const leafletDir = dirname(createRequire(import.meta.url).resolve("leaflet"));
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";

// SMHI's forecast format: ten days, one step an hour, 4 m/s from the south-west and 5 degrees
export function forecast(now = Date.now()) {
  const start = Math.floor(now / 3600e3) * 3600e3;
  return { createdTime: new Date(start).toISOString(), timeSeries: Array.from({ length: 240 }, (_, h) => ({ time: new Date(start + h * 3600e3).toISOString(),
    data: { wind_from_direction: 225, wind_speed: 4, wind_speed_of_gust: 7, air_temperature: 5, relative_humidity: 80 } })) };
}

async function answer(url) {
  const cors = { "access-control-allow-origin": "*" };
  if (url === LEAFLET + "leaflet.min.js") {  // the added line lets a test read what is drawn on the map
    const js = await readFile(join(leafletDir, "leaflet.js"), "utf8");
    return { contentType: "text/javascript", headers: cors, body: js + "\n;L.Map.addInitHook(function () { window.testMap = this; });" };
  }
  if (url === LEAFLET + "leaflet.min.css") return { contentType: "text/css", headers: cors, body: await readFile(join(leafletDir, "leaflet.css")) };
  if (url.startsWith("https://fonts.googleapis.com/")) return { contentType: "text/css", headers: cors, body: "" };
  if (url.startsWith("https://opendata-download-metfcst.smhi.se/")) return { json: forecast(), headers: cors };
  if (url.startsWith("https://server.arcgisonline.com/")) return { contentType: "image/png", headers: cors, body: PIXEL };
  return null;
}

let copy;  // made once per worker
export const test = base.extend({
  app: async ({ page, context }, use) => {
    copy ??= makeTestCopy(await readFile(join(APP_DIR, "index.html"), "utf8"));
    const server = await serve(APP_DIR, await copy);
    const errors = [], unknown = [];
    let online = true;
    await context.route(url => url.hostname !== "localhost", async route => {
      if (!online) return route.abort("internetdisconnected");
      const reply = await answer(route.request().url());
      if (reply) return route.fulfill(reply);
      unknown.push(route.request().url());
      return route.abort();
    });
    page.on("console", m => { if (m.type() === "error") errors.push(`${m.text()} (${m.location().url})`); });
    page.on("pageerror", e => errors.push(String(e)));
    await use({
      page, errors, unknown,
      open: () => page.goto(server.url),
      unlock: async (password = TEST_PASSWORD) => { await page.locator("#pw").fill(password); await page.locator("#unlockBtn").tap(); },
      ready: () => expect(page.locator("#optSeg button").first()).toBeVisible({ timeout: 20_000 }),
      coverage: server.coverage,
      goOffline: async () => { online = false; await server.stop(); },
    });
    if (online) await server.stop();
  },
});
export { expect };

/** Everything that must be empty after a healthy visit. */
export async function expectNoErrors(app) {
  expect(app.errors, "errors in the browser console").toEqual([]);
  expect(app.unknown, "requests to addresses the app did not use before").toEqual([]);
  await expect(app.page.locator("#err"), "errors the app shows at the bottom of the page").toHaveText("");
}
