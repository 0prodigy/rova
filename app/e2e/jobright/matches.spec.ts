import { expect, test } from "@playwright/test";

test("/jobright/matches lists job cards", async ({ page }) => {
  await page.goto("/jobright/matches");
  await expect(page.getByTestId("matches-page")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Matches/i })).toBeVisible();
  // at least one job card from the mock backend
  await expect(page.getByTestId("job-card").first()).toBeVisible();
});

test("/jobright/matches has filters", async ({ page }) => {
  await page.goto("/jobright/matches");
  await expect(page.getByText(/Remote/i).first()).toBeVisible();
  await expect(page.getByText(/Level/i).first()).toBeVisible();
});
