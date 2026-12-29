"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api } from "@/lib/api";

type Obligation = {
  id: string;
  direction: "receivable" | "payable";
  source: string;
  party_name: string;
  amount: string | number;
  outstanding: string | number;
  status: string;
  due_date: string | null;
};

type Payment = {
  id: string;
  paid_on: string;
  party_name: string;
  direction: string;
  amount: string | number;
};

const money = (v: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(v);

function MetricCard({ label, value, change, icon }: { label: string; value: string; change: string; icon: string }) {
  return (
    <div className="rounded-xl border border-[#252b26] bg-[#111512] p-5 transition hover:border-[#3b4b3e]">
      <div className="flex items-center justify-between">
        <p className="text-[12px] text-[#939d94]">{label}</p>
        <span className="text-lg text-[#68c991]">{icon}</span>
      </div>
      <h3 className="mt-4 text-[25px] font-semibold tracking-tight">{value}</h3>
      <p className="mt-2 text-[11px] text-[#6cc791]">{change}</p>
    </div>
  );
}

export default function DashboardPage() {
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);

  useEffect(() => {
    Promise.all([
      api.get<Obligation[]>("/api/finance/obligations").catch(() => []),
      api.get<Payment[]>("/api/finance/payments").catch(() => []),
    ]).then(([obs, pays]) => {
      setObligations(obs);
      setPayments(pays);
    });
  }, []);

  const stats = useMemo(() => {
    const receivables = obligations
      .filter((o) => o.direction === "receivable")
      .reduce((s, o) => s + Number(o.outstanding || 0), 0);
    const payables = obligations
      .filter((o) => o.direction === "payable")
      .reduce((s, o) => s + Number(o.outstanding || 0), 0);
    const totalIn = payments
      .filter((p) => p.direction === "receivable")
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const totalOut = payments
      .filter((p) => p.direction === "payable")
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    return { receivables, payables, totalIn, totalOut };
  }, [obligations, payments]);

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1600px] space-y-6 p-7">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Business Overview</h1>
          <p className="mt-1 text-sm text-[#788279]">Live summary from PostgreSQL records.</p>
        </div>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard label="Receipts Collected" value={money(stats.totalIn)} change="From recorded payments" icon="↗" />
          <MetricCard label="Payments Made" value={money(stats.totalOut)} change="From recorded payouts" icon="↘" />
          <MetricCard label="Receivables" value={money(stats.receivables)} change={`${obligations.filter((o) => o.direction === "receivable" && Number(o.outstanding) > 0).length} open`} icon="⇢" />
          <MetricCard label="Payables" value={money(stats.payables)} change={`${obligations.filter((o) => o.direction === "payable" && Number(o.outstanding) > 0).length} open`} icon="⇠" />
        </section>

        <section className="rounded-xl border border-[#252b26] bg-[#111512] p-5">
          <h2 className="text-base font-semibold text-[#edf2ed]">Recent Payments</h2>
          <div className="mt-4 space-y-2">
            {payments.length === 0 ? (
              <p className="text-sm text-[#879188]">No payments recorded yet.</p>
            ) : (
              payments.slice(0, 8).map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-lg border border-[#252b26] bg-[#0d100e] p-3 text-sm">
                  <span>{p.party_name} · {p.paid_on}</span>
                  <span className={p.direction === "receivable" ? "text-[#64c990]" : "text-amber-300"}>
                    {p.direction === "receivable" ? "+" : "-"}{money(Number(p.amount))}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </AppLayout>
  );
}
