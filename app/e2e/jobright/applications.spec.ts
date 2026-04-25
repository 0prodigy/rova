import { expect, test } from "@playwright/test";

test("/jobright/applications renders kanban with all 6 columns", async ({ page }) => {
  await page.goto("/jobright/applications");
  await expect(page.getByTestId("kanban-board")).toBeVisible();
  for (const status of ["saved", "applied", "interview", "offer", "rejected", "withdrawn"]) {
    await expect(page.getByTestId(`kanban-column-${status}`)).toBeVisible();
  }
});
