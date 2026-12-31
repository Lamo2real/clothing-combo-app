// The browser tests, on the mock build: everything runs in the browser, with no server of ours and no AWS.
import { defineConfig, devices } from "@playwright/test";

/** CI installs the browsers this Playwright version expects. Elsewhere an installed one can be pointed to. */
const installed = (path: string | undefined) => (path ? { launchOptions: { executablePath: path } } : {});
const chromium = installed(process.env.PW_CHROMIUM_PATH);
const webkit = installed(process.env.PW_WEBKIT_PATH);
const url = "http://localhost:4179";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  // Never more than two browsers at once.
  workers: 2,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // A step that hangs fails by its own name, long before the whole test runs out of time.
  use: { baseURL: url, actionTimeout: 15_000, navigationTimeout: 30_000, trace: "retain-on-failure", contextOptions: { reducedMotion: "reduce" } },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"], ...chromium } },
    { name: "chromium-phone", use: { ...devices["Pixel 7"], ...chromium } },
    { name: "webkit-phone", use: { ...devices["iPhone 14"], ...webkit } },
  ],
  webServer: { command: "npm run build:mock && npm run preview:mock", url, reuseExistingServer: !process.env.CI, timeout: 120_000 },
});
