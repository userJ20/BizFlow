
"use client";

import { useState } from "react";
import Link from "next/link";
import AppLayout from "@/components/AppLayout";
import LinkedDueDates from "@/components/LinkedDueDates";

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

  return (
    <AppLayout>
      <main className="mx-auto max-w-[1500px] space-y-6 p-4 sm:p-7">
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
            <p className="mt-2 text-sm text-[#879188]">
              Due dates are read directly from their original business records.
            </p>
          </header>

          <LinkedDueDates />

          <p className="text-xs text-[#687169]">
            These are in-app reminders for the current Phase 2 browser prototype.
            Background push notifications and cross-device delivery require the
            later PWA, backend and infrastructure phases.
          </p>
        </section>
      </main>
    </AppLayout>
  );
}
