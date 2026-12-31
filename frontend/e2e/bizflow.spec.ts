import { test, expect } from "@playwright/test";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";

test.describe("BizFlow Integrated E2E Suite", () => {
  test("Welcome page navigates to /login", async ({ page }) => {
    await page.goto(BASE_URL);
    await expect(page.getByText("Welcome to BizFlow.")).toBeVisible();
    await page.getByRole("link", { name: /Continue to BizFlow/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: /Continue with Google/i })).toBeVisible();
  });

  test("Invalid invitation token shows unavailable state", async ({ page }) => {
    await page.goto(`${BASE_URL}/invite/invalid-test-token-000`);
    await expect(page.getByText(/Invitation unavailable/i)).toBeVisible();
  });

  test("Platform admin route rejects unauthenticated access", async ({ page }) => {
    await page.goto(`${BASE_URL}/platform`);
    await expect(page.getByText(/Platform administrator authorization is required/i)).toBeVisible();
  });

  test("Mobile responsive viewport renders welcome and login cleanly", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(BASE_URL);
    await expect(page.getByText("Welcome to BizFlow.")).toBeVisible();
    await page.goto(`${BASE_URL}/login`);
    await expect(page.getByRole("button", { name: /Continue with Google/i })).toBeVisible();
  });
});
