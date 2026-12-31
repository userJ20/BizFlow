import { api, ApiError } from "./api";

export type SyncStatus = "PENDING" | "SYNCING" | "SYNCED" | "FAILED" | "CONFLICT";

export type QueuedTransaction = {
  id: string;
  idempotencyKey?: string;
  ownerId?: string;
  endpoint: string;
  method: "POST" | "PUT" | "PATCH";
  payload: unknown;
  status: SyncStatus;
  attempts: number;
  lastError?: string;
  createdAt: string;
  lastAttemptAt?: string;
};

const DB_NAME = "bizflow.offline.queue.v1";
const STORE = "transactions";
let syncInProgress = false;
let currentActiveOwnerId: string | undefined;

const ownerChannel =
  typeof window !== "undefined" && "BroadcastChannel" in window
    ? new BroadcastChannel("bizflow-auth-owner")
    : null;

if (ownerChannel) {
  ownerChannel.onmessage = (event) => {
    const nextOwnerId = event.data?.ownerId;
    currentActiveOwnerId = typeof nextOwnerId === "string" && nextOwnerId ? nextOwnerId : undefined;
  };
}

export function setActiveQueueOwnerId(ownerId: string | null | undefined): void {
  const normalized = ownerId || undefined;
  if (currentActiveOwnerId !== normalized) {
    currentActiveOwnerId = normalized;
    ownerChannel?.postMessage({ ownerId: normalized ?? null });
  }
}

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
  ownerId?: string,
): Promise<QueuedTransaction> {
  const resolvedOwnerId = ownerId ?? currentActiveOwnerId;
  const txId = crypto.randomUUID();
  const item: QueuedTransaction = {
    id: txId,
    idempotencyKey: txId,
    ownerId: resolvedOwnerId,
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

export async function listQueuedTransactions(ownerId?: string): Promise<QueuedTransaction[]> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => {
      const all = (req.result as QueuedTransaction[]) || [];
      const effectiveOwnerId = ownerId ?? currentActiveOwnerId;
      resolve(effectiveOwnerId ? all.filter((item) => item.ownerId === effectiveOwnerId) : []);
    };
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

async function syncPendingTransactionsCore(): Promise<{ synced: number; failed: number }> {
  if (syncInProgress) return { synced: 0, failed: 0 };
  syncInProgress = true;
  let synced = 0;
  let failed = 0;
  try {
    const items = await listQueuedTransactions();
    for (const item of items) {
      if (item.status === "SYNCED" || item.status === "CONFLICT" || item.status === "SYNCING") continue;
      const backoffMs = Math.min(60_000, 1_000 * 2 ** Math.min(item.attempts, 6));
      if (item.status === "FAILED" && item.lastAttemptAt && Date.now() - new Date(item.lastAttemptAt).getTime() < backoffMs) continue;
      await updateItem({ ...item, status: "SYNCING", lastAttemptAt: new Date().toISOString() });
      try {
        const fn = item.method === "POST" ? api.post : item.method === "PUT" ? api.put : api.patch;
        await fn(item.endpoint, item.payload);
        await updateItem({ ...item, status: "SYNCED", attempts: item.attempts + 1, lastAttemptAt: new Date().toISOString() });
        synced += 1;
      } catch (err) {
        const isConflict = err instanceof ApiError && err.status === 409;
        await updateItem({ ...item, status: isConflict ? "CONFLICT" : "FAILED", attempts: item.attempts + 1, lastAttemptAt: new Date().toISOString(), lastError: err instanceof Error ? err.message : "Sync failed" });
        failed += 1;
      }
    }
  } finally {
    syncInProgress = false;
  }
  return { synced, failed };
}

export async function syncPendingTransactions(): Promise<{ synced: number; failed: number }> {
  if (typeof navigator !== "undefined" && "locks" in navigator) {
    const result = await navigator.locks.request("bizflow-offline-sync", { ifAvailable: true }, (lock) =>
      lock ? syncPendingTransactionsCore() : Promise.resolve({ synced: 0, failed: 0 }),
    );
    return result;
  }
  return syncPendingTransactionsCore();
}

export async function resolveConflict(id: string, action: "retry" | "keep") {
  const item = (await listQueuedTransactions()).find((row) => row.id === id);
  if (!item || item.status !== "CONFLICT") return;
  // "keep" deliberately means keep the local record pending for explicit retry;
  // no server version is overwritten or discarded by this client action.
  await updateItem({ ...item, status: "PENDING", attempts: action === "retry" ? 0 : item.attempts, lastError: action === "keep" ? "Local version retained; awaiting explicit retry" : undefined, lastAttemptAt: undefined });
}
