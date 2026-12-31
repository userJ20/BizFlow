import type { Page } from "@playwright/test";

export interface AuthDiagnosticReport {
  requestedUrl: string;
  finalUrl: string;
  authMeStatus: number | null;
  authenticated: boolean;
  redirectedToLogin: boolean;
  consoleErrors: string[];
  failedRequests: Array<{ url: string; status: number }>;
}

export async function runAuthDiagnostic(
  page: Page,
  targetPath: string,
  apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
): Promise<AuthDiagnosticReport> {
  const consoleErrors: string[] = [];
  const failedRequests: Array<{ url: string; status: number }> = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      if (!text.includes("data-pw-cursor")) {
        consoleErrors.push(text);
      }
    }
  });

  page.on("response", (res) => {
    if (res.status() >= 400) {
      failedRequests.push({ url: res.url(), status: res.status() });
    }
  });

  const meRes = await page.request.get(`${apiBase}/auth/me`);
  const authMeStatus = meRes.status();
  let authenticated = false;
  if (meRes.ok()) {
    const body = await meRes.json().catch(() => null);
    authenticated = Boolean(body && typeof body.id === "string");
  }

  await page.goto(targetPath);
  await page.waitForLoadState("networkidle");

  return {
    requestedUrl: targetPath,
    finalUrl: page.url(),
    authMeStatus,
    authenticated,
    redirectedToLogin: page.url().includes("/login"),
    consoleErrors,
    failedRequests,
  };
}
