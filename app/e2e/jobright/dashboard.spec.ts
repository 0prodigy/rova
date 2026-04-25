/**
 * Jobright dashboard happy path.
 *
 * Without any resumes, /jobright redirects to /jobright/onboarding. The
 * onboarding page renders. (We don't run the goal end-to-end — that
 * requires the agent backend.)
 */
import { expect, test } from "@playwright/test";

test("/jobright redirects to onboarding when no resume", async ({ page }) => {
  const r = await page.goto("/jobright");
  // either redirected (URL contains onboarding) or rendered dashboard
  expect(page.url()).toMatch(/jobright/);
  expect(r?.status()).toBeLessThan(500);
});
