
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import AppLayout from "@/components/AppLayout";
import LinkedDueDates from "@/components/LinkedDueDates";
import { listQueuedTransactions, resolveConflict, syncPendingTransactions, type QueuedTransaction } from "@/lib/offlineQueue";

const primaryModules = [
  { name: "Trading", href: "/trading", icon: "◇" },
  { name: "Brokerage", href: "/brokerage", icon: "⇄" },
  { name: "Jewellery", href: "/jewellery", icon: "◈" },
  { name: "Payments", href: "/payments", icon: "₹" },
  { name: "Customers", href: "/customers", icon: "♙" },
  { name: "Suppliers", href: "/suppliers", icon: "▣" },
];

const moreModules = [
  ["Dashboard", "/dashboard"],
  ["Transactions", "/transactions"],
  ["Other Profits", "/other-profits"],
  ["Cash Book", "/cash-book"],
  ["Bank Book", "/bank-book"],
  ["Ledgers", "/ledgers"],
  ["Financial Reports", "/reports"],
  ["Calendar", "/calendar"],
  ["Documents", "/documents"],
  ["Settings", "/settings"],
] as const;

export default function NotificationsPage() {
  const [moreOpen, setMoreOpen] = useState(false);
  const [queue, setQueue] = useState<QueuedTransaction[]>([]);
  const refreshQueue = () => listQueuedTransactions().then(setQueue).catch(() => {});
  useEffect(() => { refreshQueue(); }, []);

  return (
    <AppLayout>
      <main className="page-shell">
        {/* Mobile Home Page */}
        <section className="space-y-6 md:hidden">
          <header className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">
                BIZFLOW WORKSPACE
              </p>
              <h1 className="mt-2 text-2xl font-semibold">Home</h1>
            </div>

            <button
              type="button"
              onClick={() => setMoreOpen((value) => !value)}
              aria-expanded={moreOpen}
              className="rounded-xl border border-[#303a32] bg-[#151a16] px-4 py-2 text-sm text-[#c2ccc4]"
            >
              More ⋯
            </button>
          </header>

          {moreOpen && (
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#303a32] bg-[#121713] p-3">
              {moreModules.map(([name, href]) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMoreOpen(false)}
                  className="rounded-lg px-3 py-3 text-sm text-[#c2ccc4] hover:bg-[#202920]"
                >
                  {name}
                </Link>
              ))}
            </div>
          )}

          {/* Notifications */}
          <section className="space-y-3">
            <LinkedDueDates compact limit={3} />
          </section>
          {queue.filter((item) => item.status !== "SYNCED").length > 0 && <section className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm"><div className="flex items-center justify-between"><span>{queue.filter((item) => item.status !== "SYNCED").length} offline transaction(s) need sync</span><button type="button" className="rounded border border-amber-400/40 px-2 py-1 text-xs" onClick={() => syncPendingTransactions().then(refreshQueue)}>Retry</button></div><div className="mt-2 space-y-2 text-xs text-amber-200">{queue.filter((item) => item.status !== "SYNCED").map((item) => <div key={item.id} className="rounded border border-amber-400/20 p-2"><div>{item.status} · {item.endpoint}</div>{item.lastError && <div className="mt-1">Reason: {item.lastError}</div>}{item.status === "CONFLICT" && <><pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap text-[10px] text-amber-100">Local payload: {JSON.stringify(item.payload, null, 2)}</pre><div className="mt-2 flex gap-2"><button type="button" className="rounded border border-amber-400/40 px-2 py-1" onClick={() => resolveConflict(item.id, "retry").then(refreshQueue)}>Retry local version</button><button type="button" className="rounded border border-amber-400/40 px-2 py-1" onClick={() => resolveConflict(item.id, "keep").then(refreshQueue)}>Keep for review</button></div></>}</div>)}</div></section>}

          {/* Primary Modules */}
          <section className="space-y-3">
            <h2 className="text-base font-semibold">Modules</h2>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {primaryModules.map((module) => (
                <Link
                  key={module.href}
                  href={module.href}
                  className="flex min-h-28 flex-col items-center justify-center gap-3 rounded-xl border border-[#29372d] bg-[#111812] p-4 transition hover:border-[#43865b] hover:bg-[#17231a]"
                >
                  <span className="text-3xl text-[#75d69a]">
                    {module.icon}
                  </span>
                  <span className="text-sm font-medium text-[#e5ebe5]">
                    {module.name}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        </section>

        {/* Existing Desktop Notifications Page */}
        <section className="hidden space-y-6 md:block">
          <header>
            <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">
              MANAGEMENT / ALERTS
            </p>
            <h1 className="mt-2 text-2xl font-semibold text-[#f0f2ee]">
              Notifications
            </h1>
            <p className="mt-1 text-sm text-[#879188]">
              Due dates are read directly from their original business records.
            </p>
          </header>

          <LinkedDueDates />
        </section>
      </main>
    </AppLayout>
  );
}
