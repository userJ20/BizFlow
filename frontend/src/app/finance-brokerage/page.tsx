"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import AppLayout from "@/components/AppLayout";
import {
  AmountForm, box, Field, FormShell, HistoryPanel, label, PayForm, RescheduleForm, reminderText,
  type Account, type Item,
} from "@/components/PayForms";
import { api, FIN } from "@/lib/api";
import { downloadCsv, formatDate, money, newId, todayLocal, toIsoDate } from "@/lib/format";

const BASE = `${FIN}/brokerage`;
const OLD_KEY = "bizflow.brokerage.v1";
const IMPORTED_KEY = "bizflow.brokerage.imported.v1";

type Route = "customer_to_owner" | "customer_to_supplier" | "supplier_to_owner" | "supplier_to_customer";
type Leg = Item & { leg: "buyer" | "seller"; route: Route; original_due: string | null };
type Deal = {
  id: string; reference: string; deal_date: string; buyer: string; seller: string;
  quality: string; sieve: string; pieces: number | null; carats: string | null; rate: string | null;
  deal_value: string; notes: string; status: "active" | "cancelled"; cancel_reason: string | null;
  legs: Leg[]; earned: string; received: string; outstanding: string; overdue: string;
};
type Party = { id: string; name: string };
type Report = {
  earned: string; received_to_date: string; outstanding: string; overdue: string; received_in_period: string;
  by_route: { route: string; earned: string; received: string; outstanding: string }[];
  deals: { deal_id: string | null; kind: string; reference: string; deal_date: string; buyer: string; seller: string;
    deal_value: string | null; earned: string; received: string; outstanding: string; overdue: string }[];
};
type Panel = { dealId: string; legId?: string; kind: "pay" | "due" | "amount" | "history" | "cancel"; key: string };

const ROUTE_TEXT: Record<string, string> = {
  customer_to_owner: "Customer pays me directly",
  customer_to_supplier: "Customer pays via supplier",
  supplier_to_owner: "Supplier pays me directly",
  supplier_to_customer: "Supplier pays via customer",
  standalone: "Single fee (older entry)",
};
const BUYER_ROUTES: Route[] = ["customer_to_owner", "customer_to_supplier"];
const SELLER_ROUTES: Route[] = ["supplier_to_owner", "supplier_to_customer"];
const TABS = ["Deals", "New deal", "Report"] as const;
const card = "rounded-xl border border-[#252b26] bg-[#111512] p-4";
const muted = "text-xs text-[#8e988f]";

