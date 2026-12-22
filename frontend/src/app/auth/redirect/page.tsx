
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
    <main className="flex min-h-screen items-center justify-center bg-[#090d0a] text-[#f3f5f1]">
      <div className="text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#29372d] border-t-[#83d6a2]" />
        <p className="mt-4 text-sm text-[#87958b]">
          Preparing your BizFlow workspace...
        </p>
      </div>
    </main>
  );
}
