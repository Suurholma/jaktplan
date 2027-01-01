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

const savedKey = app => app.page.evaluate(() => localStorage.getItem("jaktplan.key"));

test("the password is not remembered unless the box is ticked", async ({ app }) => {
  await app.open();
  await expect(app.page.locator("#remember")).not.toBeChecked();
  await app.unlock();
  await app.ready();
  expect(await savedKey(app)).toBeNull();
  await app.page.reload();
  await expect(app.page.locator("#lock")).toBeVisible();
  await expect(app.page.locator("#app")).toBeHidden();
});

test("with the box ticked the app opens without the password", async ({ app }) => {
  await app.open();
  await app.unlock(undefined, { remember: true });
  await app.ready();
  await app.page.reload();
  await app.ready();
  await expect(app.page.locator("#lock")).toBeHidden();
  await expectNoErrors(app);
});

test("the lock button forgets the password and keeps saved positions", async ({ app }) => {
  await app.open();
  await app.unlock(undefined, { remember: true });
  await app.ready();
  const before = await app.page.evaluate(() => { localStorage.setItem("jaktplan.test", "kept"); return Object.keys(localStorage).filter(k => k !== "jaktplan.key").sort(); });
  await app.page.getByRole("button", { name: "Lås appen" }).tap();
  await expect(app.page.locator("#lock")).toBeVisible();
  await expect(app.page.locator("#app")).toBeHidden();
  await expect(app.page.locator("#standList .stand"), "nothing decrypted is left in the page").toHaveCount(0);
  await expect(app.page.locator("#remember")).not.toBeChecked();
  expect(await savedKey(app)).toBeNull();
  expect(await app.page.evaluate(() => Object.keys(localStorage).sort())).toEqual(before);
  await app.page.reload();
  await expect(app.page.locator("#lock")).toBeVisible();
  await app.unlock();
  await app.ready();
  await expectNoErrors(app);
});

test("the page runs no code from other sites", async ({ app }) => {
  await app.open();
  const outside = await app.page.evaluate(() => [...document.scripts].map(s => s.src).filter(Boolean));
  expect(outside).toEqual([]);
});
