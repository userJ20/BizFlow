"use client";

import Link from "next/link";
import AppLayout from "@/components/AppLayout";

const card = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const linkClass = "text-sm font-medium text-[#8bd4a8] hover:text-[#b8e7c7]";

export default function SettingsPage() {
  return (
    <AppLayout>
      <main className="mx-auto max-w-[1200px] space-y-6 p-7 text-[#eef2ee]">
        <header>
          <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">MANAGEMENT / WORKSPACE</p>
          <h1 className="mt-2 text-2xl font-semibold">Settings</h1>
          <p className="mt-2 text-sm text-[#98a49b]">
            Manage account balances and financial records in their source modules.
          </p>
        </header>

        <section className="grid gap-4 md:grid-cols-2">
          <div className={card}>
            <h2 className="font-semibold">Accounts</h2>
            <p className="mt-2 text-sm text-[#98a49b]">
              Create and manage cash and bank accounts, opening balances, and recorded movements.
            </p>
            <div className="mt-4 flex flex-wrap gap-4">
              <Link className={linkClass} href="/cash-book">Cash Book</Link>
              <Link className={linkClass} href="/bank-book">Bank Book</Link>
            </div>
          </div>

          <div className={card}>
            <h2 className="font-semibold">Financial records</h2>
            <p className="mt-2 text-sm text-[#98a49b]">
              Review payments, balances, and reports for this workspace.
            </p>
            <div className="mt-4 flex flex-wrap gap-4">
              <Link className={linkClass} href="/payments">Payments</Link>
              <Link className={linkClass} href="/reports">Financial Reports</Link>
            </div>
          </div>
        </section>

        <p className="text-xs text-[#78857c]">
          Workspace-wide preferences are not available yet. Account and financial settings remain in their respective modules.
        </p>
      </main>
    </AppLayout>
  );
}
