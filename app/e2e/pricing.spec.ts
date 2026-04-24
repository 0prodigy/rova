/**
 * E2E: Pricing page — Playwright
 *
 * Tests:
 * 1. /dashboard/pricing renders 3 tier cards (launch, growth, scale).
 * 2. Currency pill is present and can be toggled INR ↔ USD.
 * 3. Yearly billing toggle shows ×10 monthly price.
 * 4. Launch card CTA reads "Start 7-day trial"; Growth and Scale read "Subscribe".
 *
 * Prerequisites:
 *   - Dev server running at http://localhost:3000
 *   - Bypass auth by setting x-user-id header (dev fallback in lib/auth.ts)
 *   - run: npx playwright test e2e/pricing.spec.ts
 */

import { test, expect } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

// We bypass real auth by injecting the dev fallback header via extra HTTP headers.
// In a real CI env, set PLAYWRIGHT_TEST_USER_ID to a seeded test user UUID.
const TEST_USER_ID = process.env.PLAYWRIGHT_TEST_USER_ID ?? "00000000-0000-0000-0000-000000000001";

test.describe("Pricing page", () => {
  test.use({
    extraHTTPHeaders: {
      "x-user-id": TEST_USER_ID,
    },
  });

  test("renders 3 tier cards", async ({ page }) => {
    await page.goto(`${BASE}/dashboard/pricing`);

    // Wait for cards to appear (they render after geo/subscription fetch).
    await expect(page.getByTestId("tier-cards-grid")).toBeVisible({ timeout: 10_000 });

    for (const tier of ["launch", "growth", "scale"]) {
      await expect(page.getByTestId(`tier-card-${tier}`)).toBeVisible();
    }
  });

  test("currency pill toggles INR ↔ USD", async ({ page }) => {
    await page.goto(`${BASE}/dashboard/pricing`);
    await expect(page.getByTestId("tier-cards-grid")).toBeVisible({ timeout: 10_000 });

    const pill = page.getByTestId("currency-pill");
    await expect(pill).toBeVisible();

    // Click USD button.
    await pill.getByText("$ USD").click();

    // Price for Launch monthly in USD should be $19.
    await expect(page.getByTestId("price-launch")).toContainText("$19");

    // Click INR button.
    await pill.getByText("₹ INR").click();

    // Price for Launch monthly in INR should be ₹1,599.
    await expect(page.getByTestId("price-launch")).toContainText("1,599");
  });

  test("yearly toggle shows ×10 monthly price", async ({ page }) => {
    await page.goto(`${BASE}/dashboard/pricing`);
    await expect(page.getByTestId("tier-cards-grid")).toBeVisible({ timeout: 10_000 });

    // Ensure INR.
    const pill = page.getByTestId("currency-pill");
    await pill.getByText("₹ INR").click();

    // Verify monthly launch price.
    await expect(page.getByTestId("price-launch")).toContainText("1,599");

    // Toggle to yearly.
    await page.getByTestId("billing-toggle").click();

    // Yearly INR launch = 15,990 (1,599 × 10).
    await expect(page.getByTestId("price-launch")).toContainText("15,990");

    // USD yearly check.
    await pill.getByText("$ USD").click();
    // Yearly USD growth = $390 (39 × 10).
    await expect(page.getByTestId("price-growth")).toContainText("$390");
  });

  test("launch card CTA reads 'Start 7-day trial', others read 'Subscribe'", async ({ page }) => {
    await page.goto(`${BASE}/dashboard/pricing`);
    await expect(page.getByTestId("tier-cards-grid")).toBeVisible({ timeout: 10_000 });

    await expect(page.getByTestId("cta-launch")).toContainText("Start 7-day trial");
    await expect(page.getByTestId("cta-growth")).toContainText("Subscribe");
    await expect(page.getByTestId("cta-scale")).toContainText("Subscribe");
  });
});
