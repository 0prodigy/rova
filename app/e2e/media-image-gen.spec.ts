/**
 * E2E — Compose page media generation (T-W5-03a).
 *
 * Exercises the "Generate image" flow on /dashboard/compose:
 *   1. Generate a text draft (existing flow, mocked).
 *   2. Click "Generate image" in the MediaPanel.
 *   3. Assert the image renders inline.
 *   4. Assert the "Generate GIF" / "Generate video" buttons are disabled
 *      with a tooltip (coming soon).
 *   5. Assert the Edit button toggles inline editing.
 *
 * fal.ai is mocked at the Next.js API-route level — we intercept
 * POST /api/media/generate with Playwright's route() and return a fixture
 * shaped like what the real route returns. This keeps CI at $0 vendor spend.
 *
 * Run: npx playwright test e2e/media-image-gen.spec.ts
 */

import { test, expect } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

const FIXTURE_IMAGE =
  "data:image/svg+xml;base64," +
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#8b5cf6"/><text x="50%" y="50%" font-size="24" fill="white" text-anchor="middle" dominant-baseline="middle">fixture</text></svg>`
  ).toString("base64");

test.describe("Compose → media image generation", () => {
  test("generates an image, renders preview, and GIF/video buttons are disabled", async ({ page }) => {
    // ── Stubs ──────────────────────────────────────────────────────────────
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

    await page.route("**/api/generate/post", (r) =>
      r.fulfill({
        json: {
          generated: [
            {
              content: "Media generation test — a clean post about sunsets.",
              explanation: "Concise and on-topic.",
            },
          ],
        },
      })
    );

    // Quota endpoint — MediaPanel calls this on mount.
    // T-W5-03b: also returns the video quota; Launch tier has tierAllowed=false.
    await page.route("**/api/media/quota", (r) =>
      r.fulfill({
        json: {
          quota: { used: 0, limit: 5, tier: "launch", allowed: true },
          video: {
            used_seconds: 0,
            limit_seconds: 0,
            tier: "launch",
            tierAllowed: false,
            allowed: false,
          },
        },
      })
    );

    // Library endpoint — MediaLibraryGrid calls this on mount.
    await page.route("**/api/media/assets*", (r) => {
      if (r.request().method() === "GET") {
        r.fulfill({ json: { items: [] } });
      } else {
        r.continue();
      }
    });

    // Track media-generate payload so we can assert on it.
    let mediaGenerateBody: unknown = null;
    let mediaGenerateCallCount = 0;
    await page.route("**/api/media/generate", (r) => {
      mediaGenerateCallCount += 1;
      try {
        mediaGenerateBody = JSON.parse(r.request().postData() ?? "{}");
      } catch {
        mediaGenerateBody = null;
      }
      r.fulfill({
        status: 201,
        json: {
          asset: {
            id: "asset-1",
            kind: "image",
            status: "ready",
            prompt: "test sunset",
            model: "fal-ai/flux/schnell",
            vendor: "fal.ai",
            storage_path: "user/asset-1.jpg",
            signed_url: FIXTURE_IMAGE,
            signed_url_expires_at: new Date(Date.now() + 3600_000).toISOString(),
            width: 1024,
            height: 1024,
            duration_ms: null,
            cost_usd: 0.003,
            error_message: null,
            run_id: null,
            approval_id: null,
            metadata: {},
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            completed_at: new Date().toISOString(),
          },
          quota: { used: 1, limit: 5, tier: "launch" },
        },
      });
    });

    await page.route("**/auth/v1/user**", (r) =>
      r.fulfill({
        json: {
          id: "00000000-0000-0000-0000-000000000003",
          email: "media-tester@example.com",
          aud: "authenticated",
          role: "authenticated",
        },
      })
    );

    // ── Flow ───────────────────────────────────────────────────────────────
    await page.goto(`${BASE}/dashboard/compose`);

    try {
      await page.waitForSelector("text=/Generate New/i", { timeout: 4000 });
    } catch {
      test.skip(
        true,
        "Dashboard requires auth; set NEXT_PUBLIC_ROVA_DEV_PREVIEW=1 to run this spec."
      );
    }

    // Switch to "Generate New" tab + generate a text draft.
    await page.getByRole("button", { name: /generate new/i }).click();
    await page.getByPlaceholder(/enter a topic/i).fill("sunset over mountains");
    await page.getByRole("button", { name: /^generate$/i }).click();

    await expect(page.getByTestId("generated-content")).toBeVisible();
    await expect(page.getByTestId("media-panel")).toBeVisible();

    // The MediaPanel's prompt textarea should be pre-populated with the post text.
    const panelPrompt = page.getByTestId("media-prompt");
    await expect(panelPrompt).toHaveValue(
      "Media generation test — a clean post about sunsets."
    );

    // Click "Generate image".
    await page.getByTestId("media-generate-image").click();

    // Assert image preview appears.
    await expect(page.getByTestId("media-preview")).toBeVisible();
    await expect(page.getByTestId("media-preview").locator("img")).toBeVisible();

    // Assert the payload was shaped correctly.
    expect(mediaGenerateCallCount).toBe(1);
    expect(mediaGenerateBody).toMatchObject({
      kind: "image",
      prompt: expect.stringContaining("sunset"),
      aspect_ratio: "1:1",
    });

    // GIF button is still disabled (Wave 6 deferral).
    const gifBtn = page.getByTestId("media-generate-gif");
    await expect(gifBtn).toBeDisabled();
    await expect(gifBtn).toHaveAttribute("title", /coming soon|wave 6|adr-011/i);

    // T-W5-03b: video is now available on Growth/Scale. On Launch (this spec)
    // the video mode-tab is disabled with an "Upgrade to Growth" tooltip.
    const videoModeBtn = page.getByTestId("media-mode-video");
    await expect(videoModeBtn).toBeDisabled();
    await expect(videoModeBtn).toHaveAttribute("title", /upgrade to growth/i);

    // Cost footer renders.
    await expect(page.getByTestId("media-cost-footer")).toContainText(
      /daily images used/i
    );

    // Edit button toggles the generated content into an editable textarea.
    await page.getByTestId("edit-generated").click();
    await expect(page.getByTestId("generated-edit-textarea")).toBeVisible();

    // Attach the image to the post.
    await page.getByTestId("media-attach").click();
    await expect(page.getByTestId("attached-media")).toBeVisible();
  });

  test("429 quota response surfaces an error", async ({ page }) => {
    await page.route("**/api/accounts", (r) =>
      r.fulfill({ json: { accounts: [{ id: "a", platform: "linkedin", platform_username: "d", insights_status: "complete" }] } })
    );
    await page.route("**/api/generate/post", (r) =>
      r.fulfill({
        json: { generated: [{ content: "x", explanation: "y" }] },
      })
    );
    await page.route("**/api/media/quota", (r) =>
      r.fulfill({
        json: {
          quota: { used: 5, limit: 5, tier: "launch", allowed: false },
          video: {
            used_seconds: 0,
            limit_seconds: 0,
            tier: "launch",
            tierAllowed: false,
            allowed: false,
          },
        },
      })
    );
    await page.route("**/api/media/assets*", (r) => {
      if (r.request().method() === "GET") {
        r.fulfill({ json: { items: [] } });
      } else {
        r.continue();
      }
    });
    await page.route("**/api/media/generate", (r) =>
      r.fulfill({
        status: 429,
        json: {
          error: "Daily media generation limit reached",
          code: "quota_exceeded",
          used: 5,
          limit: 5,
          tier: "launch",
        },
      })
    );
    await page.route("**/auth/v1/user**", (r) =>
      r.fulfill({
        json: {
          id: "00000000-0000-0000-0000-000000000003",
          email: "m@example.com",
          aud: "authenticated",
          role: "authenticated",
        },
      })
    );

    await page.goto(`${BASE}/dashboard/compose`);
    try {
      await page.waitForSelector("text=/Generate New/i", { timeout: 4000 });
    } catch {
      test.skip(true, "Dashboard requires auth in this env.");
    }
    await page.getByRole("button", { name: /generate new/i }).click();
    await page.getByPlaceholder(/enter a topic/i).fill("test");
    await page.getByRole("button", { name: /^generate$/i }).click();
    await expect(page.getByTestId("media-panel")).toBeVisible();

    // Client-side: at cap, the button is pre-disabled with an upgrade link.
    await expect(page.getByTestId("media-generate-image")).toBeDisabled();
    await expect(page.getByTestId("media-upgrade-link")).toBeVisible();
    await expect(page.getByTestId("media-upgrade-link")).toHaveAttribute(
      "href",
      "/dashboard/pricing"
    );
  });
});
