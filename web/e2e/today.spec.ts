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
  // The open sheet on a phone lies over the weather: close it first.
  await page.keyboard.press("Escape");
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
  // The heart is on the line under the figure; saving is in the details.
  await page.getByRole("button", { name: "Like", exact: true }).click();
  await expect(page.getByRole("button", { name: "Like", exact: true })).toHaveAttribute("aria-pressed", "true");
  await openDetails(page);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveAttribute("aria-pressed", "true");
  const close = page.getByRole("button", { name: "Close", exact: true });
  if (await close.isVisible()) await close.click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Wardrobe" }).filter({ visible: true }).click();
  await page.getByRole("tab", { name: "Saved" }).click();
  await expect(page.getByRole("list", { name: "Saved outfits" }).getByRole("heading")).toHaveCount(1);
  await accessible(page);
});

test("a phone opens on the figure, one line and three buttons, with the rest one tap or swipe away", async ({ page }, info) => {
  test.skip(info.project.name === "chromium-desktop", "a computer shows everything beside the figure");
  await openToday(page);
  for (const shown of ["Like", "Turn around", "Back", "Next"]) await expect(page.getByRole("button", { name: shown, exact: true })).toBeVisible();
  const rest = [pieces(page).first(), page.getByRole("button", { name: "Save", exact: true }), page.getByRole("button", { name: "Not for me" })];
  for (const hidden of rest) await expect(hidden).toBeHidden();
  const handle = page.getByRole("button", { name: "Details" });
  await handle.click();
  await expect(handle).toHaveAttribute("aria-expanded", "true");
  for (const shown of rest) await expect(shown).toBeVisible();
  await accessible(page);
  await page.keyboard.press("Escape");
  await expect(handle).toHaveAttribute("aria-expanded", "false");
  await expect(handle).toBeFocused();
  // A swipe up under the figure opens the sheet and a swipe down on its top closes it; neither presses a button.
  const swipe = async (from: ReturnType<typeof page.locator>, by: number) => {
    await page.waitForTimeout(350);
    const at = (await from.boundingBox())!;
    const x = at.x + at.width / 2, y = at.y + at.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + by, { steps: 8 });
    await page.mouse.up();
  };
  await swipe(page.locator(".today__name h1"), -120);
  await expect(handle).toHaveAttribute("aria-expanded", "true");
  await swipe(page.locator(".today__sheethead h2"), 120);
  await expect(handle).toHaveAttribute("aria-expanded", "false");
  // A finger that slides up off Next opens nothing.
  await swipe(page.getByRole("button", { name: "Next", exact: true }), -120);
  await expect(handle).toHaveAttribute("aria-expanded", "false");
});

// The smallest phones, with a browser's bars taking height: the tab bar once lay over Next.
for (const [width, height] of [[375, 548], [320, 568]] as const) {
  test(`at ${width}x${height} the three controls stand clear of the bar`, async ({ page }, info) => {
    test.skip(info.project.name === "chromium-desktop", "a computer has no bar at the bottom");
    await page.setViewportSize({ width, height });
    await openToday(page);
    const floor = (await page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).boundingBox())!.y;
    for (const name of ["Back", "Next", "Like"]) {
      const box = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(floor);
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
  });
}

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
