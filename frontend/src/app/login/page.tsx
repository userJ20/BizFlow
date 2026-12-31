"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { loginWithGoogle } from "../auth/auth";

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5 shrink-0" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.74 7.18l7.28 5.65c4.25-3.93 6.5-9.72 6.5-17.3z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.6.28-3.14.78-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.88.93 7.55 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.9-5.78l-7.28-5.65c-2.02 1.36-4.6 2.16-8.62 2.16-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

const ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Access was denied. Please use an authorized Google account.",
  session_expired: "Your session has expired. Please sign in again.",
  unauthorized: "You are not authorized to access this workspace.",
};

export default function LoginPage() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const errorCode = params.get("error") || params.get("auth_error");
    if (errorCode) {
      setError(
        ERROR_MESSAGES[errorCode] ??
          "We couldn’t complete sign-in. Please try again."
      );
    }
  }, []);

  function handleGoogleLogin() {
    setError(null);
    setIsLoading(true);
    loginWithGoogle();
  }

  return (
    <main className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-6 py-8 sm:px-10 lg:px-14">
        <header className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-3 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            aria-label="BizFlow home"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--accent)]">
              B
            </span>
            <span className="text-xs font-semibold tracking-[0.26em] text-[var(--foreground)]">
              BIZFLOW
            </span>
          </Link>
          <span className="hidden text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--muted)] sm:block">
            Private workspace
          </span>
        </header>

        <div className="grid flex-1 items-center gap-14 py-14 lg:grid-cols-[1.08fr_0.92fr] lg:gap-24 lg:py-10">
          <section className="max-w-xl">
            <div className="mb-7 flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.2em] text-[var(--accent)]">
              <span className="h-px w-8 bg-[var(--border)]" />
              Business operations
            </div>
            <h1 className="max-w-lg text-4xl font-medium leading-[1.08] tracking-[-0.03em] text-[var(--foreground)] sm:text-5xl lg:text-6xl">
              Your business. One workspace.
            </h1>
            <p className="mt-6 max-w-md text-base leading-7 text-[var(--muted)] sm:text-lg sm:leading-8">
              Manage your business operations, financial records and transactions
              with clarity and control.
            </p>
          </section>

          <section
            className="w-full max-w-md lg:justify-self-end"
            aria-labelledby="login-title"
          >
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-7 sm:p-8">
              <h2
                id="login-title"
                className="text-xl font-medium tracking-[-0.01em] text-[var(--foreground)]"
              >
                Sign in to continue
              </h2>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                Use the Google account authorized for your BizFlow workspace.
              </p>

              {error && (
                <p
                  role="alert"
                  className="mt-5 rounded-lg border border-[#7b433d] bg-[#281a18] px-4 py-3 text-sm text-[#f0b5aa]"
                >
                  {error}
                </p>
              )}

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isLoading}
                className="mt-7 flex min-h-12 w-full items-center justify-center gap-3 rounded-lg bg-[var(--foreground)] px-5 py-3 text-sm font-semibold text-[var(--background)] transition hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] disabled:cursor-wait disabled:opacity-70"
              >
                <GoogleIcon />
                <span>
                  {isLoading ? "Connecting to Google…" : "Continue with Google"}
                </span>
              </button>

              <div className="mt-6 flex items-center gap-2.5 border-t border-[var(--border)] pt-5 text-xs text-[var(--muted)]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                <span>Secure access · Authorized business owners only</span>
              </div>
            </div>
          </section>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-5 text-xs text-[var(--muted)]">
          <span>BizFlow · Private business workspace</span>
          <span>Protected by Google OAuth 2.0</span>
        </footer>
      </div>
    </main>
  );
}
