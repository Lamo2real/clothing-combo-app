import { expect, goTo, openToday, test } from "./helpers";

test("a new version is announced only when there is one, and leaves the way to Account free", async ({ page }) => {
  await openToday(page);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const news = page.getByText("A new version is ready.");
  await expect(news).toBeHidden();
  // The same worker under another address is a new one to the browser.
  await page.evaluate(() => navigator.serviceWorker.register("/sw.js?next"));
  await expect(news).toBeVisible();
  await goTo(page, "Account");
  await expect(page.getByRole("heading", { name: "Account", level: 1 })).toBeVisible();
});
