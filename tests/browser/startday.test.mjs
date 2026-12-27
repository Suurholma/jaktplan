// Which day the plan shows when the app opens. The phone's clock is set, so the result does not depend on when this runs.
import { test, expect, forecast } from "./app.mjs";

const CORS = { "access-control-allow-origin": "*" }, FORECAST = /opendata-download-metfcst/;

async function openAt(app, context, time) {
  let now = new Date(time);
  await context.route(FORECAST, route => route.fulfill({ headers: CORS, json: forecast(+now) }));
  await app.page.clock.install({ time: now });
  await app.open();
  await app.unlock();
  await app.ready();
  return {
    day: app.page.locator('#srcBody [data-day][aria-pressed="true"]'),
    comeBackAt: async later => {  // the app was in the background and is shown again
      now = new Date(later);
      await app.page.clock.setSystemTime(now);
      const answered = app.page.waitForResponse(FORECAST);
      await app.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await answered;
    },
  };
}

// 27 December 2026 is a Sunday, so the next hunting day (Wednesday or Saturday) is another day
test("the app opens on today", async ({ app, context }) => {
  const { day } = await openAt(app, context, "2026-12-27T08:00:00+01:00");
  await expect(day).toContainText("27/12");
});

test("after 14:00, when today's hunting hours are over, the app opens on tomorrow", async ({ app, context }) => {
  const { day } = await openAt(app, context, "2026-12-27T15:00:00+01:00");
  await expect(day).toContainText("28/12");
});

test("a day picked by hand stays when the app is shown again the same day", async ({ app, context }) => {
  const { day, comeBackAt } = await openAt(app, context, "2026-12-27T08:00:00+01:00");
  await app.page.locator("#srcBody [data-day]", { hasText: "30/12" }).tap();
  await comeBackAt("2026-12-27T10:30:00+01:00");
  await expect(day).toContainText("30/12");
});

test("the app goes back to today when it is shown again on a new day", async ({ app, context }) => {
  const { day, comeBackAt } = await openAt(app, context, "2026-12-27T08:00:00+01:00");
  await app.page.locator("#srcBody [data-day]", { hasText: "30/12" }).tap();
  await comeBackAt("2026-12-28T08:00:00+01:00");
  await expect(day).toContainText("28/12");
});
