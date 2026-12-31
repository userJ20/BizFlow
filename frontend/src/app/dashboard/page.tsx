"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api } from "@/lib/api";
import Link from "next/link";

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
type SeriesRow = { month: string; [key: string]: string | number };
type Analytics = { cards: Record<string, string | number>; monthly: { month: string; received: string | number; paid: string | number }[]; series: SeriesRow[]; currency_totals: { INR: string | number; USD: string | number; USD_inr: string | number } };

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

function TrendChart({ title, series, keys, colors }: { title: string; series: SeriesRow[]; keys: { key: string; label: string }[]; colors: string[] }) {
  const max = Math.max(...series.flatMap((row) => keys.map(({ key }) => Number(row[key] ?? 0))), 1);
  return <section className="rounded-xl border border-[#252b26] bg-[#111512] p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">{title}</h2><div className="flex gap-3 text-[11px] text-[#aab3aa]">{keys.map((item, index) => <span key={item.key}><i className={`mr-1 inline-block h-2 w-2 rounded-full ${colors[index]}`} />{item.label}</span>)}</div></div><div className="mt-4 space-y-3">{series.length === 0 ? <p className="text-sm text-[#879188]">No records in this date range.</p> : series.map((row) => <div key={row.month}><div className="mb-1 flex justify-between text-xs text-[#aab3aa]"><span>{row.month}</span><span>{keys.map((item) => `${item.label}: ₹${Number(row[item.key] ?? 0).toLocaleString("en-IN")}`).join(" · ")}</span></div><div className="flex h-2 gap-1">{keys.map((item, index) => <div key={item.key} className={`rounded ${colors[index]}`} style={{ width: `${Math.max(0, Number(row[item.key] ?? 0)) / max * 100}%` }} />)}</div></div>)}</div></section>;
}

