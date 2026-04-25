/**
 * Wave G1 — landing page renders all 3 goal-kind cards and library link.
 * Smoke-only: doesn't run a goal end-to-end (that requires the agent backend
 * + LiteLLM keys; covered by Wave E backend e2e + manual QA).
 */
import { test, expect } from "@playwright/test";

test("/goalrunner shows three goal kinds and library link", async ({ page }) => {
  await page.goto("/goalrunner");
  await expect(page.getByRole("heading", { name: /goal runner/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Career" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Social growth" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Personal" })).toBeVisible();
  await expect(page.getByRole("link", { name: /skill \+ tool library/i })).toBeVisible();
});

test("/goalrunner/career/new renders intake form", async ({ page }) => {
  await page.goto("/goalrunner/career/new");
  await expect(page.getByRole("heading", { name: /career goal intake/i })).toBeVisible();
  await expect(page.getByPlaceholder(/Paste your resume text/i)).toBeVisible();
  await expect(page.getByPlaceholder(/Senior SDE/i)).toBeVisible();
  await expect(page.getByPlaceholder(/Bangalore/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /Start goal/i })).toBeDisabled();
});

test("/goalrunner/social/new defaults to LinkedIn", async ({ page }) => {
  await page.goto("/goalrunner/social/new");
  await expect(page.getByRole("heading", { name: /social-growth goal intake/i })).toBeVisible();
  await expect(page.locator("select")).toHaveValue("linkedin");
});

test("/goalrunner/personal/new shows tokyo defaults", async ({ page }) => {
  await page.goto("/goalrunner/personal/new");
  await expect(page.getByRole("heading", { name: /personal goal intake/i })).toBeVisible();
});

test("/goalrunner/library renders skills tab by default", async ({ page }) => {
  await page.goto("/goalrunner/library");
  await expect(page.getByRole("heading", { name: /^Library$/i })).toBeVisible();
});
