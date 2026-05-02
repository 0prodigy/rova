import { test, expect } from "@playwright/test";

test.describe("Authentication", () => {
  test("login page renders", async ({ page }) => {
    await page.goto("/login");
    const body = await page.textContent("body");
    expect(body).toBeTruthy();
    // Should show some form of login UI
    const hasLoginContent = body!.toLowerCase().includes("sign") ||
                            body!.toLowerCase().includes("login") ||
                            body!.toLowerCase().includes("email") ||
                            body!.toLowerCase().includes("continue");
    expect(hasLoginContent).toBeTruthy();
  });
});
