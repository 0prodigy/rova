/**
 * E2E — Compose page writes to the unified approval_queue
 *
 * Blocker #5 from audit 2026-04-24: the Compose page previously wrote to the
 * legacy `posts` table (status=pending_approval). We now write to
 * `approval_queue` via POST /api/compose/approval so everything surfaces in
 * /dashboard/approvals.
 *
 * This spec mocks the AI generate endpoint, clicks Approve, then asserts
 * POST /api/compose/approval was hit with the generated content. We also
 * verify that /dashboard/approvals lists the new row (via a GET stub).
 *
 * Run: npx playwright test e2e/compose-unified-approval.spec.ts
 */

import { test, expect } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

test.describe("Compose → unified approval_queue", () => {
  test("Approve on a generated post posts to /api/compose/approval and appears in approvals", async ({
    page,
  }) => {
    // Connected account stub so platform dropdown is populated.
    await page.route("**/api/accounts", (r) =>
      r.fulfill({
        json: {
          accounts: [
            {
              id: "acct-1",
              platform: "linkedin",
              platform_username: "demo",
              insights_status: "complete",
            },
          ],
        },
      })
    );

    // Stub the generate endpoint.
    await page.route("**/api/generate/post", (r) =>
      r.fulfill({
        json: {
          generated: [
            {
              content: "Unified approval queue: one inbox for drafts and agent actions.",
              explanation: "Concise, on-message.",
            },
          ],
        },
      })
    );

    // Capture the compose approval call.
    let composeApprovalBody: unknown = null;
    await page.route("**/api/compose/approval", (r) => {
      try {
        composeApprovalBody = JSON.parse(r.request().postData() ?? "{}");
      } catch {
        composeApprovalBody = null;
      }
      r.fulfill({
        status: 201,
        json: {
          approval: {
            id: "q-compose-1",
            status: "pending",
            action_type: "post_publish",
            platform: "linkedin",
            draft_content:
              "Unified approval queue: one inbox for drafts and agent actions.",
            created_at: new Date().toISOString(),
          },
        },
      });
    });

    // Stub the approvals list so the subsequent assertion on /dashboard/approvals
    // sees our new row.
    await page.route("**/api/agent/approvals*", (r) => {
      const url = r.request().url();
      if (url.includes("count=only")) {
        r.fulfill({ json: { count: 1 } });
        return;
      }
      r.fulfill({
        json: {
          items: [
            {
              id: "q-compose-1",
              run_id: null,
              step_id: null,
              action_type: "post_publish",
              status: "pending",
              draft_content:
                "Unified approval queue: one inbox for drafts and agent actions.",
              platform: "linkedin",
              target_handle: null,
              target_url: null,
              reasoning: "Generated from user topic via Compose.",
              action_payload: {},
              platform_result: null,
              expires_at: null,
              created_at: new Date().toISOString(),
              reviewed_at: null,
              reviewer_note: null,
            },
          ],
        },
      });
    });

    // Stub the supabase auth user fetch.
    await page.route("**/auth/v1/user**", (r) =>
      r.fulfill({
        json: {
          id: "00000000-0000-0000-0000-000000000002",
          email: "compose-tester@example.com",
          aud: "authenticated",
          role: "authenticated",
        },
      })
    );

    await page.goto(`${BASE}/dashboard/compose`);

    // Skip if dashboard requires real auth in this env.
    try {
      await page.waitForSelector("text=/Generate New/i", { timeout: 4000 });
    } catch {
      test.skip(
        true,
        "Dashboard requires auth; set NEXT_PUBLIC_ROVA_DEV_PREVIEW=1 to run this spec."
      );
    }

    // Switch to "Generate New" tab.
    await page.getByRole("button", { name: /generate new/i }).click();

    // Type a topic and generate.
    await page
      .getByPlaceholder(/enter a topic/i)
      .fill("unified approval queue");
    await page.getByRole("button", { name: /^generate$/i }).click();

    // Wait for the generated card to appear.
    await expect(
      page.getByText("Unified approval queue: one inbox")
    ).toBeVisible();

    // Click Approve on the generated card.
    await page.getByRole("button", { name: /^approve$/i }).click();

    // Assert the compose/approval endpoint was called.
    await page.waitForTimeout(400);
    expect(composeApprovalBody).not.toBeNull();
    expect(composeApprovalBody).toMatchObject({
      platform: "linkedin",
      source: "ai_generated",
      content: expect.stringContaining("Unified approval queue"),
    });

    // Success banner visible.
    await expect(page.getByText(/sent to approval queue/i)).toBeVisible();

    // Navigate to /dashboard/approvals and confirm the row appears.
    await page.goto(`${BASE}/dashboard/approvals`);
    await expect(
      page.getByText("Unified approval queue: one inbox")
    ).toBeVisible({ timeout: 6000 });
  });
});
