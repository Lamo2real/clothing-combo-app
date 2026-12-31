// The layout checks of Today that need a real browser: npx playwright test -c test/today
import { defineConfig, devices } from "@playwright/test";

const out = process.env.TODAY_OUT ?? "node_modules/.today-mock";
const url = "http://localhost:4191";

export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  workers: 2,
  reporter: "list",
  outputDir: `../../${out}-results`,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: url,
    contextOptions: { reducedMotion: "reduce" },
    // The mannequin needs WebGL 2, which headless Chromium on a Mac only has through Metal.
    launchOptions: { args: process.platform === "darwin" ? ["--use-angle=metal"] : [] },
  },
  webServer: {
    command: `npx vite build --mode mock --outDir ${out} && npx vite preview --outDir ${out} --port 4191 --strictPort`,
    cwd: "../..",
    url,
    timeout: 120_000,
  },
});
