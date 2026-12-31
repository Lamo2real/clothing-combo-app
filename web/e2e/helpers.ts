import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";

/** Every test also fails on an error the page logs or throws. */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function accessible(page: Page): Promise<void> {
  // Sheets and new content fade in: contrast is judged once they have arrived.
  await page.waitForFunction(() => ![...document.querySelectorAll<HTMLElement>("[style*='opacity']")].some((el) => el.style.opacity !== "" && el.style.opacity !== "0" && el.style.opacity !== "1"));
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  // Contrast is judged on what the user is left with, not on a frame halfway through a fade. A fade that never ends fails here.
  await page.waitForFunction(() => {
    const seen = [...document.querySelectorAll("[role=dialog], [role=dialog] *")];
    return document.getAnimations().every((a) => a.playState !== "running") && seen.every((el) => {
      const own = (el as HTMLElement).style.opacity;
      return own === "" || own === "0" || own === "1";
    }) && (!seen[0] || getComputedStyle(seen[0]).opacity === "1");
  });
  // The axe package types its page against its own copy of playwright-core.
  const { violations } = await new AxeBuilder({ page } as ConstructorParameters<typeof AxeBuilder>[0]).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const found = violations.flatMap((v) =>
    v.nodes
      .map((n) => `${v.id}: ${n.target.join(" ")} (${n.failureSummary})`)
      // The points of the photo editor sit where the garment's corners are, however close: WCAG 2.5.8 excepts targets
      // whose position is the information. A press anywhere near takes the nearest one, and arrow keys move it.
      .filter((line) => !line.startsWith("target-size: button[data-point=")),
  );
  expect(found).toEqual([]);
}

export const pieces = (page: Page) => page.locator(".pieces__chip");
export const outfit = (page: Page) => pieces(page).evaluateAll((all) => all.map((el) => el.getAttribute("title")).join(" | "));

export async function openToday(page: Page): Promise<void> {
  await page.goto("/");
  // The pieces are in the sheet, which a phone held upright keeps closed at first.
  await expect(pieces(page).first()).toBeAttached();
  await expect(page.getByRole("button", { name: "Next", exact: true })).toBeVisible();
}

/** On a phone held upright, the rest of the sheet is one tap away. Elsewhere it is all there already. */
export async function openDetails(page: Page): Promise<void> {
  const handle = page.getByRole("button", { name: "Details", expanded: false });
  if (await handle.isVisible()) await handle.click();
}

/** The bar on a phone, the rail on a desktop: whichever is showing. */
export async function goTo(page: Page, name: "Today" | "Wardrobe" | "Add" | "Account"): Promise<void> {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).filter({ visible: true }).click();
}

/** Two plain photos of something the size of a garment, drawn by the page itself. */
export async function photos(page: Page) {
  const drawn = await page.evaluate(() =>
    ["#1F2A44", "#5B5B3C"].map((colour) => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 600, height: 800 });
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#e8e4da";
      g.fillRect(0, 0, 600, 800);
      g.fillStyle = colour;
      g.fillRect(150, 160, 300, 460);
      return canvas.toDataURL("image/jpeg", 0.9).split(",")[1]!;
    }),
  );
  return drawn.map((data, i) => ({ name: `photo-${i + 1}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from(data, "base64") }));
}
