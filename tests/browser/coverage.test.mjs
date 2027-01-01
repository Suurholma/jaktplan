// What happens in the forest: weak coverage, no forecast, old wind, and a start that fails.
import { test, expect, forecast } from "./app.mjs";

const CORS = { "access-control-allow-origin": "*" }, FORECAST = /opendata-download-metfcst/, MEASURED = /opendata-download-metobs/;

async function openTwice(app) {  // the second visit goes through the service worker, which saves the forecast
  await app.open();
  await app.unlock(undefined, { remember: true });
  await app.ready();
  await app.page.evaluate(() => navigator.serviceWorker.ready);
  await app.page.waitForFunction(() => navigator.serviceWorker.controller);
  await app.page.reload();
  await app.ready();
}

for (const kind of ["hangs", "breaks", "error"]) test(`the saved app opens when the connection ${kind}`, async ({ app }) => {
  await openTwice(app);
  app.coverage(kind);
  await app.page.reload({ waitUntil: "commit", timeout: 10_000 });
  await app.ready();
  await expect(app.page.locator("#badge")).toHaveText("SV 4,0 m/s");
});

test("the last forecast is used when SMHI does not answer", async ({ app, context }) => {
  await openTwice(app);
  await context.route(FORECAST, () => {});  // never answered
  await app.page.reload();
  await app.ready();
  await expect(app.page.locator("#badge")).toHaveText("SV 4,0 m/s");
});

test("without a forecast the app says so and marks the wind as manual", async ({ app, context }) => {
  await context.route(FORECAST, route => route.abort());
  await app.open();
  await app.unlock();
  await app.ready();
  await expect(app.page.locator("#badge")).toContainText("Manuell: ");
  await expect(app.page.locator("#srcBody")).toContainText("Ingen prognos.");
});

test("a forecast that has run out counts as no forecast", async ({ app, context }) => {
  const old = forecast();
  old.timeSeries.forEach(s => { s.time = new Date(Date.parse(s.time) - 11 * 864e5).toISOString(); });
  await context.route(FORECAST, route => route.fulfill({ headers: CORS, json: old }));
  await app.open();
  await app.unlock();
  await app.ready();
  await expect(app.page.locator("#srcBody")).toContainText("Ingen prognos.");
});

test("measured wind is fetched again on each tap, and an old one is marked", async ({ app, context }) => {
  let age = null;  // hours; null = no answer
  await context.route(MEASURED, route => age === null ? route.abort()
    : route.fulfill({ headers: CORS, json: { value: [{ date: Date.now() - age * 3600e3, value: "4" }] } }));
  await app.open();
  await app.unlock();
  await app.ready();
  const button = app.page.locator('[data-src="obs"]'), card = app.page.locator("#srcBody");
  await button.tap();
  await expect(card).toContainText("ingen data");
  age = 0.5;
  await button.tap();
  await expect(card).toContainText("4,0 m/s");
  await expect(card).not.toContainText("Gammal mätning");
  age = 72;
  await button.tap();
  await expect(card).toContainText("Gammal mätning");
});

test("a start that fails does not forget the password", async ({ app }) => {
  await app.page.addInitScript(() => {  // while this mark is set, the map library is missing
    if (sessionStorage.getItem("noMap")) Object.defineProperty(window, "L", { get: () => undefined, set: () => {} });
  });
  await app.open();
  await app.unlock(undefined, { remember: true });
  await app.ready();
  await app.page.evaluate(() => sessionStorage.setItem("noMap", "1"));
  await app.page.reload();
  await expect(app.page.locator("#err")).toContainText("Kartbiblioteket");
  await app.page.evaluate(() => sessionStorage.removeItem("noMap"));
  await app.page.reload();
  await app.ready();
});
