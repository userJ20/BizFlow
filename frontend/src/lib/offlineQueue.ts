import { api, ApiError } from "./api";

export type SyncStatus = "PENDING" | "SYNCING" | "SYNCED" | "FAILED" | "CONFLICT";

export type QueuedTransaction = {
  id: string;
  endpoint: string;
  method: "POST" | "PUT" | "PATCH";
  payload: unknown;
  status: SyncStatus;
  attempts: number;
  lastError?: string;
  createdAt: string;
};

const DB_NAME = "bizflow.offline.queue.v1";
const STORE = "transactions";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueTransaction(
  endpoint: string,
  method: "POST" | "PUT" | "PATCH",
  payload: unknown,
): Promise<QueuedTransaction> {
  const item: QueuedTransaction = {
    id: crypto.randomUUID(),
    endpoint,
    method,
    payload,
    status: "PENDING",
    attempts: 0,
    createdAt: new Date().toISOString(),
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return item;
}

export async function listQueuedTransactions(): Promise<QueuedTransaction[]> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => resolve((req.result as QueuedTransaction[]) || []);
    req.onerror = () => reject(req.error);
  });
}

async function updateItem(item: QueuedTransaction): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function syncPendingTransactions(): Promise<{ synced: number; failed: number }> {
  const items = await listQueuedTransactions();
  let synced = 0;
  let failed = 0;

  for (const item of items) {
    if (item.status === "SYNCED" || item.status === "CONFLICT") continue;
    await updateItem({ ...item, status: "SYNCING" });
    try {
      const fn = item.method === "POST" ? api.post : item.method === "PUT" ? api.put : api.patch;
      await fn(item.endpoint, item.payload);
      await updateItem({ ...item, status: "SYNCED", attempts: item.attempts + 1 });
      synced += 1;
    } catch (err) {
      const isConflict = err instanceof ApiError && err.status === 409;
      await updateItem({
        ...item,
        status: isConflict ? "CONFLICT" : "FAILED",
        attempts: item.attempts + 1,
        lastError: err instanceof Error ? err.message : "Sync failed",
      });
      failed += 1;
    }
  }
  return { synced, failed };
}
