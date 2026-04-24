/**
 * Rova rebrand smoke test
 * Asserts "Rova" appears and "SocialClaw" does not appear on landing + dashboard shell.
 *
 * Run:
 *   npx playwright test e2e/rebrand.spec.ts
 *
 * Requires the dev server running at http://localhost:3000
 * or set PLAYWRIGHT_BASE_URL to point to a running instance.
 */

import { test, expect } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

test.describe("Rova rebrand smoke tests", () => {
  test("Landing page says Rova, not SocialClaw", async ({ page }) => {
    await page.goto(BASE);

    // Page title must contain Rova
    await expect(page).toHaveTitle(/Rova/i);

    // Body text must contain Rova
    const body = await page.textContent("body");
    expect(body).toMatch(/Rova/i);

    // SocialClaw must NOT appear anywhere in body text
    expect(body).not.toMatch(/SocialClaw/i);
  });

  test("Dashboard page says Rova, not SocialClaw", async ({ page }) => {
    // Dashboard is behind auth; navigate and check the page shell
    // (auth guard will redirect to /login, which also carries Rova branding)
    await page.goto(`${BASE}/dashboard`);

    // Give the page time to settle
    await page.waitForLoadState("domcontentloaded");

    const body = await page.textContent("body");

    // Either on login or dashboard, Rova should appear
    expect(body).toMatch(/Rova/i);

    // SocialClaw must NOT appear
    expect(body).not.toMatch(/SocialClaw/i);
  });
});
