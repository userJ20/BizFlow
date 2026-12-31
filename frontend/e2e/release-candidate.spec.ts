import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { runAuthDiagnostic } from "./auth-diagnostics";

const AUTH_STATE_PATH = path.resolve(__dirname, ".auth/user.json");
const HAS_AUTH_STATE = fs.existsSync(AUTH_STATE_PATH);

test.describe("BizFlow release-candidate navigation", () => {
  test.use(HAS_AUTH_STATE ? { storageState: AUTH_STATE_PATH } : {});

  test("mobile landing exposes notifications, six modules and More", async ({ page }) => {
    test.skip(!HAS_AUTH_STATE, "Requires e2e/.auth/user.json authenticated test session");
    await page.setViewportSize({ width: 390, height: 844 });
    const diag = await runAuthDiagnostic(page, "/notifications");
    console.log("DIAG_MOBILE_LANDING:", JSON.stringify(diag));
    await expect(page.getByText("Modules")).toBeVisible();
    for (const label of ["Trading", "Brokerage", "Jewellery", "Payments", "Customers", "Suppliers"]) {
      await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByRole("button", { name: /More/ })).toBeVisible();
  });

  test("More Modules contains Other Profits", async ({ page }) => {
    test.skip(!HAS_AUTH_STATE, "Requires e2e/.auth/user.json authenticated test session");
    await page.setViewportSize({ width: 390, height: 844 });
    const diag = await runAuthDiagnostic(page, "/notifications");
    console.log("DIAG_MORE_MODULES:", JSON.stringify(diag));
    await page.getByRole("button", { name: /More/ }).click();
    await expect(page.getByRole("link", { name: "Other Profits" })).toBeVisible();
  });

  test("PWA manifest is available", async ({ request }) => {
    const response = await request.get("/manifest.webmanifest");
    expect(response.ok()).toBeTruthy();
    const manifest = await response.json();
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/dashboard");
  });

  test("desktop dashboard route loads", async ({ page }) => {
    test.skip(!HAS_AUTH_STATE, "Requires e2e/.auth/user.json authenticated test session");
    const diag = await runAuthDiagnostic(page, "/dashboard");
    console.log("DIAG_DESKTOP_DASHBOARD:", JSON.stringify(diag));
    await expect(page.getByText("Business Overview")).toBeVisible();
  });
});
