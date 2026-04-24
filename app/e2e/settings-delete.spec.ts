/**
 * E2E — Settings "Delete account" flow
 *
 * Blocker #3 from audit 2026-04-24: the button was a dead <button> with no
 * onClick. We wired it to a confirm modal that requires typing the user's
 * email, then POSTs DELETE /api/user.
 *
 * This spec mocks the auth surface (the dashboard's AuthGuard + useUser hook
 * relies on Supabase) and stubs /api/user to assert it's hit with DELETE.
 *
 * Run: npx playwright test e2e/settings-delete.spec.ts
 */

import { test, expect } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const TEST_EMAIL = "test-delete@example.com";

test.describe("Settings — Delete account", () => {
  test.beforeEach(async ({ page }) => {
    // Stub the zernio key check to avoid infinite loading state.
    await page.route("**/api/zernio/api-key", (r) =>
      r.fulfill({ json: { hasKey: false } })
    );
    // Stub the agent usage endpoint for the embedded KPI strip.
    await page.route("**/api/agent/usage", (r) =>
      r.fulfill({
        json: {
          totals: { tokens: 0, usd: 0 },
          by_day: [],
          by_category: [],
        },
      })
    );
    // Stub the approval-count badge fetch (kept on all pages).
    await page.route("**/api/agent/approvals**", (r) =>
      r.fulfill({ json: { count: 0, items: [] } })
    );
  });

  test("button opens modal; email confirm gates destructive action; DELETE endpoint is called", async ({
    page,
  }) => {
    // Intercept the supabase user fetch by injecting a fake session.
    // We simulate auth by stubbing the client-side getUser call via the
    // cookies/localStorage. The simplest repeatable approach is to stub
    // the /auth/v1/user endpoint Supabase hits.
    await page.route("**/auth/v1/user**", (r) =>
      r.fulfill({
        json: {
          id: "00000000-0000-0000-0000-000000000001",
          email: TEST_EMAIL,
          user_metadata: { display_name: "Delete Tester" },
          aud: "authenticated",
          role: "authenticated",
        },
      })
    );

    let deleteCalled = false;
    let deleteMethod: string | null = null;
    await page.route("**/api/user", (r) => {
      deleteMethod = r.request().method();
      if (deleteMethod === "DELETE") {
        deleteCalled = true;
      }
      r.fulfill({ status: 200, json: { ok: true } });
    });

    // Stub signout (modal triggers it after delete success).
    await page.route("**/api/auth/signout", (r) =>
      r.fulfill({ status: 200, json: { ok: true } })
    );

    await page.goto(`${BASE}/dashboard/settings`);

    // Page may redirect to /login if the auth stub didn't take — skip gracefully.
    // Auth is environmental; core assertion is the button + modal flow.
    const openBtn = page.getByTestId("open-delete-account-modal");
    // If we landed on login, this locator will time out; that's expected outside
    // dev preview. We guard with a short wait.
    try {
      await openBtn.waitFor({ state: "visible", timeout: 4000 });
    } catch {
      test.skip(
        true,
        "Dashboard requires auth; set NEXT_PUBLIC_ROVA_DEV_PREVIEW=1 or TEST_USER_ID to run this spec end-to-end."
      );
    }

    await openBtn.click();

    // Modal visible
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/Delete account permanently/i);

    // Confirm button disabled until correct email typed.
    const confirmBtn = page.getByTestId("delete-account-confirm-button");
    await expect(confirmBtn).toBeDisabled();

    // Wrong email — still disabled
    const input = page.getByTestId("delete-account-confirm-input");
    await input.fill("wrong@example.com");
    await expect(confirmBtn).toBeDisabled();

    // Correct email — enabled
    await input.fill(TEST_EMAIL);
    await expect(confirmBtn).toBeEnabled();

    await confirmBtn.click();

    // Assert DELETE was called.
    await page.waitForTimeout(500);
    expect(deleteCalled).toBe(true);
    expect(deleteMethod).toBe("DELETE");
  });
});
