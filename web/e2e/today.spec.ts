import { accessible, expect, goTo, openDetails, openToday, outfit, pieces, test } from "./helpers";

test("first outfit: named, explained, listed and accessible", async ({ page }) => {
  await openToday(page);
  await expect(page.getByRole("heading", { level: 1 })).not.toBeEmpty();
  expect(await pieces(page).count()).toBeGreaterThanOrEqual(3);
  await expect(page.getByRole("button", { name: "Back", exact: true })).toBeDisabled();
  await accessible(page);
  await openDetails(page);
  await expect(pieces(page).first()).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: /Set weather/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await accessible(page);
});

test("next and back, by button and by arrow key", async ({ page }) => {
  await openToday(page);
  const first = await outfit(page);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect.poll(() => outfit(page)).not.toBe(first);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect.poll(() => outfit(page)).toBe(first);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => outfit(page)).not.toBe(first);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => outfit(page)).toBe(first);
});

test("wear today is remembered after a reload", async ({ page }) => {
  await openToday(page);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const worn = await outfit(page);
  await page.getByRole("button", { name: /Wear today/ }).click();
  await expect(page.getByRole("button", { name: /Wearing today/ })).toBeVisible();
  // The change is sent in the background; the mock keeps it like a server would.
  await page.waitForTimeout(500);
  await page.reload();
  await expect.poll(() => outfit(page)).toBe(worn);
});

test("a saved and liked outfit is listed in Wardrobe", async ({ page }) => {
  await openToday(page);
  await openDetails(page);
  await page.getByRole("button", { name: "Like", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Like", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Wardrobe" }).filter({ visible: true }).click();
  await page.getByRole("radio", { name: "Saved outfits" }).click();
  await expect(page.getByRole("list", { name: "Saved outfits" }).getByRole("heading")).toHaveCount(1);
  await accessible(page);
});

test("a phone opens on the figure and three buttons, with the rest one tap or swipe away", async ({ page }, info) => {
  test.skip(info.project.name === "chromium-desktop", "a computer shows the sheet beside the figure");
  await openToday(page);
  const rest = [pieces(page).first(), page.getByRole("button", { name: "Like", exact: true }), page.getByRole("button", { name: "Not for me" }), page.getByRole("button", { name: "Turn around" })];
  for (const hidden of rest) await expect(hidden).toBeHidden();
  const handle = page.getByRole("button", { name: "Details" });
  await handle.click();
  await expect(handle).toHaveAttribute("aria-expanded", "true");
  for (const shown of rest) await expect(shown).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(handle).toHaveAttribute("aria-expanded", "false");
  // A swipe up on the sheet opens it, a swipe down on its top row closes it, and neither presses a button.
  const swipe = async (by: number) => {
    const at = (await handle.boundingBox())!;
    const x = at.x + at.width / 2, y = at.y + at.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + by, { steps: 8 });
    await page.mouse.up();
  };
  await swipe(-120);
  await expect(handle).toHaveAttribute("aria-expanded", "true");
  await swipe(120);
  await expect(handle).toHaveAttribute("aria-expanded", "false");
});

test("the bar is icons with names, big enough to press, and marks where you are", async ({ page }, info) => {
  test.skip(info.project.name === "chromium-desktop", "a computer has the rail, with words");
  await openToday(page);
  const bar = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  await expect(bar).toHaveText("");
  for (const name of ["Today", "Wardrobe", "Add", "Account"] as const) {
    const link = bar.getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("title", name);
    const box = (await link.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
    await goTo(page, name);
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(bar.locator("[aria-current=page]")).toHaveCount(1);
  }
  await accessible(page);
});

// A phone held sideways: the outfit and its three controls are there without scrolling, clear of the tab bar.
for (const [width, height] of [[667, 375], [750, 340], [932, 430]] as const) {
  test(`held sideways at ${width}x${height}, nothing needed is below the fold`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openToday(page);
    const bar = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    // The rail stands at the side; the tab bar lies along the bottom and takes from the height.
    const floor = width < 900 ? (await bar.boundingBox())!.y : height;
    for (const needed of [
      page.getByRole("heading", { level: 1 }),
      pieces(page).first(),
      page.getByRole("button", { name: "Back", exact: true }),
      page.getByRole("button", { name: /Wear today/ }),
      page.getByRole("button", { name: "Next", exact: true }),
      page.getByRole("button", { name: "Not for me" }),
    ]) {
      const box = (await needed.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(floor);
    }
    // The figure keeps a place of its own beside them.
    const stage = (await page.locator(".stage").boundingBox())!;
    const panel = (await page.locator(".today__panel").boundingBox())!;
    expect(stage.x + stage.width).toBeLessThanOrEqual(panel.x + 1);
    expect(stage.width).toBeGreaterThanOrEqual(240);
    await accessible(page);
  });
}
