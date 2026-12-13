
"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { getCurrentOwner, logoutOwner } from "@/app/auth/session";
import type { Owner } from "@/app/auth/types";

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
      ["Payments", "/payments"],
      ["Cash Book", "/cash-book"],
      ["Bank Book", "/bank-book"],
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

  useEffect(() => {
    let active = true;

    async function checkSession() {
      const currentOwner = await getCurrentOwner();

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

  const activePage =
    navigation
      .flatMap((group) => group.items)
      .find(([, href]) => href === pathname)?.[0] ?? "Dashboard";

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
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex flex-col border-r border-[#252b26] bg-[#101310] transition-all ${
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

      <main
        className={`min-h-screen transition-all ${
          collapsed ? "ml-[76px]" : "ml-[250px]"
        }`}
      >
        <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-[#252b26] bg-[#0d100e]/95 px-7 backdrop-blur">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setCollapsed((value) => !value)}
              aria-label="Toggle sidebar"
              className="text-xl text-[#9ca59d] hover:text-white"
            >
              ☰
            </button>

            <div>
              <h2 className="text-[15px] font-semibold">{activePage}</h2>
              <p className="text-[11px] text-[#778078]">
                Workspace / {activePage}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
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
              className="rounded-lg border border-[#344238] px-3 py-2 text-xs font-medium text-[#c2ccc4] transition hover:border-[#4cce8a] hover:bg-[#17231a] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loggingOut ? "Signing out..." : "Log out"}
            </button>
          </div>
        </header>

        {children}
      </main>
    </div>
  );
}