function Stat({ title, value, note }: { title: string; value: string; note?: string }) {
  return (
    <div className={card}>
      <p className={muted}>{title}</p>
      <p className="mt-2 text-xl font-semibold text-[#f1f4f0]">{value}</p>
      {note && <p className={`mt-1 ${muted}`}>{note}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ new deal

type LegForm = { on: boolean; basis: "percent" | "fixed"; value: string; route: Route; terms: string };

function NewDealForm({ customers, suppliers, onCreate }: {
  customers: Party[]; suppliers: Party[]; onCreate: (body: object) => Promise<void>;
}) {
  const [dealId, setDealId] = useState(() => newId()); // a retry after a failed save reuses this ID
  const [buyerLink, setBuyerLink] = useState("");
  const [sellerLink, setSellerLink] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [legs, setLegs] = useState<Record<"buyer" | "seller", LegForm>>({
    buyer: { on: true, basis: "percent", value: "1", route: "customer_to_owner", terms: "0" },
    seller: { on: false, basis: "percent", value: "", route: "supplier_to_owner", terms: "0" },
  });
  const setLeg = (side: "buyer" | "seller", patch: Partial<LegForm>) =>
    setLegs((current) => ({ ...current, [side]: { ...current[side], ...patch } }));

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const chosen = (["buyer", "seller"] as const).filter((side) => legs[side].on);
    if (!chosen.length) { setError("Turn on at least one brokerage share (buyer and/or seller)."); return; }
    setError("");
    setBusy(true);
    try {
      await onCreate({
        id: dealId,
        reference: f.reference ?? "",
        deal_date: f.deal_date,
        buyer: buyerLink ? customers.find((c) => c.id === buyerLink)?.name : f.buyer,
        seller: sellerLink ? suppliers.find((s) => s.id === sellerLink)?.name : f.seller,
        buyer_customer_id: buyerLink || null,
        seller_supplier_id: sellerLink || null,
        quality: f.quality ?? "", sieve: f.sieve ?? "",
        pieces: f.pieces ? Number(f.pieces) : null,
        carats: f.carats || null, rate: f.rate || null,
        deal_value: f.deal_value, notes: f.notes ?? "",
        legs: chosen.map((side) => ({
          payer: side, route: legs[side].route, terms_days: Number(legs[side].terms || 0),
          [legs[side].basis]: legs[side].value,
        })),
      });
      form.reset();
      setDealId(newId());
      setBuyerLink(""); setSellerLink("");
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  const legBox = (side: "buyer" | "seller") => {
    const l = legs[side];
    const routes = side === "buyer" ? BUYER_ROUTES : SELLER_ROUTES;
    return (
      <fieldset className="grid gap-3 rounded-lg border border-[#303831] p-3 sm:grid-cols-4">
        <legend className="px-1 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={l.on} onChange={(e) => setLeg(side, { on: e.target.checked })} />
            {side === "buyer" ? "Buyer pays brokerage" : "Seller pays brokerage"}
          </label>
        </legend>
        {l.on && (
          <>
            <label className={label}>Basis
              <select className={box} value={l.basis} onChange={(e) => setLeg(side, { basis: e.target.value as LegForm["basis"] })}>
                <option value="percent">Percent of deal value</option><option value="fixed">Fixed amount</option>
              </select>
            </label>
            <label className={label}>{l.basis === "percent" ? "Percent" : "Amount"}
              <input required type="number" min="0" step={l.basis === "percent" ? "any" : "0.01"} className={box}
                value={l.value} onChange={(e) => setLeg(side, { value: e.target.value })} />
            </label>
            <label className={label}>How it is settled
              <select className={box} value={l.route} onChange={(e) => setLeg(side, { route: e.target.value as Route })}>
                {routes.map((r) => <option key={r} value={r}>{ROUTE_TEXT[r]}</option>)}
              </select>
            </label>
            <label className={label}>Payment terms (days)
              <input type="number" min="0" max="3650" step="1" className={box} value={l.terms}
                onChange={(e) => setLeg(side, { terms: e.target.value })} />
            </label>
          </>
        )}
      </fieldset>
    );
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field name="reference" text="Reference (blank = automatic)" required={false} maxLength={50} />
        <Field name="deal_date" text="Deal date" type="date" defaultValue={todayLocal()} />
        <Field name="deal_value" text="Deal value" type="number" step="0.01" min="0.01" />

        <label className={label}>Buyer (customer)
          <select className={box} value={buyerLink} onChange={(e) => setBuyerLink(e.target.value)}>
            <option value="">Type a name instead</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <Field name="buyer" text="Buyer name" required={!buyerLink} disabled={!!buyerLink} maxLength={255} />
        <span />
        <label className={label}>Seller (supplier)
          <select className={box} value={sellerLink} onChange={(e) => setSellerLink(e.target.value)}>
            <option value="">Type a name instead</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <Field name="seller" text="Seller name" required={!sellerLink} disabled={!!sellerLink} maxLength={255} />
        <span />

        <Field name="quality" text="Quality" required={false} maxLength={100} />
        <Field name="sieve" text="Sieve" required={false} maxLength={100} />
        <Field name="pieces" text="Pieces" type="number" min="0" step="1" required={false} />
        <Field name="carats" text="Carats" type="number" min="0" step="0.001" required={false} />
        <Field name="rate" text="Rate" type="number" min="0" step="0.01" required={false} />
        <Field name="notes" text="Notes" required={false} maxLength={500} />
      </div>

      <div className="space-y-3">
        <p className="text-sm font-semibold">Brokerage you are owed</p>
        <p className={muted}>Each side is a separate amount with its own due date and part-payments.</p>
        {legBox("buyer")}
        {legBox("seller")}
      </div>

      {error && <p role="alert" className="text-sm text-[#d7bc82]">{error}</p>}
      <button disabled={busy} className="rounded-lg bg-[#193b29] px-4 py-2 text-sm text-[#8bd4a8] disabled:opacity-50">
        {busy ? "SavingΓÇª" : "Save deal"}
      </button>
    </form>
  );
}

// ------------------------------------------------------------------ report

function ReportView() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    const query = new URLSearchParams({ ...(from && { from }), ...(to && { to }) }).toString();
    api<Report>(`${BASE}/report${query ? `?${query}` : ""}`)
      .then((d) => { if (live) { setData(d); setError(""); } })
      .catch((e) => live && setError((e as Error).message));
    return () => { live = false; };
  }, [from, to]);

  function exportCsv() {
    if (!data) return;
    downloadCsv("brokerage-report.csv", [
      ["Reference", "Date", "Buyer", "Seller", "Deal value", "Earned", "Received", "Outstanding", "Overdue"],
      ...data.deals.map((d) => [d.reference, d.deal_date, d.buyer, d.seller, d.deal_value ?? "", d.earned, d.received, d.outstanding, d.overdue]),
    ]);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className={label}>From deal date<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={box} /></label>
        <label className={label}>To deal date<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={box} /></label>
        <button className={box} onClick={() => { setFrom(""); setTo(""); }}>All time</button>
        <button className={box} onClick={exportCsv} disabled={!data}>Export CSV</button>
      </div>
      {error && <p role="alert" className="text-sm text-[#d7bc82]">{error}</p>}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Stat title="Earned" value={money(data.earned)} note="Deals in this period" />
            <Stat title="Received so far" value={money(data.received_to_date)} note="For those deals" />
            <Stat title="Still due" value={money(data.outstanding)} />
            <Stat title="Overdue" value={money(data.overdue)} />
            <Stat title="Received in period" value={money(data.received_in_period)} note="Money in, any deal" />
          </div>
          <section className={card}>
            <h2 className="mb-2 font-semibold">By settlement route</h2>
            {data.by_route.length ? (
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-[#8e988f]"><tr><th className="py-1">Route</th><th className="text-right">Earned</th><th className="text-right">Received</th><th className="text-right">Due</th></tr></thead>
                <tbody>{data.by_route.map((r) => (
                  <tr key={r.route} className="border-t border-[#252b26]">
                    <td className="py-2">{ROUTE_TEXT[r.route] ?? r.route}</td>
                    <td className="text-right">{money(r.earned)}</td><td className="text-right">{money(r.received)}</td><td className="text-right">{money(r.outstanding)}</td>
                  </tr>))}</tbody>
              </table>
            ) : <p className={muted}>No brokerage in this period.</p>}
          </section>
          <section className={`${card} overflow-x-auto`}>
            <h2 className="mb-2 font-semibold">Deals</h2>
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs text-[#8e988f]"><tr><th className="py-1">Reference</th><th>Date</th><th>Buyer / Seller</th><th className="text-right">Earned</th><th className="text-right">Received</th><th className="text-right">Due</th></tr></thead>
              <tbody>{data.deals.map((d, i) => (
                <tr key={`${d.deal_id}-${i}`} className="border-t border-[#252b26]">
                  <td className="py-2">{d.reference}</td><td>{formatDate(d.deal_date)}</td>
                  <td>{d.buyer}{d.seller ? ` / ${d.seller}` : ""}</td>
                  <td className="text-right">{money(d.earned)}</td><td className="text-right">{money(d.received)}</td>
                  <td className="text-right">{money(d.outstanding)}{Number(d.overdue) > 0 && <span className="ml-1 text-xs text-red-300">({money(d.overdue)} overdue)</span>}</td>
                </tr>))}
                {!data.deals.length && <tr><td colSpan={6} className="py-3 text-[#8e988f]">Nothing in this period.</td></tr>}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ import from this browser

type OldDeal = {
  id: number; reference?: string; buyer?: string; seller?: string; quality?: string; sieve?: string;
  pieces?: number; carats?: number; rate?: number; dealValue?: number; brokerageEarned?: number;
  dealDate?: string; dueDate?: string; notes?: string; dealStatus?: string;
};
type OldReceipt = { id: number; date?: string; amount?: number; note?: string };

/** A stable UUID from an old numeric id, so importing twice can never create duplicates. */
function stableId(prefix: string, oldId: unknown): string {
  const n = Number(oldId);
  if (!Number.isFinite(n) || n < 0) return newId();
  return `${prefix}0000000-0000-4000-8000-${Math.floor(n).toString(16).padStart(12, "0")}`;
}

function readOld(): { deals: OldDeal[]; receipts: Record<string, OldReceipt[]>; done: number[] } {
  try {
    const parsed = JSON.parse(localStorage.getItem(OLD_KEY) || "{}");
    const done = JSON.parse(localStorage.getItem(IMPORTED_KEY) || "[]");
    return {
      deals: Array.isArray(parsed.deals) ? parsed.deals : [],
      receipts: parsed.receipts && typeof parsed.receipts === "object" ? parsed.receipts : {},
      done: Array.isArray(done) ? done : [],
    };
  } catch {
    return { deals: [], receipts: {}, done: [] };
  }
}

function ImportPanel({ accounts, onDone }: { accounts: Account[]; onDone: () => void }) {
  const [old, setOld] = useState<ReturnType<typeof readOld> | null>(null);
  const [payer, setPayer] = useState<"buyer" | "seller">("buyer");
  const [withReceipts, setWithReceipts] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");

  useEffect(() => { setOld(readOld()); }, []);
  const todo = old ? old.deals.filter((d) => !old.done.includes(d.id) && d.dealStatus !== "Cancelled") : [];
  if (!old || (!todo.length && !result)) return null;
  const receiptCount = todo.reduce((n, d) => n + (old.receipts[String(d.id)]?.length ?? 0), 0);
  const account = accounts.find((a) => a.id === accountId) ?? accounts[0];

  async function run() {
    if (!old) return;
    setBusy(true);
    let deals = 0, receipts = 0, skipped = 0;
    const failures: string[] = [];
    const done = [...old.done];
    for (const d of todo) {
      const fee = Math.round(Number(d.brokerageEarned) * 100) / 100;
      const value = Number(d.dealValue);
      if (!(fee > 0) || !(value > 0)) { skipped++; continue; }
      const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
      const body = {
        id: stableId("a", d.id), reference: text(d.reference, 50),
        deal_date: toIsoDate(d.dealDate) || todayLocal(),
        buyer: text(d.buyer, 255) || "Buyer", seller: text(d.seller, 255) || "Seller",
        quality: text(d.quality, 100), sieve: text(d.sieve, 100),
        pieces: Number(d.pieces) > 0 ? Math.round(Number(d.pieces)) : null,
        carats: Number(d.carats) > 0 ? Number(d.carats).toFixed(3) : null,
        rate: Number(d.rate) > 0 ? Number(d.rate).toFixed(2) : null,
        deal_value: value.toFixed(2), notes: text(d.notes, 500),
        legs: [{ payer, fixed: fee.toFixed(2), due_date: toIsoDate(d.dueDate) || undefined }],
      };
      try {
        let saved: Deal;
        try { saved = await api<Deal>(`${BASE}/deals`, { method: "POST", json: body }); }
        catch (e) {
          if (!/already used/i.test((e as Error).message) || !body.reference) throw e;
          saved = await api<Deal>(`${BASE}/deals`, { method: "POST", json: { ...body, reference: `${body.reference}-${d.id}` } });
        }
        deals++;
        if (withReceipts && account) {
          for (const r of old.receipts[String(d.id)] ?? []) {
            if (!(Number(r.amount) > 0)) continue;
            await api(`${FIN}/obligations/${saved.legs[0].id}/payments`, {
              method: "POST",
              json: {
                id: stableId("b", r.id), account_id: account.id, amount: Number(r.amount).toFixed(2),
                paid_on: toIsoDate(r.date) || todayLocal(), method: account.kind === "cash" ? "cash" : "bank",
                notes: `Imported from the older Brokerage page${r.note ? `: ${r.note}` : ""}`.slice(0, 500),
              },
            });
            receipts++;
          }
        }
        done.push(d.id);
        localStorage.setItem(IMPORTED_KEY, JSON.stringify(done));
      } catch (e) {
        failures.push(`${d.reference || `Deal ${d.id}`}: ${(e as Error).message}`);
      }
    }
    setOld(readOld());
    setBusy(false);
    setResult(`Imported ${deals} deal(s)${withReceipts ? ` and ${receipts} receipt(s)` : ""}.${skipped ? ` Skipped ${skipped} with no value or fee.` : ""}${failures.length ? ` Not imported: ${failures.join("; ")}` : ""}`);
    onDone();
  }

  return (
    <section className={`${card} space-y-3 border-[#55472a] bg-[#19160f]`}>
      <h2 className="font-semibold text-[#e8d7a9]">Move older deals into the database</h2>
      {todo.length > 0 && (
        <>
          <p className="text-sm text-[#c9bea0]">
            {todo.length} deal(s) from the older Brokerage page are saved only in this browser. Import them so they show in
            reports, ledgers and reminders. Your browser copy is kept; imported deals are hidden from the old views automatically.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className={label}>Who owes the brokerage on these deals?
              <select className={box} value={payer} onChange={(e) => setPayer(e.target.value as "buyer" | "seller")}>
                <option value="buyer">The buyer</option><option value="seller">The seller</option>
              </select>
            </label>
            {receiptCount > 0 && (
              <label className="flex items-center gap-2 text-sm text-[#c9bea0]">
                <input type="checkbox" checked={withReceipts} onChange={(e) => setWithReceipts(e.target.checked)} />
                Also import {receiptCount} receipt(s)
              </label>
            )}
            {withReceipts && (
              <label className={label}>Received into
                <select className={box} value={account?.id ?? ""} onChange={(e) => setAccountId(e.target.value)}>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.kind})</option>)}
                </select>
              </label>
            )}
            <button disabled={busy || (withReceipts && !account)} onClick={() => void run()} className={`${box} text-[#8bd4a8] disabled:opacity-50`}>
              {busy ? "ImportingΓÇª" : "Import deals"}
            </button>
          </div>
          {withReceipts && (
            <p className="text-xs text-[#c9bea0]">
              Imported receipts are added to that account&apos;s book on their original dates, so set the account&apos;s opening
              balance to what it was before those dates to avoid counting the money twice. If unsure, import deals only and record receipts yourself.
            </p>
          )}
        </>
      )}
      {result && <p role="status" className="text-sm text-[#d7bc82]">{result}</p>}
    </section>
  );
}

// ------------------------------------------------------------------ page

export default function BrokeragePage() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Deals");
  const [state, setState] = useState<"active" | "cancelled">("active");
  const [deals, setDeals] = useState<Deal[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [customers, setCustomers] = useState<Party[]>([]);
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    try {
      const [list, accs, cust, supp] = await Promise.all([
        api<Deal[]>(`${BASE}/deals?state=${state}`),
        api<Account[]>(`${FIN}/accounts`),
        api<Party[]>("/api/customers").catch(() => []),
        api<Party[]>("/api/suppliers").catch(() => []),
      ]);
      if (ticket !== latest.current) return;
      setDeals(list); setAccounts(accs); setCustomers(cust); setSuppliers(supp); setLoading(false);
    } catch (e) {
      if (ticket === latest.current) { setMessage((e as Error).message); setLoading(false); }
    }
  }, [state]);
  useEffect(() => { void load(); }, [load]);

  async function save(path: string, json: object, done: string) {
    try { await api(path, { method: "POST", json }); setMessage(done); setPanel(null); await load(); }
    catch (e) { setMessage((e as Error).message); throw e; }
  }

  const toggle = (dealId: string, kind: Panel["kind"], legId?: string) =>
    setPanel(panel && panel.dealId === dealId && panel.kind === kind && panel.legId === legId ? null : { dealId, legId, kind, key: newId() });

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? deals.filter((d) => [d.reference, d.buyer, d.seller, d.quality].some((v) => v.toLowerCase().includes(q))) : deals;
  }, [deals, search]);
  const totals = shown.reduce((t, d) => ({
    earned: t.earned + Number(d.earned), received: t.received + Number(d.received), outstanding: t.outstanding + Number(d.outstanding),
  }), { earned: 0, received: 0, outstanding: 0 });

  return (
    <AppLayout>
      <main className="mx-auto max-w-5xl space-y-4 p-4 sm:p-7">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#65bd88]">Financials</p>
          <h1 className="mt-1 text-2xl font-semibold">Brokerage</h1>
          <p className="mt-1 text-sm text-[#9aa69c]">
            Deals you brokered and the brokerage owed to you. Money received here goes straight into your Cash Book or Bank Book.
          </p>
        </div>

        <nav className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button key={t} onClick={() => { setTab(t); setPanel(null); }} className={`${box} ${t === tab ? "text-[#55d18f]" : ""}`}>{t}</button>
          ))}
        </nav>
        {message && <p role="status" className="text-sm text-[#d7bc82]">{message}</p>}

        {tab === "Deals" && (
          <>
            <ImportPanel accounts={accounts} onDone={() => void load()} />
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat title="Earned" value={money(totals.earned)} />
              <Stat title="Received" value={money(totals.received)} />
              <Stat title="Still due" value={money(totals.outstanding)} />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select aria-label="Deal status" className={box} value={state} onChange={(e) => { setState(e.target.value as typeof state); setLoading(true); setPanel(null); }}>
                <option value="active">Active deals</option><option value="cancelled">Cancelled deals</option>
              </select>
              <input aria-label="Search deals" placeholder="Search reference, party or qualityΓÇª" className={`${box} min-w-64 flex-1`}
                value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>

            <ul className="space-y-3">
              {shown.map((d) => (
                <li key={d.id} className={`${card} space-y-3`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{d.reference} <span className={muted}>┬╖ {formatDate(d.deal_date)}</span>
                        {d.status === "cancelled" && <span className="ml-2 rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] text-red-300">Cancelled</span>}</p>
                      <p className="text-sm text-[#c2ccc3]">{d.buyer} ΓåÉ {d.seller}</p>
                      <p className={muted}>
                        Deal value {money(d.deal_value)}
                        {[d.quality, d.sieve && `sieve ${d.sieve}`, d.pieces != null && `${d.pieces} pcs`, d.carats && `${Number(d.carats)} ct`, d.rate && `@ ${money(d.rate)}`]
                          .filter(Boolean).map((x) => ` ┬╖ ${x}`).join("")}
                      </p>
                      {d.notes && <p className={muted}>{d.notes}</p>}
                      {d.cancel_reason && <p className={muted}>Cancelled: {d.cancel_reason}</p>}
                    </div>
                    <div className="text-right text-sm">
                      <p>Earned {money(d.earned)}</p>
                      <p className={muted}>Received {money(d.received)} ┬╖ Due {money(d.outstanding)}</p>
                    </div>
                  </div>

                  <ul className="space-y-2">
                    {d.legs.map((l) => {
                      const open = panel?.dealId === d.id && panel.legId === l.id ? panel : null;
                      return (
                        <li key={l.id} className="space-y-2 rounded-lg border border-[#252b26] p-3 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p>{l.leg === "buyer" ? "Buyer" : "Seller"} share ┬╖ {l.party_name} ┬╖ <strong>{money(l.amount)}</strong></p>
                              <p className={muted}>
                                {ROUTE_TEXT[l.route]} ┬╖ {l.status}
                                {l.status !== "paid" && l.status !== "cancelled" && ` ┬╖ due ${formatDate(l.due_date)}`}
                                {l.reminder ? ` ┬╖ ${reminderText(l.reminder)}` : ""}
                                {l.status === "partial" && ` ┬╖ received ${money(l.paid)}`}
                              </p>
                            </div>
                            {d.status === "active" && (
                              <div className="flex flex-wrap items-center gap-2">
                                {l.status !== "paid" && <button className={box} onClick={() => toggle(d.id, "pay", l.id)}>Receive {money(l.outstanding)}</button>}
                                {l.status !== "paid" && <button className={box} onClick={() => toggle(d.id, "due", l.id)}>Due date</button>}
                                {l.status !== "paid" && <button className={box} onClick={() => toggle(d.id, "amount", l.id)}>Adjust</button>}
                                <button className={box} onClick={() => toggle(d.id, "history", l.id)}>History</button>
                              </div>
                            )}
                          </div>
                          {open?.kind === "pay" && (
                            <PayForm key={open.key} row={l} accounts={accounts} title="Record brokerage received"
                              onSave={(v) => save(`${FIN}/obligations/${l.id}/payments`, { ...v, id: open.key }, "Brokerage received.")} />
                          )}
                          {open?.kind === "due" && (
                            <RescheduleForm key={open.key} row={l} onSave={(v) => save(`${FIN}/obligations/${l.id}/due-date`, v, "Due date changed.")} />
                          )}
                          {open?.kind === "amount" && (
                            <AmountForm key={open.key} row={l} onSave={(v) => save(`${FIN}/obligations/${l.id}/amount`, v, "Amount changed.")} />
                          )}
                          {open?.kind === "history" && <HistoryPanel id={l.id} />}
                        </li>
                      );
                    })}
                  </ul>

                  {d.status === "active" && (
                    <div>
                      <button className={`${box} text-xs`} onClick={() => toggle(d.id, "cancel")}>Cancel deal (entered by mistake)</button>
                      {panel?.dealId === d.id && panel.kind === "cancel" && (
                        <div className="mt-2">
                          <FormShell key={panel.key} title="Cancel this deal" button="Cancel deal"
                            onSave={(v) => save(`${BASE}/deals/${d.id}/cancel`, v, "Deal cancelled.")}>
                            <Field name="reason" text="Reason" maxLength={255} />
                            <p className={`${muted} sm:col-span-2`}>
                              Only possible before any brokerage is received. Afterwards, use Adjust on the share to waive what is no longer due.
                            </p>
                          </FormShell>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
              {!shown.length && <li className="text-sm text-[#8e988f]">{loading ? "LoadingΓÇª" : state === "active" ? "No deals yet. Add one under ΓÇ£New dealΓÇ¥." : "No cancelled deals."}</li>}
            </ul>
          </>
        )}

        {tab === "New deal" && (
          <section className={card}>
            <NewDealForm customers={customers} suppliers={suppliers}
              onCreate={async (body) => {
                await save(`${BASE}/deals`, body, "Deal saved.");
                setTab("Deals");
              }} />
          </section>
        )}

        {tab === "Report" && <ReportView />}
      </main>
    </AppLayout>
  );
}
