"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api, FIN } from "@/lib/api";
import { downloadCsv, money as formatMoney, toIsoDate } from "@/lib/format";

type Data = Record<string, unknown>;
type PartyEntry = { debit: number; credit: number; date: string; kind: string };
type Party = { id: string; name: string; balance: number; entries: PartyEntry[] };
type ReportRow = { id: string; date: string; module: string; description: string; amount: number; classification: string };

const STORAGE = {
  customers: "bizflow.customers.v1",
  suppliers: "bizflow.suppliers.v1",
  trading: "bizflow.trading.v1",
  brokerage: "bizflow.brokerage.v1",
  jewellery: "bizflow.jewellery.v1",
  other: "bizflow.other-profits.v2",
};
const card = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const muted = "text-sm text-[#98a49b]";
const money = formatMoney;
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : 0;
const text = (v: unknown, fallback = "") => typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : fallback;
const object = (v: unknown): Data => v && typeof v === "object" && !Array.isArray(v) ? v as Data : {};
const list = (v: unknown): Data[] => Array.isArray(v) ? v.filter((x): x is Data => !!x && typeof x === "object" && !Array.isArray(x)) : [];
const date = (v: unknown) => toIsoDate(v) || text(v, "");
function read(key: string): Data {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "{}");
    // An older Other Profits version saved a bare array of investments.
    return Array.isArray(parsed) ? { investments: parsed } : object(parsed);
  } catch { return {}; }
}

/** Older Brokerage-page deals that were already moved into the database must not be counted twice. */
function withoutImportedDeals(brokerage: Data): Data {
  let imported: unknown[] = [];
  try { imported = JSON.parse(localStorage.getItem("bizflow.brokerage.imported.v1") || "[]"); } catch { /* none */ }
  if (!Array.isArray(imported) || !imported.length) return brokerage;
  const done = new Set(imported.map(String));
  const receipts = Object.fromEntries(Object.entries(object(brokerage.receipts)).filter(([id]) => !done.has(id)));
  return { ...brokerage, deals: list(brokerage.deals).filter((d) => !done.has(String(d.id))), receipts };
}

type DbSummary = {
  receivable: { outstanding: string; overdue: string; open_count: number; overdue_count: number };
  payable: { outstanding: string; overdue: string; open_count: number; overdue_count: number };
  brokerage: { earned: string; received: string; outstanding: string };
  cash_total: string; bank_total: string;
  accounts: { id: string; name: string; kind: string; balance: string }[];
};
function partyRows(root: Data, field: "customers" | "suppliers"): Party[] {
  return list(root[field]).map((p, i) => {
    const entries = list(p.entries).map((e) => ({
      debit: num(e.debit), credit: num(e.credit), date: date(e.date), kind: text(e.kind, "manual"),
    }));
    return {
      id: text(p.id, String(i)),
      name: text(p.name, `${field === "customers" ? "Customer" : "Supplier"} ${i + 1}`),
      balance: num(p.openingBalance) + entries.reduce((s, e) => s + e.debit - e.credit, 0),
      entries,
    };
  });
}
function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <div className={card}><p className={muted}>{label}</p><p className="mt-2 text-2xl font-semibold text-[#f1f4f0]">{value}</p>{detail && <p className="mt-2 text-xs text-[#78857c]">{detail}</p>}</div>;
}

