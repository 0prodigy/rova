import { expect, test } from "@playwright/test";

test("/jobright/onboarding renders 4-step wizard", async ({ page }) => {
  await page.goto("/jobright/onboarding");
  await expect(page.getByTestId("jobright-onboarding")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Get started/i })).toBeVisible();
  await expect(page.getByText(/Step 1/i)).toBeVisible();
  await expect(page.getByTestId("resume-file-input")).toBeVisible();
});
