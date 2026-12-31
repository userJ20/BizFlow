import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const AUTH_A = path.resolve(__dirname, ".auth/user.json");
const AUTH_B = path.resolve(__dirname, ".auth/tenant-b.json");

test.describe("Multi-tenant browser & API isolation", () => {
  test("Tenant B cannot access Tenant A customer records", async ({ browser }) => {
    test.skip(
      !fs.existsSync(AUTH_A) || !fs.existsSync(AUTH_B),
      "Requires both e2e/.auth/user.json and e2e/.auth/tenant-b.json"
    );

    const ctxA = await browser.newContext({ storageState: AUTH_A });
    const ctxB = await browser.newContext({ storageState: AUTH_B });
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
    const uniqueName = `Isolation-Test-${Date.now()}`;
    let createdId: string | null = null;

    try {
      const createRes = await ctxA.request.post(`${apiBase}/api/customers`, {
        data: { name: uniqueName, phone: "9000000001" },
      });
      expect(createRes.status()).toBe(201);
      const created = await createRes.json();
      createdId = created.id;

      // Tenant B cannot list or fetch Tenant A's customer
      const listB = await ctxB.request.get(`${apiBase}/api/customers`);
      expect(listB.ok()).toBeTruthy();
      const itemsB = await listB.json();
      expect(JSON.stringify(itemsB)).not.toContain(uniqueName);

      const getB = await ctxB.request.get(`${apiBase}/api/customers/${createdId}`);
      expect([403, 404]).toContain(getB.status());
    } finally {
      if (createdId) {
        await ctxA.request.delete(`${apiBase}/api/customers/${createdId}`).catch(() => {});
      }
      await ctxA.close();
      await ctxB.close();
    }
  });
});
