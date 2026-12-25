import { test, expect, expectNoErrors } from "./app.mjs";

test("own parking spots and the power line are drawn, and can be hidden", async ({ app }) => {
  await app.open();
  await app.unlock();
  await app.ready();
  const spots = app.page.locator(".leaflet-marker-pane .mk-park.own"), line = app.page.locator(".leaflet-pKraft-pane path");
  await expect(spots).toHaveCount(2);
  await expect(line).toHaveCount(3);  // casing, line and cross lines
  await spots.first().dispatchEvent("click");
  await expect(app.page.locator(".leaflet-popup-content")).toContainText("Er parkering");
  await expect(app.page.locator(".leaflet-popup-content a")).toHaveAttribute("href", /destination=.*travelmode=driving/);
  await app.page.locator("#layerBtn").click();
  await app.page.locator("[data-layer=ownpark]").uncheck();
  await app.page.locator("[data-layer=kraft]").uncheck();
  await expect(spots).toHaveCount(0);
  await expect(line).toHaveCount(0);
  await expectNoErrors(app);
});
