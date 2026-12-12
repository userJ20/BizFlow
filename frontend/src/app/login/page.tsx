"use client";

import Link from "next/link";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#090d0a] px-6 text-[#f3f5f1]">
      <div className="w-full max-w-md rounded-2xl border border-[#29372d] bg-[#101712] p-8">
        <Link href="/" className="text-xs text-[#83c99b] hover:text-white">
          ← Back to welcome
        </Link>

        <div className="mt-8 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#31513b] bg-[#14251a] text-lg font-semibold text-[#83d6a2]">
            B
          </div>
          <span className="text-sm font-semibold tracking-[0.25em]">BIZFLOW</span>
        </div>

        <h1 className="mt-8 text-2xl font-semibold">Sign in</h1>
        <p className="mt-2 text-sm leading-6 text-[#89958c]">
          Owner authentication will be connected in Phase 3. This page is the
          sign-in interface placeholder for now.
        </p>

        <div className="mt-8 rounded-xl border border-[#344238] bg-[#151e17] p-4 text-xs leading-6 text-[#a9b5ab]">
          Your business data and owner profile will be connected to the
          authenticated account when the backend and authentication layer are
          implemented.
        </div>
      </div>
    </main>
  );
}
