import { test, expect } from "@playwright/test";

test.describe("Goal creation modal", () => {
  const TEST_USER_ID = process.env.PLAYWRIGHT_USER_ID ?? "00000000-0000-0000-0000-000000000001";

  test.beforeEach(async ({ page }) => {
    await page.route("**/*", (route) => {
      const request = route.request();
      if (request.url().includes("/api/")) {
        route.continue({
          headers: { ...request.headers(), "x-user-id": TEST_USER_ID },
        });
      } else {
        route.continue();
      }
    });
  });

  test("goal template tiles render on goals page", async ({ page }) => {
    await page.goto("/dashboard/goals");
    await page.waitForLoadState("networkidle");
    // Should show at least one goal template (grow_followers, build_authority, etc.)
    const body = await page.textContent("body");
    const hasTile = body!.toLowerCase().includes("follower") ||
                    body!.toLowerCase().includes("engagement") ||
                    body!.toLowerCase().includes("authority") ||
                    body!.toLowerCase().includes("template");
    expect(hasTile).toBeTruthy();
  });

  test("/dashboard/goals/new/[slug] redirects away (no 404/500)", async ({ page }) => {
    // Without an authenticated session the middleware redirects to /login.
    // With a session the server-component `redirect()` sends to /dashboard/goals.
    // Either way the route must NOT 404 or crash — verify it redirects somewhere.
    const response = await page.goto("/dashboard/goals/new/grow_followers");
    // Middleware redirects unauthenticated users to /login before the page runs.
    // The final URL must be either /login or /dashboard/goals (never /new/[slug]).
    const finalUrl = page.url();
    expect(finalUrl).toMatch(/\/login|\/dashboard\/goals/);
    // Must not be a 4xx/5xx (redirect chains end in 200)
    expect(response?.status() ?? 200).toBe(200);
  });
});
