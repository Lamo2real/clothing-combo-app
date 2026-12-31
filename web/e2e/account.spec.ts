import { accessible, expect, goTo, openToday, test } from "./helpers";

test("signs out, and back in", async ({ page }) => {
  await openToday(page);
  await goTo(page, "Account");
  await expect(page.getByRole("heading", { name: "Account", level: 1 })).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Dressed for the day." })).toBeVisible();
  await accessible(page);
  await page.getByRole("button", { name: "Create account" }).click();
  await accessible(page);
  await page.getByRole("button", { name: "I have an account" }).click();
  await page.getByLabel("Email").fill("someone@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Demo-pass-123");
  await page.getByRole("button", { name: "Sign in" }).click();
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
  await expect(page.getByRole("heading", { name: "Dressed for the day." })).toBeVisible();
});
