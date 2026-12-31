"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function AuthRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    const isMobile = window.matchMedia("(max-width: 767px)").matches;
    router.replace(isMobile ? "/notifications" : "/dashboard");
  }, [router]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--background)] px-6 text-[var(--foreground)]">
      <div className="w-full max-w-sm rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
        <div
          className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[var(--border)] border-t-[var(--accent)]"
          aria-hidden="true"
        />
        <h1 className="mt-5 text-sm font-medium text-[var(--foreground)]">
          Completing sign-in
        </h1>
        <p className="mt-1.5 text-xs text-[var(--muted)]">
          Preparing your BizFlow workspace…
        </p>
      </div>
    </main>
  );
}