export default function FinancialReportsPage() {
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<Record<string, Data>>({});
  const [period, setPeriod] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [report, setReport] = useState("Overview");
  const [db, setDb] = useState<DbSummary | null>(null);
  const [dbError, setDbError] = useState("");

  useEffect(() => {
    let live = true;
    queueMicrotask(() => {
      if (!live) return;
      setData({
        customers: read(STORAGE.customers),
        suppliers: read(STORAGE.suppliers),
        trading: read(STORAGE.trading),
        brokerage: withoutImportedDeals(read(STORAGE.brokerage)),
        jewellery: read(STORAGE.jewellery),
        other: read(STORAGE.other),
      });
      setReady(true);
    });
    api<DbSummary>(`${FIN}/summary`)
      .then((d) => { if (live) { setDb(d); setDbError(""); } })
      .catch((e) => { if (live) setDbError((e as Error).message); });
    return () => { live = false; };
  }, []);

  const customers = useMemo(() => partyRows(data.customers ?? {}, "customers"), [data]);
  const suppliers = useMemo(() => partyRows(data.suppliers ?? {}, "suppliers"), [data]);

  const metrics = useMemo(() => {
    const deals = list(data.brokerage?.deals);
    const receiptsMap = object(data.brokerage?.receipts);
    const brokerageEarned = deals.reduce((s, d) => s + num(d.brokerageEarned), 0);
    const brokerageReceived = deals.reduce((s, d) => s + num(d.brokerageReceived), 0);
    const receiptHistoryTotal = Object.values(receiptsMap).reduce<number>((sum, entries) => sum + list(entries).reduce((s, e) => s + num(e.amount), 0), 0);
    const purchases = list(data.jewellery?.purchases);
    const products = list(data.jewellery?.products);
    const jewellerySales = list(data.jewellery?.sales);
    const jewelleryPurchaseValue = purchases.reduce((s, p) => s + num(p.total), 0);
    const productionCost = products.reduce((s, p) => s + num(p.totalCost), 0);
    const jewellerySalesValue = jewellerySales.reduce((s, sale) => s + num(sale.sellingPrice), 0);
    const investments = list(data.other?.investments);
    const principalInvested = investments.reduce((s, inv) => s + num(inv.principal), 0);
    const principalReturned = investments.reduce((s, inv) => s + list(inv.entries).filter(e => text(e.type) === "Principal Returned").reduce((a, e) => a + num(e.amount), 0), 0);
    const investmentIncome = investments.reduce((s, inv) => s + list(inv.entries).filter(e => text(e.type) !== "Principal Returned").reduce((a, e) => a + num(e.amount), 0), 0);
    const batches = list(data.trading?.batches);
    const originalCarats = batches.reduce((s, b) => s + num(b.originalCarats), 0);
    const soldCarats = batches.reduce((s, b) => s + list(b.sales).reduce((a, sale) => a + num(sale.carats), 0), 0);
    const knownWeightLoss = batches.reduce((s, b) => {
      if (b.physicalRemaining === null || b.physicalRemaining === undefined) return s;
      return s + Math.max(0, num(b.originalCarats) - list(b.sales).reduce((a, sale) => a + num(sale.carats), 0) - num(b.physicalRemaining));
    }, 0);
    return {
      receivables: customers.reduce((s, p) => s + Math.max(0, p.balance), 0),
      customerAdvances: customers.reduce((s, p) => s + Math.max(0, -p.balance), 0),
      payables: suppliers.reduce((s, p) => s + Math.max(0, p.balance), 0),
      supplierAdvances: suppliers.reduce((s, p) => s + Math.max(0, -p.balance), 0),
      brokerageEarned, brokerageReceived, brokerageOutstanding: Math.max(0, brokerageEarned - brokerageReceived),
      receiptHistoryTotal, jewelleryPurchaseValue, productionCost, jewellerySalesValue,
      jewelleryGrossDifference: jewellerySalesValue - productionCost,
      principalInvested, principalReturned, principalOutstanding: Math.max(0, principalInvested - principalReturned), investmentIncome,
      originalCarats, soldCarats, knownWeightLoss,
      batchCount: batches.length, dealCount: deals.length, customerCount: customers.length, supplierCount: suppliers.length,
    };
  }, [data, customers, suppliers]);

  const rows = useMemo<ReportRow[]>(() => {
    const result: ReportRow[] = [];
    customers.forEach(p => p.entries.forEach((e, i) => result.push({
      id: `c-${p.id}-${i}`, date: e.date, module: "Customers", description: `${p.name}: ${e.kind}`,
      amount: e.debit || e.credit, classification: e.kind === "payment" ? "Customer payment entry" : e.kind === "sale" ? "Customer sale entry" : "Manual ledger entry",
    })));
    suppliers.forEach(p => p.entries.forEach((e, i) => result.push({
      id: `s-${p.id}-${i}`, date: e.date, module: "Suppliers", description: `${p.name}: ${e.kind}`,
      amount: e.debit || e.credit, classification: e.kind === "payment" ? "Supplier payment entry" : e.kind === "purchase" ? "Supplier purchase entry" : "Manual ledger entry",
    })));
    list(data.brokerage?.deals).forEach((d, i) => result.push({
      id: `b-${text(d.id, String(i))}`, date: date(d.dealDate), module: "Brokerage",
      description: `Deal ${text(d.reference, "—")} — brokerage earned`,
      amount: num(d.brokerageEarned), classification: "Earned; not necessarily received",
    }));
    const receipts = object(data.brokerage?.receipts);
    Object.entries(receipts).forEach(([dealId, entries]) => list(entries).forEach((e, i) => result.push({
      id: `br-${dealId}-${i}`, date: date(e.date), module: "Brokerage",
      description: `Brokerage receipt — ${text(e.note, "Receipt")}`,
      amount: num(e.amount), classification: "Receipt record; payment method not captured",
    })));
    list(data.jewellery?.purchases).forEach((p, i) => result.push({
      id: `jp-${text(p.id, String(i))}`, date: date(p.date), module: "Jewellery",
      description: `${text(p.type, "Material")} purchase — ${text(p.supplier, "Supplier")}`,
      amount: num(p.total), classification: "Purchase value; actual payment not captured",
    }));
    list(data.jewellery?.sales).forEach((s, i) => result.push({
      id: `js-${text(s.id, String(i))}`, date: date(s.saleDate), module: "Jewellery",
      description: `Jewellery sale — ${text(s.customer, "Customer")}`,
      amount: num(s.sellingPrice), classification: `Sales value; ${text(s.paymentStatus, "payment status unknown")}`,
    }));
    list(data.other?.investments).forEach((inv, i) => {
      result.push({ id: `op-${text(inv.id, String(i))}`, date: date(inv.date), module: "Other Profits", description: `${text(inv.name, "Investment")} — principal invested`, amount: num(inv.principal), classification: "Capital deployed; not an expense" });
      list(inv.entries).forEach((e, j) => result.push({
        id: `ope-${text(inv.id, String(i))}-${j}`, date: date(e.date), module: "Other Profits",
        description: `${text(inv.name, "Investment")} — ${text(e.type, "Entry")}`, amount: num(e.amount),
        classification: text(e.type) === "Principal Returned" ? "Principal returned; not income" : "Investment income",
      }));
    });
    return result.sort((a, b) => a.date.localeCompare(b.date));
  }, [customers, suppliers, data]);

  const filteredRows = useMemo(() => rows.filter(row => {
    if (!row.date) return period === "all";
    if (from && row.date < from) return false;
    if (to && row.date > to) return false;
    if (period === "month") {
      const now = new Date();
      const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      return row.date.startsWith(currentMonth);
    }
    if (period === "year") return row.date.startsWith(String(new Date().getFullYear()));
    return true;
  }), [rows, from, to, period]);

  function exportCsv() {
    downloadCsv("bizflow-financial-report.csv", [
      ["Date", "Module", "Description", "Amount (INR)", "Classification"],
      ...filteredRows.map(r => [r.date, r.module, r.description, r.amount, r.classification]),
    ]);
  }

  const tabs = ["Overview", "Accounts & Payments", "Receivables & Payables", "Brokerage", "Jewellery", "Trading & Weight Loss", "Other Profits", "Activity Register"];
  if (!ready) return <AppLayout><main className="p-8 text-sm text-[#9aa69c]">Loading financial reports…</main></AppLayout>;

  return (
    <AppLayout>
      <main className="min-h-screen space-y-6 bg-[#0b0e0c] p-4 text-[#eef2ee] md:p-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#65bd88]">Financials</p>
            <h1 className="mt-2 text-3xl font-semibold">Financial Reports</h1>
            <p className="mt-2 max-w-3xl text-sm text-[#98a49b]">Reports calculated from records currently saved in BizFlow. Figures retain their original business meaning and are not automatically treated as cash flow or net profit.</p>
          </div>
          <button onClick={exportCsv} className="rounded-lg border border-[#347c50] bg-[#173322] px-4 py-2.5 text-sm font-medium text-[#b8e7c7] hover:bg-[#1d402b]">Export activity CSV</button>
        </header>

        <div className="flex flex-wrap gap-2">
          {tabs.map(tab => <button key={tab} onClick={() => setReport(tab)} className={`rounded-lg border px-3 py-2 text-sm ${report === tab ? "border-[#347c50] bg-[#173322] text-[#b8e7c7]" : "border-[#2a322c] bg-[#111512] text-[#b8c2ba]"}`}>{tab}</button>)}
        </div>

        {report === "Overview" && <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Customer receivables" value={money(metrics.receivables)} detail="Positive customer ledger balances" />
            <Stat label="Supplier payables" value={money(metrics.payables)} detail="Positive supplier ledger balances" />
            <Stat label="Brokerage outstanding" value={money(metrics.brokerageOutstanding + num(db?.brokerage.outstanding))} detail="Database plus older browser-only deals" />
            <Stat label="External investment income" value={money(metrics.investmentIncome)} detail="Excludes principal returned" />
          </section>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Jewellery sales value" value={money(metrics.jewellerySalesValue)} detail="Recorded sale values, not confirmed receipts" />
            <Stat label="Jewellery purchase value" value={money(metrics.jewelleryPurchaseValue)} detail="Recorded material purchase totals" />
            <Stat label="Trading stock purchased" value={`${metrics.originalCarats.toFixed(2)} ct`} detail={`${metrics.batchCount} own-stock batches recorded`} />
            <Stat label="Known weight loss" value={`${metrics.knownWeightLoss.toFixed(2)} ct`} detail="Only batches with physical remaining recorded" />
          </section>
        </>}

        {report === "Accounts & Payments" && <section className={card}>
          <h2 className="text-lg font-semibold">Accounts and payments (database)</h2>
          <p className={`mt-1 ${muted}`}>Exact figures from Payments, Cash Book and Bank Book.</p>
          {dbError && <p role="alert" className="mt-3 text-sm text-[#d7bc82]">{dbError}</p>}
          {db && <>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Cash in hand" value={money(num(db.cash_total))} />
              <Stat label="Bank balance" value={money(num(db.bank_total))} />
              <Stat label="To receive" value={money(num(db.receivable.outstanding))} detail={`${money(num(db.receivable.overdue))} overdue`} />
              <Stat label="To pay" value={money(num(db.payable.outstanding))} detail={`${money(num(db.payable.overdue))} overdue`} />
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <Stat label="Brokerage earned" value={money(num(db.brokerage.earned))} />
              <Stat label="Brokerage received" value={money(num(db.brokerage.received))} />
              <Stat label="Brokerage still due" value={money(num(db.brokerage.outstanding))} />
            </div>
            <h3 className="mb-2 mt-6 font-medium">Accounts</h3>
            {db.accounts.length ? db.accounts.map(a => <div key={a.id} className="flex justify-between border-b border-[#252b26] py-3 text-sm"><span>{a.name} <span className="text-xs text-[#78857c]">({a.kind})</span></span><span>{money(num(a.balance))}</span></div>) : <p className={muted}>No accounts yet.</p>}
          </>}
          {!db && !dbError && <p className={`mt-3 ${muted}`}>Loading…</p>}
        </section>}

        {report === "Receivables & Payables" && <section className={card}>
          <h2 className="text-lg font-semibold">Party balances</h2>
          <p className={`mt-1 ${muted}`}>Calculated as opening balance + debit − credit.</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div><h3 className="mb-2 font-medium">Customers</h3>{customers.length ? customers.map(p => <div key={p.id} className="flex justify-between border-b border-[#252b26] py-3 text-sm"><span>{p.name}</span><span className={p.balance >= 0 ? "text-[#8bd4a8]" : "text-[#e6c27a]"}>{money(p.balance)}</span></div>) : <p className={muted}>No customer records.</p>}</div>
            <div><h3 className="mb-2 font-medium">Suppliers</h3>{suppliers.length ? suppliers.map(p => <div key={p.id} className="flex justify-between border-b border-[#252b26] py-3 text-sm"><span>{p.name}</span><span className={p.balance >= 0 ? "text-[#e6c27a]" : "text-[#8bd4a8]"}>{money(p.balance)}</span></div>) : <p className={muted}>No supplier records.</p>}</div>
          </div>
          <p className="mt-4 text-xs text-[#9aa69c]">For customers, a positive balance means the customer owes the business. For suppliers, a positive balance means the business owes the supplier. Negative balances represent advances/credit in the opposite direction.</p>
        </section>}

        {report === "Brokerage" && <section className={card}>
          <h2 className="text-lg font-semibold">Brokerage performance</h2>
          <p className={`mt-1 ${muted}`}>Deals saved in the database, including cash and bank receipts. For a date range and a route breakdown, open Brokerage, then Report.</p>
          {dbError && <p role="alert" className="mt-3 text-sm text-[#d7bc82]">{dbError}</p>}
          {db && <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Stat label="Earned" value={money(num(db.brokerage.earned))} />
            <Stat label="Received" value={money(num(db.brokerage.received))} />
            <Stat label="Still due" value={money(num(db.brokerage.outstanding))} />
          </div>}
          {metrics.dealCount > 0 && <div className="mt-6 border-t border-[#252b26] pt-4">
            <h3 className="font-medium">Older deals saved only in this browser</h3>
            <p className={`mt-1 ${muted}`}>Not yet imported. Use the import panel on the Brokerage page to move them into the database.</p>
            <div className="mt-3 grid gap-4 sm:grid-cols-3"><Stat label="Deals" value={String(metrics.dealCount)} /><Stat label="Earned" value={money(metrics.brokerageEarned)} /><Stat label="Outstanding" value={money(metrics.brokerageOutstanding)} /></div>
          </div>}
        </section>}

        {report === "Jewellery" && <section className={card}>
          <h2 className="text-lg font-semibold">Jewellery activity</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Material purchases" value={money(metrics.jewelleryPurchaseValue)} />
            <Stat label="Production cost sheets" value={money(metrics.productionCost)} detail="Cost allocations; not additional purchases" />
            <Stat label="Sales value" value={money(metrics.jewellerySalesValue)} />
            <Stat label="Sales less production cost" value={money(metrics.jewelleryGrossDifference)} detail="Indicative only; not final net profit" />
          </div>
          <p className="mt-4 text-xs text-[#9aa69c]">Actual partial payment amounts are not captured in this module. Purchase and sales values must not be assumed to equal cash/bank movements.</p>
        </section>}

        {report === "Trading & Weight Loss" && <section className={card}>
          <h2 className="text-lg font-semibold">Own-stock inventory movement</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3"><Stat label="Original carats" value={`${metrics.originalCarats.toFixed(2)} ct`} /><Stat label="Sold carats" value={`${metrics.soldCarats.toFixed(2)} ct`} /><Stat label="Known weight loss" value={`${metrics.knownWeightLoss.toFixed(2)} ct`} /></div>
          <p className="mt-4 text-xs text-[#9aa69c]">Weight loss is calculated only where a physical remaining quantity was recorded: original carats − sold carats − physical remaining. It is an inventory variance, not an automatic cash expense. Without-own-stock deals are not included in this inventory total.</p>
        </section>}

        {report === "Other Profits" && <section className={card}>
          <h2 className="text-lg font-semibold">External investments and income</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Principal invested" value={money(metrics.principalInvested)} />
            <Stat label="Principal returned" value={money(metrics.principalReturned)} />
            <Stat label="Principal outstanding" value={money(metrics.principalOutstanding)} />
            <Stat label="Investment income" value={money(metrics.investmentIncome)} />
          </div>
          <p className="mt-4 text-xs text-[#9aa69c]">Principal invested and principal returned are capital movements, not income. Investment income includes all entry types other than Principal Returned.</p>
        </section>}

        {report === "Activity Register" && <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold">Source activity register</h2><p className={muted}>Amounts retain their module-specific classification.</p></div>
            <div className="flex flex-wrap gap-2">
              <select value={period} onChange={e => setPeriod(e.target.value)} className="rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2 text-sm"><option value="all">All dates</option><option value="month">This month</option><option value="year">This year</option></select>
              <input type="date" value={from} onChange={e => { setFrom(e.target.value); setPeriod("all"); }} className="rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2 text-sm" />
              <input type="date" value={to} onChange={e => { setTo(e.target.value); setPeriod("all"); }} className="rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="mt-4 overflow-x-auto"><table className="w-full min-w-212.5 text-left text-sm"><thead className="border-b border-[#303831] text-xs uppercase text-[#9aa69c]"><tr><th className="px-3 py-3">Date</th><th className="px-3 py-3">Module</th><th className="px-3 py-3">Description</th><th className="px-3 py-3">Classification</th><th className="px-3 py-3 text-right">Amount</th></tr></thead><tbody className="divide-y divide-[#252b26]">{filteredRows.map(r => <tr key={r.id}><td className="whitespace-nowrap px-3 py-3">{r.date || "—"}</td><td className="px-3 py-3">{r.module}</td><td className="px-3 py-3">{r.description}</td><td className="px-3 py-3 text-[#9aa69c]">{r.classification}</td><td className="whitespace-nowrap px-3 py-3 text-right">{money(r.amount)}</td></tr>)}</tbody></table></div>
          <p className="mt-3 text-xs text-[#9aa69c]">{filteredRows.length} activity record(s). Date filters apply to records with a saved date.</p>
        </section>}

        <section className="rounded-xl border border-[#55472a] bg-[#19160f] p-4">
          <p className="text-sm font-medium text-[#e8d7a9]">Important reporting limitations</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-[#c9bea0]">
            <li>This report reads existing browser storage only. It does not write to or modify source module records.</li>
            <li>Cash Book, Bank Book, receivables, payables and brokerage held in the database are on the “Accounts &amp; Payments” tab. The other tabs read records saved in this browser by the older pages, so the two sets are not added together.</li>
            <li>Trading batch purchase/sale money values are not reported as revenue or expenses because own-stock sale records store carats and dates, not actual payment values.</li>
            <li>Jewellery purchase/sale values are operational values; actual payments and partial receipts are not fully captured.</li>
            <li>Brokerage earned and brokerage receipts are shown separately. Receipts lack payment method.</li>
            <li>This is a management reporting view, not a statutory P&amp;L, GST return, balance sheet or audited statement.</li>
          </ul>
        </section>
      </main>
    </AppLayout>
  );
}
