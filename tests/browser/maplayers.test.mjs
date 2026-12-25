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

test("stands outside the plan are hidden from the start, also when an older version had saved them as shown", async ({ app }) => {
  await app.page.addInitScript(() => { if (!localStorage.getItem("jaktplan.v1")) localStorage.setItem("jaktplan.v1", JSON.stringify({ layers: { spare: true } })); });
  await app.open();
  await app.unlock();
  await app.ready();
  const box = app.page.locator("[data-layer=spare]"), newStand = app.page.locator(".leaflet-marker-pane .pk", { hasText: "Testpass nytt" });
  const markers = () => app.page.locator(".leaflet-marker-pane > *").count();
  await expect(box).not.toBeChecked();
  await expect(newStand).toHaveCount(0);
  await expect(app.page.locator(".leaflet-marker-pane .pk", { hasText: "Testsalt" })).toHaveCount(1);
  await app.page.locator("[data-plan=B]").click();
  await expect(app.page.locator(".leaflet-marker-pane :is(.mk-new, .mk-perm)"), "the plan keeps its stands on the map").toHaveCount(6);
  const before = await markers();
  await app.page.locator("#layerBtn").click();
  await box.check();
  await expect(newStand).toHaveCount(1);
  expect(await markers()).toBeGreaterThan(before + 1);  // the permanent stands too
  await app.page.reload();  // a choice made in this version is kept
  await app.ready();
  await expect(box).toBeChecked();
  await expectNoErrors(app);
});
