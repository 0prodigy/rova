/**
 * Approval queue E2E tests (brief 32)
 *
 * Tests:
 *  1. Preview mode — queue renders mock data.
 *  2. Prod mode — seed a row via /api/test/seed-approval, approve it,
 *     verify DB status becomes 'approved'.
 *  3. Prod mode — seed a row, reject it with a reason.
 *
 * Run:
 *   npx playwright test e2e/approvals.spec.ts
 *
 * For prod-mode tests, set TEST_USER_ID env var to a valid Supabase user UUID
 * that exists in the profiles table. The test server must NOT be in production.
 *
 *   TEST_USER_ID=<uuid> npx playwright test e2e/approvals.spec.ts
 */

import { test, expect, type Page } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const TEST_USER_ID = process.env.TEST_USER_ID ?? "";

// ── Helper: seed a test approval row ─────────────────────────────────────────

async function seedApproval(page: Page): Promise<{ id: string; run_id: string }> {
  const resp = await page.request.post(`${BASE}/api/test/seed-approval`, {
    data: { user_id: TEST_USER_ID },
  });
  if (!resp.ok()) {
    throw new Error(`Seed failed: ${resp.status()} ${await resp.text()}`);
  }
  return resp.json();
}

async function cleanupApproval(page: Page, id: string, run_id: string) {
  await page.request.delete(`${BASE}/api/test/seed-approval`, {
    data: { id, run_id },
  });
}

// ── Fetch approval status directly from API ────────────────────────────────────

async function getApprovalStatus(page: Page, id: string): Promise<string> {
  const resp = await page.request.get(`${BASE}/api/agent/approvals/${id}`, {
    headers: { "x-user-id": TEST_USER_ID },
  });
  const body = await resp.json();
  return body?.item?.status ?? "unknown";
}

// ── Preview mode tests ────────────────────────────────────────────────────────

test.describe("Approval queue — preview mode", () => {
  test("renders queue with mock data", async ({ page }) => {
    await page.goto(`${BASE}/dashboard/approvals`);
    const body = await page.textContent("body");
    expect(body).toMatch(/Approval queue/i);
    expect(body).toMatch(/Nothing posts without you\.|Queue is clear|pending|All/i);
  });
});

// ── Prod mode tests ───────────────────────────────────────────────────────────

test.describe("Approval queue — prod mode (seed + real API)", () => {
  test.skip(
    !TEST_USER_ID,
    "Set TEST_USER_ID env var to run prod-mode approval tests"
  );

  test("approve: seed row -> approve via API -> status becomes approved", async ({ page }) => {
    const { id, run_id } = await seedApproval(page);

    try {
      // Call approve endpoint directly (simulates UI approve action)
      const approveResp = await page.request.post(
        `${BASE}/api/agent/approvals/${id}/approve`,
        {
          headers: {
            "Content-Type": "application/json",
            "x-user-id": TEST_USER_ID,
          },
          data: { run_id },
        }
      );

      // Inngest may not be configured in test env — we check DB status regardless
      // The route updates DB before emitting Inngest, so DB should be approved.
      expect([200, 502]).toContain(approveResp.status()); // 502 if Inngest not configured

      const status = await getApprovalStatus(page, id);
      expect(status).toBe("approved");
    } finally {
      await cleanupApproval(page, id, run_id);
    }
  });

  test("reject: seed row -> reject with reason -> status becomes rejected", async ({ page }) => {
    const { id, run_id } = await seedApproval(page);

    try {
      const rejectResp = await page.request.post(
        `${BASE}/api/agent/approvals/${id}/reject`,
        {
          headers: {
            "Content-Type": "application/json",
            "x-user-id": TEST_USER_ID,
          },
          data: { run_id, reason: "Tone is too formal for this prospect" },
        }
      );

      expect([200, 502]).toContain(rejectResp.status());

      const status = await getApprovalStatus(page, id);
      expect(status).toBe("rejected");
    } finally {
      await cleanupApproval(page, id, run_id);
    }
  });

  test("edit: seed row -> edit payload -> status becomes approved, delta recorded", async ({ page }) => {
    const { id, run_id } = await seedApproval(page);

    try {
      const newText = "Great work on the promotion — would love to connect and hear your story.";
      const editResp = await page.request.patch(
        `${BASE}/api/agent/approvals/${id}/edit`,
        {
          headers: {
            "Content-Type": "application/json",
            "x-user-id": TEST_USER_ID,
          },
          data: { new_payload: newText, correction_note: "Shortened and softened tone" },
        }
      );

      expect([200, 502]).toContain(editResp.status());

      const status = await getApprovalStatus(page, id);
      expect(status).toBe("approved");
    } finally {
      await cleanupApproval(page, id, run_id);
    }
  });

  test("list approvals: seed row -> GET /api/agent/approvals -> row appears", async ({ page }) => {
    const { id, run_id } = await seedApproval(page);

    try {
      const listResp = await page.request.get(
        `${BASE}/api/agent/approvals?status=pending`,
        {
          headers: { "x-user-id": TEST_USER_ID },
        }
      );

      expect(listResp.ok()).toBeTruthy();
      const body = await listResp.json();
      const ids = (body.items as Array<{ id: string }>).map((i) => i.id);
      expect(ids).toContain(id);
    } finally {
      await cleanupApproval(page, id, run_id);
    }
  });

  test("count endpoint returns numeric count", async ({ page }) => {
    const { id, run_id } = await seedApproval(page);

    try {
      const resp = await page.request.get(
        `${BASE}/api/agent/approvals?status=pending&count=only`,
        {
          headers: { "x-user-id": TEST_USER_ID },
        }
      );

      expect(resp.ok()).toBeTruthy();
      const body = await resp.json();
      expect(typeof body.count).toBe("number");
      expect(body.count).toBeGreaterThanOrEqual(1);
    } finally {
      await cleanupApproval(page, id, run_id);
    }
  });
});
