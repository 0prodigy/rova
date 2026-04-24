/**
 * Conversational goal wizard — E2E.
 *
 * Scope: this spec drives the UI end-to-end with a deterministic mock of
 * `/api/goals/wizard/turn` so the test doesn't depend on Gemini availability.
 * The commit path (POST /api/goals → POST /api/profile/brand-voice →
 * POST /api/goals/activate) runs against the real backend. On CI/dev
 * without Supabase we stub those too, but the spec still asserts the JSON
 * shape the backend received — including `quiz_answers.needs_visuals`
 * (the soft contract with T-W5-03b).
 */

import { test, expect } from "@playwright/test";
import type { Route } from "@playwright/test";

const TEST_USER_ID = process.env.PLAYWRIGHT_USER_ID ?? "00000000-0000-0000-0000-000000000001";

/**
 * Derive the Supabase auth cookie name from the public URL.
 * `@supabase/ssr` stores sessions under `sb-<project-ref>-auth-token`.
 * Falls back to the current project ref when the env isn't available
 * (e.g. running playwright outside of `next dev` shell).
 */
function supabaseCookieName(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://<project-ref>.supabase.co";
  const ref = url.replace(/^https?:\/\//, "").split(".")[0];
  return `sb-${ref}-auth-token`;
}

// ── Fixtures ────────────────────────────────────────────────────────────────

const SCRIPTED_TURNS = [
  {
    kind: "question",
    question_id: "audience",
    text: "Who is your target audience?",
    description: "Tailors tone and topics.",
    suggestions: ["Early-stage founders", "Marketing leaders", "Developers"],
    is_optional: false,
    progress: { asked: 1, minimum: 3, maximum: 7 },
  },
  {
    kind: "question",
    question_id: "voice_tone",
    text: "How would you describe your brand voice?",
    description: "Drives every draft.",
    suggestions: ["Playful, direct", "Authoritative, calm", "Warm, casual"],
    is_optional: false,
    progress: { asked: 2, minimum: 3, maximum: 7 },
  },
  {
    kind: "question",
    question_id: "cadence",
    text: "How many posts per week?",
    description: "Budgets agent work.",
    suggestions: ["3", "5", "daily"],
    is_optional: true,
    progress: { asked: 3, minimum: 3, maximum: 7 },
  },
  {
    kind: "question",
    question_id: "constraints",
    text: "Anything to avoid?",
    description: "Keeps the agent inside your guardrails.",
    suggestions: ["No politics", "No client names"],
    is_optional: true,
    progress: { asked: 4, minimum: 3, maximum: 7 },
  },
  {
    kind: "question",
    question_id: "needs_visuals",
    text: "What kind of media should the agent attach?",
    description: "Image / gif / video / mixed / none.",
    suggestions: ["image", "gif", "video", "mixed", "none"],
    is_optional: false,
    progress: { asked: 5, minimum: 3, maximum: 7 },
  },
  {
    kind: "done",
    summary_markdown: "**Grow IG to 10,000 followers in 60 days** — visuals mixed.",
    spec: {
      goal_type: "grow_followers",
      target_description: "Grow Instagram to 10,000 followers in 60 days",
      platforms: ["instagram"],
      metric_name: "follower_count",
      target_value: 10000,
      target_timeframe: "60 days",
      audience: "Early-stage founders",
      voice: {
        tone: "Playful, direct",
        do: ["Keep it tight", "Lead with a hook"],
        dont: ["Corporate filler"],
        sample_posts: [],
      },
      cadence: { posts_per_week: 5 },
      constraints: ["No politics"],
      success_criteria: ["hit 10k"],
      needs_visuals: "mixed",
      quiz_answers: {
        audience: "Early-stage founders",
        voice_tone: "Playful, direct",
        cadence: "5",
        needs_visuals: "mixed",
      },
    },
  },
];

// ── Test ────────────────────────────────────────────────────────────────────

test.describe("Conversational goal wizard (T-W5-01)", () => {
  test.beforeEach(async ({ page }) => {
    // 1. Header-based middleware fallback (utils/supabase/middleware.ts
    //    accepts x-user-id when NODE_ENV !== "production").
    await page.setExtraHTTPHeaders({ "x-user-id": TEST_USER_ID });

    // 2. Install a fake Supabase session cookie so the client `useUser`
    //    hook reports a logged-in user (AuthGuard gate). @supabase/ssr's
    //    browser client reads `sb-<project-ref>-auth-token` from cookies.
    //    The session doesn't need to be valid — the server response to
    //    `auth.getUser()` is also mocked below.
    const fakeSession = {
      access_token: "e2e-fake-token",
      refresh_token: "e2e-fake-refresh",
      token_type: "bearer",
      expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
      expires_in: 3600,
      user: {
        id: TEST_USER_ID,
        aud: "authenticated",
        email: "e2e@example.com",
        role: "authenticated",
      },
    };
    await page.context().addCookies([
      {
        name: supabaseCookieName(),
        // Supabase stores the session as a stringified JSON array `[session]`.
        value: encodeURIComponent(JSON.stringify(fakeSession)),
        domain: "localhost",
        path: "/",
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      },
    ]);

    // 3. Intercept Supabase GoTrue `/auth/v1/user` so the validated user
    //    check returns our test user instead of failing the fake token.
    await page.route(/auth\/v1\/user/, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: TEST_USER_ID,
          aud: "authenticated",
          email: "e2e@example.com",
          role: "authenticated",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }),
      });
    });

    // 4. Add x-user-id to every outbound request (covers API calls the
    //    middleware/api routes read).
    await page.route("**/*", (route: Route) => {
      const req = route.request();
      return route.continue({
        headers: { ...req.headers(), "x-user-id": TEST_USER_ID },
      });
    });
  });

  test("end-to-end chat → confirm → agent run created with needs_visuals", async ({ page }) => {
    // Mock the wizard turn endpoint deterministically.
    let turnIdx = 0;
    await page.route("**/api/goals/wizard/turn", async (route) => {
      const turn = SCRIPTED_TURNS[Math.min(turnIdx, SCRIPTED_TURNS.length - 1)];
      turnIdx += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...turn, session_id: "test-session" }),
      });
    });

    // Capture what the commit flow posted so we can assert on it.
    const captured: {
      goals: unknown | null;
      brandVoice: unknown | null;
      activate: unknown | null;
    } = { goals: null, brandVoice: null, activate: null };

    await page.route("**/api/goals?**", async (route) => {
      // GET /api/goals?status=active — used by the wizard cap-check.
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ goals: [] }),
      });
    });

    await page.route("**/api/goals", async (route) => {
      const req = route.request();
      if (req.method() === "POST") {
        try {
          captured.goals = req.postDataJSON();
        } catch {
          captured.goals = req.postData();
        }
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ goal: { id: "goal-test-1" } }),
        });
      } else if (req.method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ goals: [] }),
        });
      } else {
        await route.continue();
      }
    });

    // Mock subscription to avoid server-side dependency.
    await page.route("**/api/subscription", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ subscription: null, tier: null }),
      });
    });

    await page.route("**/api/profile/brand-voice", async (route) => {
      captured.brandVoice = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
    });

    await page.route("**/api/goals/activate", async (route) => {
      captured.activate = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          goal_id: "goal-test-1",
          run_id: "run-test-42",
          agent_dispatched: true,
        }),
      });
    });

    // Avoid the 404 that would follow the redirect — stub the run page.
    await page.route("**/dashboard/agent/runs/run-test-42", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<html><body>stubbed run page run-test-42</body></html>",
      });
    });

    // 1. Deep-link into the wizard preselected with `grow_followers`.
    await page.goto("/dashboard/goals/new?goal_type=grow_followers");

    // 2. Seed the one-liner.
    const seedInput = page.getByTestId("wizard-seed-input");
    await seedInput.waitFor({ state: "visible", timeout: 10000 });
    await seedInput.fill("Grow my Instagram to 10,000 followers in 60 days");
    await page.getByTestId("wizard-seed-submit").click();

    // 3. First assistant question should appear within 3s.
    await expect(page.getByTestId("bubble-assistant").first()).toBeVisible({ timeout: 3000 });

    // Helper: answer current question
    const answerWith = async (text: string) => {
      const input = page.getByTestId("wizard-input");
      await input.waitFor({ state: "visible", timeout: 5000 });
      await input.fill(text);
      await page.getByTestId("wizard-send").click();
    };

    // 4. Answer Q1 via suggestion click.
    await page.getByTestId("wizard-suggestion-0").click();
    // Q2: suggestion click.
    await expect(page.getByTestId("bubble-assistant").nth(1)).toBeVisible({ timeout: 5000 });
    await page.getByTestId("wizard-suggestion-0").click();
    // Q3: type answer.
    await expect(page.getByTestId("bubble-assistant").nth(2)).toBeVisible({ timeout: 5000 });
    await answerWith("5");
    // Q4: skip (optional).
    await expect(page.getByTestId("bubble-assistant").nth(3)).toBeVisible({ timeout: 5000 });
    await page.getByTestId("wizard-skip").click();
    // Q5 needs_visuals: click "mixed" suggestion.
    await expect(page.getByTestId("bubble-assistant").nth(4)).toBeVisible({ timeout: 5000 });
    await page.getByTestId("wizard-suggestion-3").click(); // "mixed"

    // 5. Review card appears.
    const reviewCard = page.getByTestId("wizard-review-card");
    await expect(reviewCard).toBeVisible({ timeout: 5000 });

    // 6. Edit target_value to 8000.
    const tv = page.getByTestId("spec-target-value");
    await tv.fill("8000");

    // 7. Click "Start agent".
    await page.getByTestId("wizard-start-agent").click();

    // 8. The client should navigate to /dashboard/agent/runs/run-test-42
    await page.waitForURL(/\/dashboard\/agent\/runs\/run-test-42/, { timeout: 10000 });

    // 9. Assert the commit payload captured by our mocks.
    expect(captured.goals).toBeTruthy();
    const goalsBody = captured.goals as Record<string, unknown>;
    expect(goalsBody.goal_type).toBe("grow_followers");
    expect(goalsBody.target_value).toBe(8000); // overridden in review card
    expect(goalsBody.quiz_answers).toBeTruthy();
    const quizAnswers = goalsBody.quiz_answers as Record<string, string>;
    expect(quizAnswers.needs_visuals).toBe("mixed");
    expect(quizAnswers.audience).toBeTruthy();

    // Activate must carry the same quiz_answers (soft contract for agent).
    expect(captured.activate).toBeTruthy();
    const activateBody = captured.activate as Record<string, unknown>;
    const params = activateBody.params as Record<string, unknown>;
    const activateQuiz = params.quiz_answers as Record<string, string>;
    expect(activateQuiz.needs_visuals).toBe("mixed");
    expect(params.needs_visuals).toBe("mixed");

    // Brand voice text was sent (best-effort).
    expect(captured.brandVoice).toBeTruthy();
  });
});
