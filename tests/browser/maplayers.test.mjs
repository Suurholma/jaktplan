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
  await app.page.locator("#planBtn").click();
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

test("the plan's stands and the release are hidden at every start, and one button on the map shows them", async ({ app }) => {
  await app.open();
  await app.unlock();
  await app.ready();
  const button = app.page.locator("#planBtn"), stands = app.page.locator(".leaflet-marker-pane :is(.mk-new, .mk-perm)");
  const release = app.page.locator(".leaflet-marker-pane .mk-rel"), own = app.page.locator(".leaflet-marker-pane .mk-park.own");
  const hidden = async () => { await expect(button).toHaveAttribute("aria-pressed", "false"); await expect(stands).toHaveCount(0); await expect(release).toHaveCount(0); };
  const shown = async () => { await expect(button).toHaveAttribute("aria-pressed", "true"); await expect(stands).not.toHaveCount(0); await expect(release).toHaveCount(1); };
  await app.page.locator("[data-plan=B]").click();  // the test data has stands for this plan in every wind
  await hidden();
  await expect(own, "own parking stays").toHaveCount(2);
  await expect(app.page.locator("#layerPanel")).toBeHidden();
  await button.click();
  await shown();
  await app.page.locator("#nPlus").click();  // a changed plan stays shown
  await shown();
  await button.click();
  await hidden();
  await app.page.locator("#nMinus").click();  // and stays hidden
  await hidden();
  await app.page.locator("#standList [data-show]").first().click();  // "Visa" in the list shows the plan
  await shown();
  await expect(app.page.locator(".leaflet-popup-content")).toBeVisible();
  await app.page.reload();
  await app.ready();
  await hidden();
  await app.page.locator("#layerBtn").click();  // ticking a layer that belongs to the plan shows it
  await app.page.locator("[data-layer=scent]").check();
  await shown();
  await expectNoErrors(app);
});
