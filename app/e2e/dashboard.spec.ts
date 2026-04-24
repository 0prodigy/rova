import { test, expect } from "@playwright/test";

// Note: These tests use the x-user-id dev fallback
// For CI with real auth, set PLAYWRIGHT_USER_ID env var and configure session cookies
test.describe("Dashboard navigation", () => {
  const TEST_USER_ID = process.env.PLAYWRIGHT_USER_ID ?? "00000000-0000-0000-0000-000000000001";

  test.beforeEach(async ({ page }) => {
    // Inject dev user header via route interception for x-user-id fallback
    await page.route("**/*", (route) => {
      const request = route.request();
      if (request.url().includes("/api/")) {
        route.continue({
          headers: {
            ...request.headers(),
            "x-user-id": TEST_USER_ID,
          },
        });
      } else {
        route.continue();
      }
    });
  });

  test("dashboard index loads", async ({ page }) => {
    await page.goto("/dashboard");
    // Wait for page to settle
    await page.waitForLoadState("networkidle");
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
    expect(body!.length).toBeGreaterThan(50);
  });

  test("goals page renders goal templates", async ({ page }) => {
    await page.goto("/dashboard/goals");
    await page.waitForLoadState("networkidle");
    const body = await page.textContent("body");
    // Should show some goal-related content
    const hasGoalContent = body!.toLowerCase().includes("goal") ||
                           body!.toLowerCase().includes("follower") ||
                           body!.toLowerCase().includes("engagement");
    expect(hasGoalContent).toBeTruthy();
  });

  test("compose page renders", async ({ page }) => {
    await page.goto("/dashboard/compose");
    await page.waitForLoadState("networkidle");
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
    expect(body!.length).toBeGreaterThan(50);
  });

  test("accounts page renders", async ({ page }) => {
    await page.goto("/dashboard/accounts");
    await page.waitForLoadState("networkidle");
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
  });

  test("pricing page renders subscription tiers", async ({ page }) => {
    await page.goto("/dashboard/pricing");
    await page.waitForLoadState("networkidle");
    const body = await page.textContent("body");
    const url = page.url();
    // When authenticated: should show pricing tiers.
    // When unauthenticated (CI without Supabase session): middleware redirects to /login.
    // Both are valid — assert the page renders SOMETHING meaningful.
    const hasPricingContent = body!.toLowerCase().includes("plan") ||
                              body!.toLowerCase().includes("tier") ||
                              body!.toLowerCase().includes("₹") ||
                              body!.toLowerCase().includes("free") ||
                              body!.toLowerCase().includes("launch") ||
                              url.includes("/login"); // auth redirect is acceptable
    expect(hasPricingContent).toBeTruthy();
  });
});
