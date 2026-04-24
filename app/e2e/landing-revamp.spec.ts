import { test, expect } from "@playwright/test";

test.describe("Landing revamp (T-W5-04)", () => {
  test("hero primary CTA routes to /login?intent=signup", async ({ page }) => {
    await page.goto("/");
    const cta = page.getByTestId("hero-cta-primary");
    await expect(cta).toBeVisible();
    await cta.click();
    await page.waitForURL(/\/login\?intent=signup/);
    expect(page.url()).toContain("/login");
    expect(page.url()).toContain("intent=signup");
  });

  test("nav Sign in link routes to /login without intent", async ({ page }) => {
    await page.goto("/");
    const signIn = page.getByTestId("nav-signin");
    await expect(signIn).toBeVisible();
    await signIn.click();
    await page.waitForURL(/\/login(\?.*)?$/);
    expect(page.url()).toMatch(/\/login(\?.*)?$/);
    expect(page.url()).not.toContain("intent=");
  });

  test("login page shows 'Create your Rova account' on intent=signup", async ({
    page,
  }) => {
    await page.goto("/login?intent=signup");
    const heading = page.getByTestId("login-heading");
    await expect(heading).toHaveText("Create your Rova account");
  });

  test("login page shows 'Welcome back' without intent", async ({ page }) => {
    await page.goto("/login");
    const heading = page.getByTestId("login-heading");
    await expect(heading).toHaveText("Welcome back");
  });

  test("Terms of Service link renders /legal/terms", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("footer-terms").click();
    await page.waitForURL("**/legal/terms");
    await expect(
      page.getByRole("heading", { name: /Terms of Service/i }),
    ).toBeVisible();
  });

  test("footer does not contain old partner attribution", async ({ page }) => {
    await page.goto("/");
    const body = page.locator("body");
    // Guard: old partner branding must not appear on the landing page (ADR-021).
    await expect(body).not.toContainText("Powered by Zernio");
  });

  test("Privacy link renders /legal/privacy", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("footer-privacy").click();
    await page.waitForURL("**/legal/privacy");
    await expect(
      page.getByRole("heading", { name: /Privacy Policy/i }),
    ).toBeVisible();
  });

  test("About and Blog links resolve to real pages", async ({ page }) => {
    await page.goto("/about");
    await expect(
      page.getByRole("heading", { name: /About Rova/i }),
    ).toBeVisible();

    await page.goto("/blog");
    await expect(
      page.getByRole("heading", { name: /The Rova blog/i }),
    ).toBeVisible();
  });

  test("login page exposes a magic link form with TOS/Privacy links", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByTestId("magic-link-form")).toBeVisible();
    await expect(page.getByTestId("magic-link-email")).toBeVisible();
    // Legal links
    const tos = page.getByRole("link", { name: /Terms of Service/i });
    const privacy = page.getByRole("link", { name: /Privacy Policy/i });
    await expect(tos.first()).toHaveAttribute("href", "/legal/terms");
    await expect(privacy.first()).toHaveAttribute("href", "/legal/privacy");
  });
});
