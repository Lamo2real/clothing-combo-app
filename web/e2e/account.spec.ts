import { accessible, expect, goTo, openToday, test } from "./helpers";

test("signs out, and back in", async ({ page }) => {
  await openToday(page);
  await goTo(page, "Account");
  await expect(page.getByRole("heading", { name: "Account", level: 1 })).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("heading", { name: "Wardrobe", level: 1 })).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Create account" }).click();
  await accessible(page);
  await page.getByRole("button", { name: "I have an account" }).click();
  await page.getByLabel("Email").fill("someone@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Demo-pass-123");
  await page.getByRole("button", { name: "Log in" }).click();
  await goTo(page, "Wardrobe");
  await expect(page.getByText("63 pieces")).toBeVisible();
});

test("deletes the account after the password is given again", async ({ page }) => {
  await openToday(page);
  await goTo(page, "Account");
  await page.getByRole("button", { name: "Delete account" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("checkbox").check();
  await expect(sheet.getByRole("button", { name: "Delete my account" })).toBeDisabled();
  // In the demo, the word "wrong" is the wrong password.
  await sheet.getByLabel("Your password").fill("wrong");
  await accessible(page);
  await sheet.getByRole("button", { name: "Delete my account" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("That password is not right.");
  await sheet.getByLabel("Your password").fill("Demo-pass-123");
  await sheet.getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByRole("heading", { name: "Wardrobe", level: 1 })).toBeVisible();
});

test("an admin sees who uses the app, adds someone and pauses someone", async ({ page }) => {
  await openToday(page);
  await goTo(page, "Account");
  await page.getByRole("button", { name: "People" }).click();
  await expect(page.getByRole("heading", { name: "People", level: 1 })).toBeVisible();
  await expect(page.getByText("4 people")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Account" }).filter({ visible: true })).toHaveAttribute("aria-current", "page");
  await accessible(page);
  // A long address never makes the page scroll sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByLabel("Their email")).toBeFocused();
  await accessible(page);
  await page.getByLabel("Their email").fill("new.person@example.com");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText("5 people")).toBeVisible();

  await page.getByRole("button", { name: /^jonas/ }).click();
  await accessible(page);
  await page.getByRole("button", { name: /^Pause account/ }).click();
  await expect(page.getByRole("button", { name: /^Resume account/ })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: /^jonas.*Paused$/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "People", level: 1 })).toBeVisible();
});
