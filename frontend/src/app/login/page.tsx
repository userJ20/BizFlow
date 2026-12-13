
"use client";

import Link from "next/link";
import { loginWithGoogle } from "../auth/auth";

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
          <span className="text-sm font-semibold tracking-[0.25em]">
            BIZFLOW
          </span>
        </div>

        <h1 className="mt-8 text-2xl font-semibold">Owner sign in</h1>

        <p className="mt-2 text-sm leading-6 text-[#89958c]">
          Sign in using the Google account authorized for this BizFlow
          workspace.
        </p>

        <button
          type="button"
          onClick={loginWithGoogle}
          className="mt-8 flex w-full items-center justify-center gap-3 rounded-xl bg-[#e8eee9] px-5 py-3 text-sm font-semibold text-[#17231a] transition hover:bg-white"
        >
          <svg
            viewBox="0 0 48 48"
            className="h-5 w-5"
            aria-hidden="true"
          >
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
          Continue with Google
        </button>

        <p className="mt-5 text-center text-xs leading-5 text-[#89958c]">
          Only the authorized business owner account can access BizFlow.
        </p>
      </div>
    </main>
  );
}
