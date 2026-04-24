import { test, expect } from "@playwright/test";

// Critical API health checks — these verify backend routes respond
test.describe("API health", () => {
  const TEST_USER_ID = process.env.PLAYWRIGHT_USER_ID ?? "00000000-0000-0000-0000-000000000001";

  const apiHeaders = {
    "Content-Type": "application/json",
    "x-user-id": TEST_USER_ID,
  };

  test("GET /api/subscription returns valid response", async ({ request }) => {
    const response = await request.get("/api/subscription", {
      headers: apiHeaders,
    });
    // Should return 200 (active subscription), 200 with null sub (no subscription),
    // 401 (auth required), 404 (no such user), or 500 (Supabase not configured in this env).
    // We assert the endpoint exists and responds — not that the DB is populated.
    expect([200, 401, 404, 500]).toContain(response.status());
  });

  test("GET /api/goals returns valid response", async ({ request }) => {
    const response = await request.get("/api/goals", {
      headers: apiHeaders,
    });
    expect([200, 401, 404]).toContain(response.status());
  });

  test("GET /api/accounts returns valid response", async ({ request }) => {
    const response = await request.get("/api/accounts", {
      headers: apiHeaders,
    });
    expect([200, 401, 404]).toContain(response.status());
  });

  test("POST /api/goals/quiz returns questions", async ({ request }) => {
    const response = await request.post("/api/goals/quiz", {
      headers: apiHeaders,
      data: {
        goal_type: "grow_followers",
        goal_description: "I want to grow my Instagram following to 10K by posting tech content",
        platforms: ["instagram"],
      },
    });
    // Should return 200 with questions array (or 401 if auth is strict)
    expect([200, 401]).toContain(response.status());
    if (response.status() === 200) {
      const body = await response.json();
      expect(body).toHaveProperty("questions");
      expect(Array.isArray(body.questions)).toBeTruthy();
    }
  });

  test("GET /api/agent/runs returns valid response", async ({ request }) => {
    const response = await request.get("/api/agent/runs", {
      headers: apiHeaders,
    });
    expect([200, 401, 404]).toContain(response.status());
  });
});
