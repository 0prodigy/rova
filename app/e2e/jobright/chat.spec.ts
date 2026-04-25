import { expect, test } from "@playwright/test";

test("/jobright/chat renders the Orion sidebar", async ({ page }) => {
  await page.goto("/jobright/chat");
  await expect(page.getByTestId("chat-page")).toBeVisible();
  await expect(page.getByTestId("chat-sidebar")).toBeVisible();
  await expect(page.getByTestId("chat-input")).toBeVisible();
});
