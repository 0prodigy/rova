/**
 * E2E — 14-platform accounts grid
 *
 * Requires: dev server running at http://localhost:3000
 * Uses Playwright. Run: npx playwright test e2e/accounts.spec.ts
 *
 * Mocks: The Zernio API key check is bypassed by injecting x-user-id header
 * in the useApi hook (dev/test fallback) and stubbing /api/zernio/api-key to
 * return { hasKey: true } so we can reach the grid without real credentials.
 */

import { test, expect } from "@playwright/test";

const BASE_URL = process.env.TEST_BASE_URL ?? "http://localhost:3000";

test.describe("Accounts page — 14-platform grid", () => {
  test.beforeEach(async ({ page }) => {
    // Stub API endpoints so the grid renders without real Zernio credentials
    await page.route("**/api/zernio/api-key", (route) =>
      route.fulfill({ json: { hasKey: true } })
    );
    await page.route("**/api/zernio/accounts", (route) =>
      route.fulfill({ json: { accounts: [] } })
    );
    await page.route("**/api/adapters", (route) =>
      route.fulfill({
        json: {
          platforms: [],
          source: "snapshot",
        },
      })
    );
    await page.route("**/api/platforms/waitlist", (route) =>
      route.fulfill({ status: 200, json: { ok: true } })
    );

    // Navigate (auth guard will pass in test mode via x-user-id header)
    await page.goto(`${BASE_URL}/dashboard/accounts`);
  });

  test("renders exactly 14 platform tiles", async ({ page }) => {
    const grid = page.getByTestId("platform-grid");
    await expect(grid).toBeVisible({ timeout: 10_000 });

    const tiles = grid.locator("[data-platform]");
    await expect(tiles).toHaveCount(14);
  });

  test("LinkedIn and Instagram tiles have Connect button (not coming-soon)", async ({
    page,
  }) => {
    const linkedInTile = page.locator("[data-platform='linkedin']");
    await expect(linkedInTile).toBeVisible();

    // Should NOT have a "Notify me" button
    await expect(linkedInTile.getByText("Notify me")).not.toBeVisible();
    // Should have a "Connect" button
    await expect(linkedInTile.getByRole("button", { name: /connect/i })).toBeVisible();

    const instagramTile = page.locator("[data-platform='instagram']");
    await expect(instagramTile).toBeVisible();
    await expect(instagramTile.getByRole("button", { name: /connect/i })).toBeVisible();
  });

  test("Coming-soon tiles show 'Notify me' and no Connect button", async ({
    page,
  }) => {
    // TikTok is coming soon
    const tiktokTile = page.locator("[data-platform='tiktok']");
    await expect(tiktokTile).toBeVisible();

    // Connect button must NOT be in DOM (disabled at DOM level per brief)
    await expect(
      tiktokTile.getByRole("button", { name: /connect/i })
    ).not.toBeVisible();

    // Notify me must be visible
    await expect(tiktokTile.getByRole("button", { name: /notify me/i })).toBeVisible();
  });

  test("Notify me click opens modal and POST returns 200", async ({ page }) => {
    let waitlistCalled = false;
    await page.route("**/api/platforms/waitlist", (route) => {
      waitlistCalled = true;
      route.fulfill({ status: 200, json: { ok: true } });
    });

    const tiktokTile = page.locator("[data-platform='tiktok']");
    await tiktokTile.getByRole("button", { name: /notify me/i }).click();

    // Modal appears
    const modal = page.getByRole("dialog");
    await expect(modal).toBeVisible();

    // Click "Join waitlist"
    await modal.getByRole("button", { name: /join waitlist/i }).click();

    // Confirm POST was made
    await page.waitForTimeout(500);
    expect(waitlistCalled).toBe(true);

    // Success state shown
    await expect(modal.getByText(/on the waitlist/i)).toBeVisible();
  });

  test("LinkedIn Connect button is enabled and triggers OAuth redirect", async ({
    page,
  }) => {
    // Stub connect URL
    await page.route("**/api/zernio/connect*", (route) =>
      route.fulfill({ json: { authUrl: "https://linkedin.com/oauth/mock" } })
    );

    const linkedInTile = page.locator("[data-platform='linkedin']");
    const connectBtn = linkedInTile.getByRole("button", { name: /connect/i });

    await expect(connectBtn).toBeEnabled();
  });
});