export default function DashboardPage() {
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [period, setPeriod] = useState("month");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  useEffect(() => {
    const now = new Date();
    const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const startDate = period === "today" ? now : period === "week" ? monday : period === "quarter" ? new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1) : period === "year" ? new Date(now.getFullYear(), 0, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
    const start = period === "custom" && customStart ? customStart : startDate.toLocaleDateString("en-CA");
    const end = period === "custom" && customEnd ? customEnd : now.toLocaleDateString("en-CA");
    Promise.all([
      api.get<Obligation[]>("/api/finance/obligations").catch(() => []),
      api.get<Payment[]>("/api/finance/payments").catch(() => []),
      api.get<Analytics>(`/api/finance/dashboard?start=${start}&end=${end}`).catch(() => null),
    ]).then(([obs, pays, summary]) => {
      setObligations(obs);
      setPayments(pays);
      setAnalytics(summary);
    });
  }, [period, customStart, customEnd]);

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
        <section className="md:hidden rounded-xl border border-[#252b26] bg-[#111512] p-4">
          <h2 className="mb-3 text-sm font-semibold">Quick actions</h2>
          <div className="grid grid-cols-3 gap-2">
            {[['Trading','/trading'],['Brokerage','/brokerage'],['Jewellery','/jewellery'],['Payments','/payments'],['Customers','/customers'],['Suppliers','/suppliers']].map(([label, href]) => <Link key={href} href={href} className="rounded-lg border border-[#303831] bg-[#0d100e] px-2 py-3 text-center text-xs text-[#d9e4da]">{label}</Link>)}
          </div>
          <Link href="/notifications" className="mt-3 block rounded-lg border border-[#31533c] px-3 py-2 text-center text-xs text-[#8be0ac]">View notifications</Link>
        </section>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Business Overview</h1>
          <p className="mt-1 text-sm text-[#788279]">Live summary from PostgreSQL records.</p>
        </div>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard label="Brokerage Earnings" value={money(Number(analytics?.cards.brokerage ?? 0))} change="Confirmed brokerage only" icon="◆" />
          <MetricCard label="Receipts Collected" value={money(Number(analytics?.cards.received ?? stats.totalIn))} change="Selected date range" icon="↗" />
          <MetricCard label="Payments Made" value={money(Number(analytics?.cards.paid ?? stats.totalOut))} change="Selected date range" icon="↘" />
          <MetricCard label="Receivables" value={money(Number(analytics?.cards.receivables ?? stats.receivables))} change="Selected date range" icon="⇢" />
          <MetricCard label="Payables" value={money(Number(analytics?.cards.payables ?? stats.payables))} change="Selected date range" icon="⇠" />
          <MetricCard label="Net Cash Flow" value={money(Number(analytics?.cards.net_cash_flow ?? stats.totalIn - stats.totalOut))} change={`${analytics?.cards.partial_obligations ?? 0} partially paid`} icon="≈" />
          <MetricCard label="Overdue Obligations" value={String(analytics?.cards.overdue_obligations ?? 0)} change="Based on due dates" icon="!" />
        </section>

        <section className="rounded-xl border border-[#252b26] bg-[#111512] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-base font-semibold">Payment trend</h2><p className="mt-1 text-xs text-[#879188]">Canonical INR totals; historical USD payments use their recorded exchange rates.</p></div><div className="flex gap-2"><select className="rounded border border-[#303831] bg-[#0d100e] px-2 py-1 text-xs" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="today">Today</option><option value="week">This week</option><option value="month">This month</option><option value="quarter">This quarter</option><option value="year">This year</option><option value="custom">Custom</option></select>{period === "custom" && <><input type="date" className="rounded border border-[#303831] bg-[#0d100e] px-2 py-1 text-xs" value={customStart} onChange={(e) => setCustomStart(e.target.value)} /><input type="date" className="rounded border border-[#303831] bg-[#0d100e] px-2 py-1 text-xs" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} /></>}</div></div>
          {!analytics?.monthly.length ? <p className="mt-6 text-sm text-[#879188]">No payments in this date range.</p> : <div className="mt-5 space-y-3">{analytics.monthly.map((row) => { const max = Math.max(Number(row.received), Number(row.paid), 1); return <div key={row.month}><div className="mb-1 flex justify-between text-xs text-[#aab3aa]"><span>{row.month}</span><span>In ₹{Number(row.received).toLocaleString("en-IN")} · Out ₹{Number(row.paid).toLocaleString("en-IN")}</span></div><div className="flex h-2 gap-1"><div className="rounded bg-[#5dc98b]" style={{ width: `${Number(row.received) / max * 100}%` }} /><div className="rounded bg-amber-400" style={{ width: `${Number(row.paid) / max * 100}%` }} /></div></div> })}</div>}
          <div className="mt-5 grid grid-cols-3 gap-3 text-xs"><div>INR payments<br/><span className="text-white">₹{Number(analytics?.currency_totals.INR ?? 0).toLocaleString("en-IN")}</span></div><div>USD payments<br/><span className="text-white">${Number(analytics?.currency_totals.USD ?? 0).toLocaleString("en-US")}</span></div><div>USD INR equivalent<br/><span className="text-white">₹{Number(analytics?.currency_totals.USD_inr ?? 0).toLocaleString("en-IN")}</span></div></div>
        </section>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <TrendChart title="Business activity" series={analytics?.series ?? []} keys={[{ key: "trading", label: "Trading" }, { key: "brokerage", label: "Brokerage" }, { key: "jewellery", label: "Jewellery" }, { key: "other_profits", label: "Other Profits" }]} colors={["bg-sky-400", "bg-violet-400", "bg-pink-400", "bg-cyan-400"]} />
          <TrendChart title="Cash flow" series={analytics?.series ?? []} keys={[{ key: "cash_in", label: "Cash in" }, { key: "cash_out", label: "Cash out" }, { key: "bank_in", label: "Bank in" }, { key: "bank_out", label: "Bank out" }]} colors={["bg-emerald-400", "bg-amber-400", "bg-blue-400", "bg-orange-400"]} />
          <TrendChart title="Receipts and payments" series={analytics?.series ?? []} keys={[{ key: "received", label: "Receipts" }, { key: "paid", label: "Payments" }]} colors={["bg-emerald-400", "bg-amber-400"]} />
          <TrendChart title="Receivables and payables" series={analytics?.series ?? []} keys={[{ key: "receivables", label: "Receivables" }, { key: "payables", label: "Payables" }, { key: "outstanding", label: "Outstanding" }]} colors={["bg-green-400", "bg-orange-400", "bg-red-400"]} />
          <TrendChart title="INR and USD payment analytics" series={analytics?.series ?? []} keys={[{ key: "inr", label: "INR" }, { key: "usd_inr", label: "USD → INR" }]} colors={["bg-green-400", "bg-indigo-400"]} />
        </div>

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
