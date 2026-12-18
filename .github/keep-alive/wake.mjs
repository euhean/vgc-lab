// Opens the API's health check in headless Chrome and waits until it answers.
//
// Render stops a free service after 15 minutes without requests, and may restart it at any time.
// A stopped service answers plain HTTP requests with a 503 and stays stopped; it starts again
// when its "waking up" page runs in a browser. Opening the health check in a real browser keeps
// the API awake while it runs and wakes it when it doesn't.
//
// Usage: node wake.mjs <health-check-url>

import { chromium } from "playwright-core";

const WAKE_TIMEOUT_MS = 120_000;

const url = process.argv[2];
if (!url) throw new Error("Usage: node wake.mjs <health-check-url>");

// GitHub's Ubuntu runners come with Google Chrome installed, so no browser is downloaded.
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  const started = Date.now();
  await page.goto(url, { timeout: WAKE_TIMEOUT_MS });
  // The waking page reloads itself once the service is up; the locator keeps waiting across that.
  await page
    .locator("body", { hasText: '"status":"ok"' })
    .waitFor({ timeout: WAKE_TIMEOUT_MS - (Date.now() - started) });
  console.log(`${url} answered ok after ${((Date.now() - started) / 1000).toFixed(1)} s`);
} finally {
  await browser.close();
}
