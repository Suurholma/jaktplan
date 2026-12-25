import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "browser",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    browserName: "chromium",
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,  // a phone held upright
    locale: "sv-SE", timezoneId: "Europe/Stockholm",
    trace: "off",  // a trace holds the whole page; the message of a failed check says what is wrong
  },
});
