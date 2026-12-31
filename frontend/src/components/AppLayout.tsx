
"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { getCurrentOwner, logoutOwner } from "@/app/auth/session";
import type { Owner } from "@/app/auth/types";
import {
  listQueuedTransactions,
  setActiveQueueOwnerId,
  syncPendingTransactions,
} from "@/lib/offlineQueue";

const mobileNav = [
  ["Trading", "/trading", "◇"],
  ["Brokerage", "/brokerage", "⇄"],
  ["Jewellery", "/jewellery", "◈"],
  ["Payments", "/payments", "₹"],
  ["Customers", "/customers", "♙"],
  ["Suppliers", "/suppliers", "▣"],
] as const;

const mobileMoreNav = [
  ["Dashboard", "/dashboard"],
  ["Transactions", "/transactions"],
  ["Other Profits", "/other-profits"],
  ["Cash Book", "/cash-book"],
  ["Bank Book", "/bank-book"],
  ["Ledgers", "/ledgers"],
  ["Financial Reports", "/reports"],
  ["Calendar", "/calendar"],
  ["Notifications", "/notifications"],
  ["Documents", "/documents"],
  ["Settings", "/settings"],
] as const;

const navigation = [
  {
    section: "WORKSPACE",
    items: [
      ["Dashboard", "/dashboard"],
      ["Transactions", "/transactions"],
      ["Customers", "/customers"],
      ["Suppliers", "/suppliers"],
    ],
  },
  {
    section: "BUSINESS",
    items: [
      ["Trading", "/trading"],
      ["Brokerage", "/brokerage"],
      ["Jewellery", "/jewellery"],
      ["Other Profits", "/other-profits"],
    ],
  },
  {
    section: "FINANCIALS",
    items: [
      ["Cash Book", "/cash-book"],
      ["Bank Book", "/bank-book"],
      ["Payments", "/payments"],
      ["Ledgers", "/ledgers"],
      ["Financial Reports", "/reports"],
    ],
  },
  {
    section: "MANAGEMENT",
    items: [
      ["Calendar", "/calendar"],
      ["Notifications", "/notifications"],
      ["Documents", "/documents"],
      ["Settings", "/settings"],
    ],
  },
];

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const [collapsed, setCollapsed] = useState(false);
  const [owner, setOwner] = useState<Owner | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [queueSummary, setQueueSummary] = useState({ failed: 0, conflicts: 0 });
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const refreshQueue = () => {
      listQueuedTransactions()
        .then((items) => {
          setPendingCount(items.filter((item) => item.status !== "SYNCED").length);
          setQueueSummary({ failed: items.filter((item) => item.status === "FAILED").length, conflicts: items.filter((item) => item.status === "CONFLICT").length });
        })
        .catch(() => {});
    };

    const handleOnline = () => {
      syncPendingTransactions()
        .then(refreshQueue)
        .catch(() => {});
    };

    const retryTimer = window.setInterval(() => {
      if (navigator.onLine) handleOnline();
    }, 30_000);

    refreshQueue();
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.clearInterval(retryTimer);
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function checkSession() {
      const currentOwner = await getCurrentOwner();
      setActiveQueueOwnerId(currentOwner?.id ?? null);

      if (!active) return;

      if (!currentOwner) {
        router.replace("/login");
        return;
      }

      setOwner(currentOwner);
      setLoading(false);
    }

    checkSession();

    return () => {
      active = false;
    };
  }, [router]);

  const handleLogout = async () => {
    if (loggingOut) return;

    setLoggingOut(true);

    try {
      await logoutOwner();
      setOwner(null);
      router.replace("/login");
    } catch (error) {
      console.error("Logout failed:", error);
      setLoggingOut(false);
    }
  };

  const isMobileLandingPage = pathname === "/notifications";

  const activePage =
    navigation
      .flatMap((group) => group.items)
      .find(([, href]) => href === pathname)?.[0] ?? "Dashboard";

  const pageTitle = isMobileLandingPage ? "Home" : activePage;

  const ownerInitials =
    owner?.display_name
      ?.split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("") || "BO";

  if (loading || !owner) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0d0c] text-[#f0f2ee]">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#29372d] border-t-[#4cce8a]" />
          <p className="mt-4 text-sm text-[#89958c]">
            Verifying owner session...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0b0d0c] text-[#f0f2ee]">
      {/* Desktop Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-[#252b26] bg-[#101310] transition-all md:flex ${
          collapsed ? "w-[76px]" : "w-[250px]"
        }`}
      >
        <div className="flex h-[76px] items-center gap-3 border-b border-[#252b26] px-5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#173c2a] text-xl font-bold text-[#4cce8a]">
            B
          </div>

          {!collapsed && (
            <div>
              <h1 className="text-lg font-semibold">BizFlow</h1>
              <p className="text-[10px] tracking-[1.5px] text-[#7c887e]">
                BUSINESS MANAGEMENT
              </p>
            </div>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5">
          {navigation.map((group) => (
            <div key={group.section} className="mb-6">
              {!collapsed && (
                <p className="mb-2 px-3 text-[10px] font-semibold tracking-[1.5px] text-[#687169]">
                  {group.section}
                </p>
              )}

              {group.items.map(([name, href]) => {
                const active = pathname === href;

                return (
                  <Link
                    key={href}
                    href={href}
                    title={collapsed ? name : undefined}
                    className={`mb-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] transition ${
                      active
                        ? "bg-[#193b29] font-medium text-[#55d18f]"
                        : "text-[#9ca59d] hover:bg-[#1a201b] hover:text-white"
                    }`}
                  >
                    <span className="w-5 text-center">◈</span>
                    {!collapsed && name}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="border-t border-[#252b26] p-4">
          <div className="flex items-center gap-3">
            {owner.picture_url ? (
              <img
                src={owner.picture_url}
                alt="Owner profile"
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#28332b] text-sm text-[#78d59e]">
                {ownerInitials}
              </div>
            )}

            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">
                  {owner.display_name || "Business Owner"}
                </p>
                <p className="truncate text-xs text-[#788279]">
                  {owner.email}
                </p>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main
        className={`min-h-screen transition-all ${
          isMobileLandingPage ? "pb-0" : "pb-20"
        } md:pb-0 ${
          collapsed ? "md:ml-[76px]" : "md:ml-[250px]"
        }`}
      >
        {/* Header */}
        <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-[#252b26] bg-[#0d100e]/95 px-4 backdrop-blur sm:px-7">
          <div className="flex items-center gap-3">
            {/* Desktop sidebar toggle */}
            <button
              type="button"
              onClick={() => setCollapsed((value) => !value)}
              aria-label="Toggle sidebar"
              className="hidden text-xl text-[#9ca59d] hover:text-white md:block"
            >
              ☰
            </button>

            {/* Mobile Home button */}
            <Link
              href="/notifications"
              aria-label="Go to Home"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-xl text-[#9ca59d] transition hover:bg-[#17231a] hover:text-[#55d18f] md:hidden"
            >
              ⌂
            </Link>

            <div>
              <h2 className="text-[15px] font-semibold">{pageTitle}</h2>
              <p className="text-[11px] text-[#778078]">
                Workspace / {pageTitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {pendingCount > 0 && (
              <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-300">
                {pendingCount} pending sync{queueSummary.failed + queueSummary.conflicts > 0 ? ` · ${queueSummary.failed + queueSummary.conflicts} need attention` : ""}
              </span>
            )}

            <span className="hidden text-xs text-[#7fc99b] sm:block">
              ◉ Server online
            </span>

            {owner.picture_url ? (
              <img
                src={owner.picture_url}
                alt="Owner profile"
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#29372d] text-xs text-[#80d4a1]">
                {ownerInitials}
              </div>
            )}

            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="rounded-lg border border-[#344238] px-2 py-2 text-xs font-medium text-[#c2ccc4] transition hover:border-[#4cce8a] hover:bg-[#17231a] hover:text-white disabled:cursor-not-allowed disabled:opacity-50 sm:px-3"
            >
              {loggingOut ? "Signing out..." : "Log out"}
            </button>
          </div>
        </header>

        {children}
      </main>

      {/* Mobile Bottom Navigation: hidden on Home */}
      {!isMobileLandingPage && (
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-[#252b26] bg-[#101310] px-1 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] md:hidden"
        >
          <div className="flex items-center gap-1 overflow-x-auto">
            {mobileNav.map(([label, href, symbol]) => {
              const active = pathname === href;

              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileMoreOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-w-[68px] flex-none flex-col items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-medium ${
                    active ? "text-[#55d18f]" : "text-[#9ca59d]"
                  }`}
                >
                  <span className="text-lg leading-5">{symbol}</span>
                  {label}
                </Link>
              );
            })}

            <button
              type="button"
              aria-expanded={mobileMoreOpen}
              aria-label="More navigation options"
              onClick={() => setMobileMoreOpen((value) => !value)}
              className={`flex min-w-[68px] flex-none flex-col items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-medium ${
                mobileMoreOpen ||
                mobileMoreNav.some(([, href]) => pathname === href)
                  ? "text-[#55d18f]"
                  : "text-[#9ca59d]"
              }`}
            >
              <span className="text-lg leading-5">☰</span>
              More
            </button>
          </div>

          {/* More Menu */}
          {mobileMoreOpen && (
            <>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMoreOpen(false)}
                className="fixed inset-0 bottom-16 z-[-1] cursor-default"
              />

              <div className="absolute bottom-full right-3 mb-2 max-h-[70vh] w-52 overflow-y-auto rounded-xl border border-[#303830] bg-[#151a16] p-2 shadow-2xl">
                <p className="px-3 pb-2 pt-1 text-[10px] font-semibold tracking-wider text-[#778078]">
                  MORE MODULES
                </p>

                {mobileMoreNav.map(([label, href]) => (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setMobileMoreOpen(false)}
                    className={`block rounded-lg px-4 py-3 text-sm ${
                      pathname === href
                        ? "bg-[#193b29] text-[#55d18f]"
                        : "text-[#d0d7d0] hover:bg-[#202720]"
                    }`}
                  >
                    {label}
                  </Link>
                ))}
              </div>
            </>
          )}
        </nav>
      )}
    </div>
  );
}
