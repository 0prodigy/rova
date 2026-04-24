import { test, expect } from "@playwright/test";

test.describe("Landing page", () => {
  test("should load and show the hero section", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Rova|SocialClaw|social/i);
    // Landing page should exist and not be a blank 404
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
    expect(body!.length).toBeGreaterThan(100);
  });

  test("should have a navigation/CTA element", async ({ page }) => {
    await page.goto("/");
    // Check for any nav or hero content
    const hasNav = await page.locator("nav, header, [role='navigation']").count() > 0;
    const hasHero = await page.locator("h1, h2").count() > 0;
    expect(hasNav || hasHero).toBeTruthy();
  });
});
