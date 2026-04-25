import { expect, test } from "@playwright/test";

test("/jobright/digest renders three sections", async ({ page }) => {
  await page.goto("/jobright/digest");
  await expect(page.getByTestId("digest-page")).toBeVisible();
  await expect(page.getByRole("heading", { name: /top 5 matches/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Follow-ups due today/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Interviews this week/i })).toBeVisible();
});
