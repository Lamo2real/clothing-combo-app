import { accessible, expect, goTo, openToday, photos, test } from "./helpers";

test("adds clothes from the library", async ({ page }) => {
  await openToday(page);
  await goTo(page, "Add");
  await expect(page.getByRole("heading", { name: "Add clothes" })).toBeVisible();
  await accessible(page);
  await page.getByLabel("Photos from your library").setInputFiles(await photos(page));
  await page.getByRole("radio", { name: "One photo each" }).click();
  await accessible(page);
  await page.getByRole("button", { name: "Add 2 items" }).click();
  await goTo(page, "Wardrobe");
  // The demo wardrobe has 63 pieces.
  await expect(page.getByText("65 pieces")).toBeVisible({ timeout: 20_000 });
});

test("checks an item that needs it", async ({ page }) => {
  await openToday(page);
  await goTo(page, "Add");
  const waiting = page.getByRole("region", { name: "Check these" }).getByRole("listitem");
  await expect(waiting).toHaveCount(2);
  await waiting.filter({ hasNotText: "Did not work" }).getByRole("button").click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("Check the points on this one.")).toBeVisible();
  await expect(sheet.getByText("Drag each point onto its place.", { exact: false })).toBeVisible();
  await accessible(page);
  await sheet.getByRole("button", { name: "Looks right" }).click();
  // Baked from the confirmed points, it leaves the list.
  await expect(waiting).toHaveCount(1, { timeout: 30_000 });
});

test("edits one item and several, and keeps both after a reload", async ({ page }) => {
  await openToday(page);
  await goTo(page, "Wardrobe");
  await accessible(page);
  await page.getByRole("button", { name: /^Cream knit polo/ }).click();
  const sheet = page.getByRole("dialog");
  await accessible(page);
  await sheet.getByRole("button", { name: "Edit" }).click();
  await accessible(page);
  await sheet.getByLabel("Name").fill("Sunday polo");
  await sheet.getByRole("button", { name: "Save" }).click();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();

  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("button", { name: /^White T-shirt/ }).click();
  await page.getByRole("button", { name: /^Navy T-shirt/ }).click();
  await expect(page.getByText("2 selected")).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "To wash" }).click();

  await page.waitForTimeout(1000);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Sunday polo/ })).toBeVisible();
  await page.getByRole("button", { name: "In the wash", exact: true }).click();
  await expect(page.locator(".wd-tile")).toHaveCount(2);
});

test("reopens offline", async ({ page, context }) => {
  await openToday(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
    }
  });
  // The other screens are fetched shortly after the first one.
  await goTo(page, "Wardrobe");
  await expect(page.locator(".wd-tile").first()).toBeVisible();
  await goTo(page, "Today");
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".pieces__chip").first()).toBeAttached();
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeVisible();
  await goTo(page, "Wardrobe");
  await expect(page.locator(".wd-tile").first()).toBeVisible();
  await context.setOffline(false);
});
