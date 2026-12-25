// Steps through every wind direction, wind strength, temperature, drive and plan type: 16 x 3 x 2 x 4 x 2 = 768.
import { test, expect, expectNoErrors } from "./app.mjs";
import { DIRECTIONS, DRIVES, STRENGTHS, TEMPERATURES, metresBetween, walkOf } from "../lib/test-data.mjs";

const NAMES = ["N", "NNO", "NO", "ONO", "O", "OSO", "SO", "SSO", "S", "SSV", "SV", "VSV", "V", "VNV", "NV", "NNV"];
const SAME_SPOT_M = 50;

// Runs in the page: reads the stand list and the stands drawn on the map.
function readScreen() {
  const list = [...document.querySelectorAll("#standList .stand")].map(e => ({
    name: e.querySelector("b").textContent, at: new URL(e.querySelector("a").href).searchParams.get("destination").split(",").map(Number) }));
  const drawn = [];
  window.testMap.eachLayer(l => {
    const html = l.options.icon && l.options.icon.options.html;
    if (!html) return;
    const e = document.createElement("div"); e.innerHTML = html;
    const manned = !!e.querySelector(".mk-perm, .mk-new"), gpsStand = e.querySelector(".pk") && /Pass/.test(l.getPopup().getContent());
    if (manned || gpsStand || e.querySelector(".mk-sq, .mk-hint")) drawn.push({ name: e.textContent.trim(), manned, at: [l.getLatLng().lat, l.getLatLng().lng] });
  });
  return { list, drawn, scenario: document.getElementById("scenTxt").textContent, drive: document.getElementById("optBody").textContent,
           cards: document.querySelector(".cards").innerText + document.getElementById("permList").textContent };
}

function twice(stands) {
  const pairs = [];
  stands.forEach((a, i) => stands.slice(i + 1).forEach(b => { if (metresBetween(a.at, b.at) <= SAME_SPOT_M) pairs.push(`${a.name} and ${b.name}`); }));
  return pairs;
}

function checkScreen(where, s) {
  expect.soft(twice(s.list), `${where}: stands listed twice within ${SAME_SPOT_M} m`).toEqual([]);
  expect.soft(twice(s.drawn), `${where}: stands drawn twice within ${SAME_SPOT_M} m`).toEqual([]);
  expect.soft(s.drawn.filter(m => m.manned).length, `${where}: numbered stands on the map match the list`).toBe(s.list.length);
  expect.soft(s.cards, `${where}: text on the cards`).not.toMatch(/\b(NaN|undefined|null)\b/);
}

async function openManual(app) {
  await app.open();
  await app.unlock();
  await app.ready();
  await app.page.evaluate(() => {
    document.querySelector('[data-src="manual"]').click();
    const hints = document.querySelector('[data-layer="hints"]'); if (!hints.checked) hints.click();  // draw the model's extra spots too
    const spare = document.querySelector('[data-layer="spare"]'); if (!spare.checked) spare.click();  // and the stands outside the plan
  });
}
const press = (page, ...selectors) => page.evaluate(list => list.forEach(s => document.querySelector(s).click()), selectors);

for (let d = 0; d < DIRECTIONS; d++) {
  test(`wind from ${NAMES[d]}: every strength, temperature, drive and plan`, async ({ app }) => {
    await openManual(app);
    let seen = 0;
    for (let wc = 0; wc < STRENGTHS; wc++) for (let tc = 0; tc < TEMPERATURES; tc++) {
      await press(app.page, `[data-d="${d}"]`, `[data-wc="${wc}"]`, `[data-tc="${tc}"]`);
      await expect(app.page.locator("#optSeg button")).toHaveCount(DRIVES);
      for (let n = 0; n < DRIVES; n++) for (const plan of ["A", "B"]) {
        await press(app.page, `[data-opt="${n}"]`, `[data-plan="${plan}"]`);
        const s = await app.page.evaluate(readScreen), where = `strength ${wc}, temperature ${tc}, drive ${n + 1}, plan ${plan}`;
        expect.soft(s.scenario, where).toContain(`vind från ${NAMES[d]} (`);
        expect.soft(s.drive, `${where}: the right drive is shown`).toContain(` ${walkOf(d, wc, tc, n)} m att gå från bilen`);
        if (plan === "B") expect.soft(s.list.length, `${where}: one stand per hunter`).toBe(6);
        checkScreen(where, s);
        seen++;
      }
    }
    expect(seen).toBe(48);
    await expectNoErrors(app);
  });
}

test("4 to 10 hunters", async ({ app }) => {
  await openManual(app);
  await press(app.page, "#nMinus", "#nMinus", "#nMinus");
  for (let hunters = 4; hunters <= 10; hunters++) {
    await expect(app.page.locator("#nVal")).toHaveText(String(hunters));
    for (let n = 0; n < DRIVES; n++) for (const plan of ["A", "B"]) {
      await press(app.page, `[data-opt="${n}"]`, `[data-plan="${plan}"]`);
      const s = await app.page.evaluate(readScreen), where = `${hunters} hunters, drive ${n + 1}, plan ${plan}`;
      if (plan === "B") expect.soft(s.list.length, where).toBe(hunters);
      checkScreen(where, s);
    }
    await press(app.page, "#nPlus");
  }
  await expectNoErrors(app);
});
