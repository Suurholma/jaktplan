import { test, expect, expectNoErrors } from "./app.mjs";
import { metresBetween } from "../lib/test-data.mjs";

test("own parking spots and the power line are drawn, and can be hidden", async ({ app }) => {
  await app.open();
  await app.unlock();
  await app.ready();
  const spots = app.page.locator(".leaflet-marker-pane .mk-park.own"), line = app.page.locator(".leaflet-pKraft-pane path");
  await expect(spots, "two from the map data and two only in the plans, no doubles").toHaveCount(4);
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

test("each own parking spot has the right position and says if the dog is not released there", async ({ app }) => {
  await app.open();
  await app.unlock();
  await app.ready();
  const spots = await app.page.evaluate(() => {
    const found = [];
    window.testMap.eachLayer(l => { if (l.options.title !== "Egen parkering") return;
      l.openPopup(); found.push({ at: [l.getLatLng().lat, l.getLatLng().lng], text: l.getPopup().getElement().textContent }); });
    return found;
  });
  const at = (x, y) => { const near = spots.filter(s => metresBetween(s.at, [1 + y / 111320, 1 + x / 111320]) < 1); expect(near, `one spot at ${x}, ${y}`).toHaveLength(1); return near[0].text; };
  expect(spots).toHaveLength(4);
  const noRelease = "Hunden släpps inte härifrån";
  expect(at(700, 700), "the map's position is used, not the plans'").not.toContain(noRelease);
  expect(at(2200, 1500)).toContain(noRelease);
  expect(at(1250, 1100)).not.toContain(noRelease);
  expect(at(2000, 600)).toContain(noRelease);
  for (const s of spots) { expect(s.text).toContain("Kör hit"); expect(s.text, "the data does not say which spots are approximate").not.toContain("Ungefärlig"); }
  await expectNoErrors(app);
});

test("stands outside the plan are hidden from the start, also when an older version had saved them as shown", async ({ app }) => {
  await app.page.addInitScript(() => { if (!localStorage.getItem("jaktplan.v1")) localStorage.setItem("jaktplan.v1", JSON.stringify({ layers: { spare: true } })); });
  await app.open();
  await app.unlock(undefined, { remember: true });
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
  await app.unlock(undefined, { remember: true });
  await app.ready();
  const button = app.page.locator("#planBtn"), stands = app.page.locator(".leaflet-marker-pane :is(.mk-new, .mk-perm)");
  const release = app.page.locator(".leaflet-marker-pane .mk-rel"), own = app.page.locator(".leaflet-marker-pane .mk-park.own");
  const hidden = async () => { await expect(button).toHaveAttribute("aria-pressed", "false"); await expect(stands).toHaveCount(0); await expect(release).toHaveCount(0); };
  const shown = async () => { await expect(button).toHaveAttribute("aria-pressed", "true"); await expect(stands).not.toHaveCount(0); await expect(release).toHaveCount(1); };
  await app.page.locator("[data-plan=B]").click();  // the test data has stands for this plan in every wind
  await hidden();
  await expect(own, "own parking stays").toHaveCount(4);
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
