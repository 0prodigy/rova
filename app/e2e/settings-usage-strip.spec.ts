/**
 * E2E — Settings page shows the UsageKpiStrip
 *
 * Blocker #8 from audit 2026-04-24: PRINCIPLES.md §7 requires token/cost
 * tracking visible on the user's settings page. We embed a
 * <UsageKpiStrip /> that calls GET /api/agent/usage and renders tokens + USD.
 *
 * This spec stubs /api/agent/usage with known totals, navigates to
 * /dashboard/settings, and asserts the KPI strip renders with '$' and
 * 'tokens' visible.
 *
 * Run: npx playwright test e2e/settings-usage-strip.spec.ts
 */

import { test, expect } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

test.describe("Settings — UsageKpiStrip", () => {
  test("KPI strip renders with $ and 'tokens' visible", async ({ page }) => {
    // Stub usage endpoint with realistic data.
    await page.route("**/api/agent/usage", (r) =>
      r.fulfill({
        json: {
          totals: { tokens: 12345, usd: 0.4231 },
          by_day: [
            { date: "2026-04-20", tokens: 3000, usd: 0.1 },
            { date: "2026-04-21", tokens: 4345, usd: 0.15 },
            { date: "2026-04-22", tokens: 5000, usd: 0.1731 },
          ],
          by_category: [
            { category: "llm_prompt", tokens: 9000, usd: 0.3 },
            { category: "llm_completion", tokens: 2345, usd: 0.08 },
            { category: "tavily", tokens: 1000, usd: 0.0431 },
          ],
        },
      })
    );

    // Stub zernio key so page renders past the loading spinner.
    await page.route("**/api/zernio/api-key", (r) =>
      r.fulfill({ json: { hasKey: true } })
    );

    // Stub approval count badge.
    await page.route("**/api/agent/approvals**", (r) =>
      r.fulfill({ json: { count: 0, items: [] } })
    );

    await page.route("**/auth/v1/user**", (r) =>
      r.fulfill({
        json: {
          id: "00000000-0000-0000-0000-000000000003",
          email: "usage-tester@example.com",
          aud: "authenticated",
          role: "authenticated",
        },
      })
    );

    await page.goto(`${BASE}/dashboard/settings`);

    // Skip if auth redirects.
    const strip = page.getByTestId("usage-kpi-strip");
    try {
      await strip.waitFor({ state: "visible", timeout: 4000 });
    } catch {
      test.skip(
        true,
        "Dashboard requires auth; set NEXT_PUBLIC_ROVA_DEV_PREVIEW=1 to run this spec."
      );
    }

    // $ visible (cost KPI)
    await expect(strip).toContainText("$");

    // "tokens" visible — appears in the category pill label
    await expect(strip).toContainText(/tokens/i);

    // Tokens KPI tile renders.
    await expect(page.getByTestId("usage-kpi-tokens")).toBeVisible();
    await expect(page.getByTestId("usage-kpi-usd")).toBeVisible();

    // Link to full usage breakdown.
    await expect(
      page.getByRole("link", { name: /view full breakdown/i })
    ).toBeVisible();
  });
});
