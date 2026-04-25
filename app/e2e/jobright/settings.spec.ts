import { expect, test } from "@playwright/test";

test("/jobright/settings renders three sections", async ({ page }) => {
  await page.goto("/jobright/settings");
  await expect(page.getByTestId("settings-page")).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Resumes$/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Preferences$/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Notifications$/i })).toBeVisible();
});
