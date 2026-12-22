"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const OWNER_NAME_KEY = "bizflow.ownerName";

function getGreeting(date: Date) {
  const hour = date.getHours();

  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  if (hour >= 17 && hour < 21) return "Good evening";
  return "Good night";
}

export default function WelcomePage() {
  const [ownerName, setOwnerName] = useState("Owner");
  const [greeting, setGreeting] = useState("Welcome");

  useEffect(() => {
    const savedName = window.localStorage.getItem(OWNER_NAME_KEY);
    if (savedName?.trim()) setOwnerName(savedName.trim());

    const updateGreeting = () => setGreeting(getGreeting(new Date()));
    updateGreeting();

    const intervalId = window.setInterval(updateGreeting, 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  function handleNameChange(value: string) {
    setOwnerName(value);
    window.localStorage.setItem(OWNER_NAME_KEY, value);
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#090d0a] px-6 text-[#f3f5f1]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,rgba(38,119,75,0.16),transparent_58%)]" />

      <div className="relative z-10 flex w-full max-w-xl flex-col items-center text-center">
        <div className="mb-16 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#31513b] bg-[#14251a] text-lg font-semibold text-[#83d6a2]">
            B
          </div>
          <span className="text-sm font-semibold tracking-[0.28em] text-[#dce5dd]">
            BIZFLOW
          </span>
        </div>

        <p className="mb-3 text-sm tracking-wide text-[#8fa095]">{greeting},</p>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          {ownerName.trim() || "Owner"}.
        </h1>

        <p className="mt-5 max-w-md text-sm leading-7 text-[#89958c]">
          Your business workspace is getting ready.
        </p>

        <div className="mt-10 w-full max-w-xs text-left">
          <label
            htmlFor="owner-name"
            className="mb-2 block text-xs font-medium text-[#87958b]"
          >
            Owner display name
          </label>
          <input
            id="owner-name"
            value={ownerName === "Owner" ? "" : ownerName}
            onChange={(event) => handleNameChange(event.target.value)}
            placeholder="Enter owner name"
            className="w-full rounded-xl border border-[#29372d] bg-[#101712] px-4 py-3 text-sm text-[#f3f5f1] outline-none transition placeholder:text-[#657168] focus:border-[#43865b]"
          />
        </div>

        <Link
          href="/login"
          className="mt-5 flex w-full max-w-xs items-center justify-center rounded-xl bg-[#26774b] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#318c5b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#83d6a2] focus-visible:ring-offset-2 focus-visible:ring-offset-[#090d0a]"
        >
          Sign in to BizFlow
          <span aria-hidden="true" className="ml-2">→</span>
        </Link>

        <p className="mt-16 text-[11px] text-[#58645b]">
          Secure business workspace · Google OAuth 2.0 owner authentication
        </p>
      </div>
    </main>
  );
}
