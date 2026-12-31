
import { setActiveQueueOwnerId } from "../../lib/offlineQueue";

const API_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/$/, "");

export function loginWithGoogle(inviteToken?: string) {
  const query = inviteToken ? `?invite_token=${encodeURIComponent(inviteToken)}` : "";
  window.location.href = `${API_URL}/auth/login${query}`;
}

export async function getCurrentOwner() {
  const response = await fetch(`${API_URL}/auth/me`, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });

  if (response.status === 401 || response.status === 403) {
    return null;
  }

  if (!response.ok) {
    throw new Error("Workspace temporarily unavailable. Please try again.");
  }

  return response.json();
}

export async function logoutOwner() {
  setActiveQueueOwnerId(null);
  const response = await fetch(`${API_URL}/auth/logout`, {
    method: "POST",
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error("Unable to sign out.");
  }
}
