import { api } from "@/lib/api";
import type { Owner } from "./types";

export async function getCurrentOwner(): Promise<Owner | null> {
  try {
    return await api.get<Owner>("/auth/me");
  } catch {
    return null;
  }
}

export async function logoutOwner(): Promise<void> {
  await api.post("/auth/logout");
}