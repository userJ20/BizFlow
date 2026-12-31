"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { loginWithGoogle } from "../../auth/auth";

interface PublicInvitation {
  business_name: string;
  owner_name: string;
  email: string;
  status: "pending" | "accepted" | "expired" | "revoked";
  expires_at: string;
}

function InviteAcceptanceContent() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";

  const [invitation, setInvitation] = useState<PublicInvitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [resendLoading, setResendLoading] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    fetch(`/api/public/invitations/${encodeURIComponent(token)}`, {
      credentials: "include",
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.detail || "Invitation not found or invalid.");
        }
        return res.json();
      })
      .then((data: PublicInvitation) => {
        if (active) {
          setInvitation(data);
          setError(null);
        }
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  function handleContinueWithGoogle() {
    loginWithGoogle(token);
  }

  async function handleRequestReplacement() {
    setResendLoading(true);
    setResendStatus(null);
    try {
      const res = await fetch("/api/public/invitations/request-resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ token }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.detail || "Unable to submit replacement request.");
      }
      setResendStatus(
        "Your replacement invitation request has been sent to the platform administrator."
      );
    } catch (err) {
      setResendStatus(
        err instanceof Error ? err.message : "Failed to request replacement."
      );
    } finally {
      setResendLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[var(--background)] px-6 py-10 text-[var(--foreground)]">
      <div className="mx-auto flex min-h-[85vh] w-full max-w-md flex-col justify-between">
        <header className="flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--accent)]">
              B
            </span>
            <span className="text-xs font-semibold tracking-[0.26em]">
              BIZFLOW
            </span>
          </Link>
        </header>

        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-7 sm:p-8">
          {loading ? (
            <div className="py-6 text-center">
              <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[var(--border)] border-t-[var(--accent)]" />
              <p className="mt-4 text-sm text-[var(--muted)]">
                Verifying your BizFlow invitation…
              </p>
            </div>
          ) : error || !invitation ? (
            <div>
              <h1 className="text-lg font-medium">Invitation unavailable</h1>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                {error || "This invitation link is invalid."}
              </p>
              <Link
                href="/login"
                className="mt-6 inline-flex w-full items-center justify-center rounded-lg border border-[var(--border)] px-4 py-2.5 text-sm font-medium hover:bg-[var(--surface-hover)]"
              >
                Go to sign in
              </Link>
            </div>
          ) : invitation.status === "pending" ? (
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--accent)]">
                Workspace Invitation
              </p>
              <h1 className="mt-2 text-xl font-medium">
                {invitation.business_name}
              </h1>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                Hello {invitation.owner_name}, sign in with your authorized
                Google account ({invitation.email}) to activate your workspace.
              </p>
              <p className="mt-3 text-xs text-[var(--muted)]">
                Valid until{" "}
                {new Date(invitation.expires_at).toLocaleString()}
              </p>

              <button
                type="button"
                onClick={handleContinueWithGoogle}
                className="mt-6 flex min-h-12 w-full items-center justify-center gap-3 rounded-lg bg-[var(--foreground)] px-5 py-3 text-sm font-semibold text-[var(--background)] transition hover:bg-white"
              >
                Continue with Google
              </button>
            </div>
          ) : invitation.status === "expired" ? (
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#f0b5aa]">
                Invitation Expired
              </p>
              <h1 className="mt-2 text-xl font-medium">
                {invitation.business_name}
              </h1>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                This 48-hour invitation for {invitation.email} has expired. You
                can request a replacement invitation from the platform
                administrator.
              </p>

              {resendStatus && (
                <p className="mt-4 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 text-xs text-[var(--foreground)]">
                  {resendStatus}
                </p>
              )}

              <button
                type="button"
                disabled={resendLoading}
                onClick={handleRequestReplacement}
                className="mt-6 flex min-h-11 w-full items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--background)] px-4 py-2.5 text-sm font-medium hover:bg-[var(--surface-hover)] disabled:opacity-60"
              >
                {resendLoading
                  ? "Submitting request…"
                  : "Request New Invitation"}
              </button>
            </div>
          ) : (
            <div>
              <h1 className="text-lg font-medium">
                Invitation {invitation.status}
              </h1>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                {invitation.status === "accepted"
                  ? "This invitation has already been accepted. Please sign in to access your workspace."
                  : "This invitation has been revoked by the platform administrator."}
              </p>
              <Link
                href="/login"
                className="mt-6 inline-flex w-full items-center justify-center rounded-lg bg-[var(--foreground)] px-4 py-2.5 text-sm font-semibold text-[var(--background)]"
              >
                Sign in to BizFlow
              </Link>
            </div>
          )}
        </section>

        <footer className="text-center text-xs text-[var(--muted)]">
          BizFlow · Protected by Google OAuth 2.0
        </footer>
      </div>
    </main>
  );
}

export default function InviteAcceptancePage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[var(--background)] text-sm text-[var(--muted)]">
          Loading invitation…
        </main>
      }
    >
      <InviteAcceptanceContent />
    </Suspense>
  );
}
