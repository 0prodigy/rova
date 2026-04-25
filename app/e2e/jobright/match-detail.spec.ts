import { expect, test } from "@playwright/test";

test("/jobright/matches/[jobId] renders detail with action buttons", async ({ page }) => {
  await page.goto("/jobright/matches/m_001");
  await expect(page.getByTestId("match-detail")).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole("button", { name: /Tailor my resume/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Generate cover letter/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Find connections/i })).toBeVisible();
});
