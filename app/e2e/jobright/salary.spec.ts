import { expect, test } from "@playwright/test";

test("/jobright/salary renders comp table and negotiation CTA", async ({ page }) => {
  await page.goto("/jobright/salary");
  await expect(page.getByTestId("salary-page")).toBeVisible();
  await expect(page.getByRole("button", { name: /Negotiation script generator/i })).toBeVisible();
});
