import path from "node:path";
import { test as setup, expect } from "@playwright/test";

const AUTH_FILE = path.resolve(__dirname, ".auth/user.json");

setup("authenticate test owner", async ({ request }) => {
  const secret = process.env.E2E_TEST_SECRET;
  if (!secret) {
    throw new Error("E2E_TEST_SECRET environment variable is required for auth setup.");
  }

  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
  const res = await request.post(`${apiBase}/auth/test-session`, {
    headers: { "X-E2E-Test-Secret": secret },
  });
  if (!res.ok()) {
    const body = await res.text().catch(() => "");
    throw new Error(`POST /auth/test-session failed with ${res.status()}: ${body}`);
  }
  expect(res.ok()).toBeTruthy();

  const meRes = await request.get(`${apiBase}/auth/me`);
  expect(meRes.status()).toBe(200);

  await request.storageState({ path: AUTH_FILE });
});

const AUTH_B_FILE = path.resolve(__dirname, ".auth/tenant-b.json");

setup("authenticate secondary test owner", async ({ request }) => {
  const secret = process.env.E2E_TEST_SECRET;
  if (!secret) return;

  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
  const res = await request.post(`${apiBase}/auth/test-session?alias=secondary`, {
    headers: { "X-E2E-Test-Secret": secret },
  });
  if (res.status() === 503 || res.status() === 404) {
    console.log("Secondary test owner not configured; skipping tenant-b.json");
    return;
  }
  expect(res.ok()).toBeTruthy();

  const meRes = await request.get(`${apiBase}/auth/me`);
  expect(meRes.status()).toBe(200);

  await request.storageState({ path: AUTH_B_FILE });
});
