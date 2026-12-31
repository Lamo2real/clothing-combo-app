// Nothing may cover the mannequin, front or back, at any of the supported sizes, in either theme.
import { expect, test, type Page } from "@playwright/test";
import { BODY } from "../../src/scene/body";
import { FOV, poseFor, viewWindow } from "../../src/scene/frame";

const SIZES = [[360, 640], [360, 800], [390, 844], [430, 932], [768, 1024], [1440, 900]] as const;
/** From the middle of the mannequin to the outside of a hand, in metres. */
const HALF = 0.36;

interface Box { left: number; top: number; right: number; bottom: number }

/** Where the scene's own camera puts the whole figure, on the page. */
async function figure(page: Page): Promise<Box> {
  const { left, top, width, height, inset } = await page.locator(".stage").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, inset: Number((el as HTMLElement).dataset.inset) };
  });
  const view = viewWindow(width, height, inset);
  const pose = poseFor("full", view.aspect);
  const scale = view.fullHeight / (2 * pose.distance * Math.tan((FOV * Math.PI) / 360));
  const y = (metres: number) => top + view.fullHeight / 2 - (metres - pose.y) * scale;
  return { left: left + width / 2 - HALF * scale, right: left + width / 2 + HALF * scale, top: y(BODY.height), bottom: y(0) };
}

/** Every control on the page, by name, whose box meets the figure's. */
const covering = (page: Page, box: Box) =>
  page.locator("button:visible, a:visible").evaluateAll((all, f) =>
    all.flatMap((el) => {
      const r = el.getBoundingClientRect();
      const meets = r.left < f.right && r.right > f.left && r.top < f.bottom && r.bottom > f.top;
      return meets ? [el.getAttribute("aria-label") ?? el.textContent] : [];
    }), box);

for (const [width, height] of SIZES) {
  for (const colorScheme of ["dark", "light"] as const) {
    test(`nothing covers the figure at ${width}x${height}, ${colorScheme}`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme });
      await page.goto("/");
      await expect(page.locator(".stage--live")).toBeVisible({ timeout: 20_000 });
      for (const side of ["front", "back"]) {
        if (side === "back") {
          // A phone held upright keeps the turn buttons with the details: open, turn, close.
          const handle = page.getByRole("button", { name: "Details" });
          if (await handle.isVisible()) await handle.click();
          await page.getByRole("button", { name: "Turn around" }).click();
          if (await handle.isVisible()) await handle.click();
        }
        // The sheet is measured and the camera settles just after the first draw.
        await page.waitForTimeout(600);
        const box = await figure(page);
        expect(await covering(page, box), side).toEqual([]);
        // The shoes stand above the sheet, and each control keeps a full target.
        if (width < 900) expect(box.bottom).toBeLessThan((await page.locator(".today__panel").boundingBox())!.y);
        for (const control of await page.locator(".conditions, .today__handle:visible, .stage__controls button:visible").all()) {
          const at = (await control.boundingBox())!;
          expect(Math.min(at.width, at.height)).toBeGreaterThanOrEqual(44);
        }
        await page.screenshot({ path: info.outputPath(`${side}.png`) });
        if (process.env.TODAY_SHOTS) await page.screenshot({ path: `${process.env.TODAY_SHOTS}/${width}x${height}-${colorScheme}-${side}.png` });
      }
    });
  }
}
