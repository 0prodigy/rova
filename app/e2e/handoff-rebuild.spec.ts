/**
 * Handoff rebuild smoke tests (11b-v2)
 *
 * Verifies that each ported handoff screen renders its key content strings
 * when NEXT_PUBLIC_ROVA_DEV_PREVIEW=1 is set.
 *
 * Run:
 *   NEXT_PUBLIC_ROVA_DEV_PREVIEW=1 npx playwright test e2e/handoff-rebuild.spec.ts
 *
 * Requires the dev server running with the preview flag:
 *   NEXT_PUBLIC_ROVA_DEV_PREVIEW=1 npm run dev
 */

import { test, expect } from "@playwright/test";

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

test.describe("Handoff rebuild — preview mode", () => {
  test("Dashboard renders Agent observation feed", async ({ page }) => {
    await page.goto(`${BASE}/dashboard`);
    const body = await page.textContent("body");
    // Handoff-specific strings from Dashboard.jsx
    expect(body).toMatch(/observation feed/i);
    expect(body).toMatch(/Approval/i);
    expect(body).toMatch(/Proactive/i);
  });

  test("Analytics renders Performance & learning", async ({ page }) => {
    await page.goto(`${BASE}/dashboard/analytics`);
    const body = await page.textContent("body");
    expect(body).toMatch(/Performance & learning/i);
    expect(body).toMatch(/learned this week/i);
  });

  test("Trends renders Trend intelligence", async ({ page }) => {
    await page.goto(`${BASE}/dashboard/trends`);
    const body = await page.textContent("body");
    expect(body).toMatch(/Trend intelligence/i);
    expect(body).toMatch(/slow mornings/i);
  });

  test("Outreach renders LinkedIn outreach header", async ({ page }) => {
    await page.goto(`${BASE}/dashboard/outreach`);
    const body = await page.textContent("body");
    expect(body).toMatch(/Outreach/i);
    expect(body).toMatch(/Priya Raman/i);
  });

  test("Audience renders Audience intelligence", async ({ page }) => {
    await page.goto(`${BASE}/dashboard/audience`);
    const body = await page.textContent("body");
    expect(body).toMatch(/Audience intelligence/i);
    expect(body).toMatch(/Informational seekers/i);
  });

  test("Memory renders Agent memory", async ({ page }) => {
    await page.goto(`${BASE}/dashboard/agent/memory`);
    const body = await page.textContent("body");
    expect(body).toMatch(/Agent memory/i);
    expect(body).toMatch(/exclamation marks/i);
  });

  test("Approvals renders queue", async ({ page }) => {
    await page.goto(`${BASE}/dashboard/approvals`);
    const body = await page.textContent("body");
    expect(body).toMatch(/Approval queue/i);
    expect(body).toMatch(/Nothing posts without you/i);
  });

  test("Onboarding renders Pick one goal step", async ({ page }) => {
    await page.goto(`${BASE}/onboarding`);
    const body = await page.textContent("body");
    expect(body).toMatch(/Connect your platforms/i);
    expect(body).toMatch(/Rova · Setup/i);
  });

  test("Preview banner visible when flag is on", async ({ page }) => {
    await page.goto(`${BASE}/dashboard`);
    const body = await page.textContent("body");
    // Banner text
    expect(body).toMatch(/DEV PREVIEW/i);
  });
});
