import { expect, test } from "@playwright/test";

test("/jobright/networking lists contacts with outreach button", async ({ page }) => {
  await page.goto("/jobright/networking");
  await expect(page.getByTestId("networking-page")).toBeVisible();
  await expect(page.getByRole("button", { name: /Draft outreach message/i }).first()).toBeVisible();
});
