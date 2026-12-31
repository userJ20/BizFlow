import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const AUTH_A = path.resolve(__dirname, ".auth/user.json");
const AUTH_B = path.resolve(__dirname, ".auth/tenant-b.json");

test.describe("Owner-scoped offline queue isolation", () => {
  test("Owner B cannot see Owner A queued transactions", async ({ browser }) => {
    test.skip(
      !fs.existsSync(AUTH_A) || !fs.existsSync(AUTH_B),
      "Requires both e2e/.auth/user.json and e2e/.auth/tenant-b.json"
    );

    const ctxA = await browser.newContext({ storageState: AUTH_A });
    const ctxB = await browser.newContext({ storageState: AUTH_B });
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await pageA.goto("/notifications");
      await pageA.waitForLoadState("networkidle");

      // Enqueue a test offline item scoped to Owner A
      const marker = `offline-iso-${Date.now()}`;
      await pageA.evaluate(async (m) => {
        const req = indexedDB.open("bizflow.offline.queue.v1", 1);
        await new Promise<void>((resolve, reject) => {
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains("transactions")) {
              req.result.createObjectStore("transactions", { keyPath: "id" });
            }
          };
          req.onsuccess = () => {
            const tx = req.result.transaction("transactions", "readwrite");
            tx.objectStore("transactions").put({
              id: m,
              ownerId: "owner-a-isolated-id",
              endpoint: "/api/customers",
              method: "POST",
              payload: { name: m },
              status: "PENDING",
              attempts: 0,
              createdAt: new Date().toISOString(),
            });
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          };
          req.onerror = () => reject(req.error);
        });
      }, marker);

      await pageB.goto("/notifications");
      await pageB.waitForLoadState("networkidle");
      await expect(pageB.getByText(marker)).toHaveCount(0);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });
});
