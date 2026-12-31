import { expect, goTo, openToday, test } from "./helpers";

// A reader's large text must wrap, never push a screen sideways and cut its buttons.
test("no screen overflows sideways with large text", async ({ page }, info) => {
  test.skip(info.project.name === "chromium-desktop", "narrow screens are where it shows");
  await openToday(page);
  for (const name of ["Today", "Wardrobe", "Add", "Account"] as const) {
    await goTo(page, name);
    await expect(page.locator("main :is(h1, h2)").first()).toBeAttached();
    for (const width of [320, 390]) {
      for (const size of [24, 32]) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate((px) => (document.documentElement.style.fontSize = `${px}px`), size);
        // Polled: the grid lays itself out again just after a resize.
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
            message: `${name} at ${width} px with ${size} px text`,
          })
          .toBeLessThanOrEqual(0);
      }
    }
    await page.evaluate(() => (document.documentElement.style.fontSize = ""));
  }
});
