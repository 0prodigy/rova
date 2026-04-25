import { expect, test } from "@playwright/test";

test("/jobright/interview-prep renders inputs + run button", async ({ page }) => {
  await page.goto("/jobright/interview-prep");
  await expect(page.getByTestId("interview-prep-page")).toBeVisible();
  await expect(page.getByRole("button", { name: /Run mock interview/i })).toBeVisible();
});
