import { test, expect } from "./app.mjs";

test("the app opens again without coverage", async ({ app }) => {
  await app.open();
  await app.unlock(undefined, { remember: true });
  await app.ready();
  await app.page.evaluate(() => navigator.serviceWorker.ready);
  await app.page.waitForFunction(() => navigator.serviceWorker.controller);
  await app.page.reload();  // the second visit goes through the service worker, which saves the forecast
  await app.ready();

  await app.goOffline();
  await app.page.reload();
  await app.ready();  // still unlocked, with map library and plans
  await expect(app.page.locator("#badge"), "the last forecast that was fetched").toHaveText("SV 4,0 m/s");
  await app.page.locator('[data-plan="B"]').tap();
  await expect(app.page.locator("#standList .stand")).toHaveCount(6);
  await expect(app.page.locator("#map .leaflet-marker-icon").first()).toBeAttached();
  await expect(app.page.locator("#err")).toHaveText("");
});
