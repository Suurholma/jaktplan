import { test, expect, expectNoErrors } from "./app.mjs";

test("the right password opens the app with today's forecast", async ({ app }) => {
  await app.open();
  await expect(app.page.locator("#app")).toBeHidden();
  await app.unlock();
  await app.ready();
  await expect(app.page.locator("#lock")).toBeHidden();
  await expect(app.page.locator("#badge")).toHaveText("SV 4,0 m/s");
  await expect(app.page.locator("#mapLayers"), "the map block is decrypted too").not.toHaveAttribute("hidden");
  await expect(app.page.locator("#about")).toContainText("Koordinatkontroll i telefonen: största avvikelse 0.00 m");
  await expectNoErrors(app);
});

test("a wrong password opens nothing", async ({ app }) => {
  await app.open();
  await app.unlock("wrong");
  await expect(app.page.locator("#lockMsg")).toHaveText("Fel lösenord.", { timeout: 20_000 });
  await expect(app.page.locator("#app")).toBeHidden();
  await expectNoErrors(app);
});

test("the page is not wider than the phone", async ({ app }) => {
  await app.open();
  await app.unlock();
  await app.ready();
  const { page, screen } = await app.page.evaluate(() => ({ page: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth), screen: 390 }));
  expect(page).toBeLessThanOrEqual(screen);
});
