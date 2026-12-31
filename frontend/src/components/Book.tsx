"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { downloadCsv } from "@/lib/csv";

type Account = { id: string; name: string; kind: "cash" | "bank" };
type Move = { entry_id: string | null; reversible?: boolean; date: string; party: string; source: string; amount: string; balance: string };
type Data = { opening: string; closing: string; entries: Move[] };
type Obligation = { id: string; direction: "receivable" | "payable"; party_name: string; amount: string; paid: string; outstanding: string; currency?: "INR" | "USD"; exchange_rate?: string | null };

const box = "rounded-lg border border-[#303831] bg-[#101411] px-3 py-2 text-sm";
const money = (v: string | number) => `₹${Number(v).toLocaleString("en-IN")}`;
const today = () => new Date().toLocaleDateString("en-CA");

async function api(path: string, body?: object, method = body ? "POST" : "GET") {
  const res = await fetch(`/api/finance${path}`, {
    method, headers: body ? { "Content-Type": "application/json" } : {}, body: body && JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.detail;
    throw new Error(typeof detail === "string" ? detail : "Request failed. Check the fields.");
  }
  return res.json();
}

export default function Book({ kind }: { kind: "cash" | "bank" }) {
  const title = kind === "cash" ? "Cash Book" : "Bank Book";
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [chosen, setChosen] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [type, setType] = useState("in");
  const [entryId, setEntryId] = useState("");
  const [message, setMessage] = useState("");
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [selectedObligation, setSelectedObligation] = useState("");

  const mine = accounts.filter((a) => a.kind === kind);
  const others = accounts.filter((a) => a.kind !== kind);
  const id = chosen || mine[0]?.id || "";

  const load = useCallback(async () => {
    try {
      const list: Account[] = await api("/accounts");
      setAccounts(list);
      setObligations(await api("/obligations"));
      const current = chosen || list.find((a) => a.kind === kind)?.id;
      setData(current ? await api(`/accounts/${current}/book`) : null);
    } catch (e) { setMessage((e as Error).message); }
  }, [chosen, kind]);
  useEffect(() => { void load(); }, [load]);

  async function run(action: () => Promise<unknown>) {
    try { await action(); setMessage("Saved."); await load(); return true; }
    catch (e) { setMessage((e as Error).message); return false; }
  }

  async function addAccount(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form));
    if (await run(() => api("/accounts", { ...f, kind }))) form.reset();
  }

  async function addEntry(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    let amount = Number(f.amount);
    if (type === "out") amount = -amount;
    if (type === "count") amount = Math.round((amount - Number(data?.closing)) * 100) / 100;
    const key = entryId || crypto.randomUUID();
    setEntryId(key); // a retry reuses the same ID
    const saved = await run(() => api("/entries", {
      id: key, account_id: id, amount: amount.toFixed(2), entry_date: f.entry_date, description: f.description,
      category: type === "count" ? "Reconciliation" : type === "transfer" ? "Transfer" : f.category,
      to_account_id: type === "transfer" ? f.to : null,
    }));
    if (saved) { form.reset(); setEntryId(""); }
  }

  async function settle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const ob = obligations.find((row) => row.id === selectedObligation);
    if (!ob) return;
    const saved = await run(() => api(`/obligations/${ob.id}/payments`, {
      id: crypto.randomUUID(), account_id: id, amount: f.amount, currency: ob.currency || "INR",
      exchange_rate: ob.currency === "USD" ? f.exchange_rate : null, paid_on: f.paid_on,
      method: kind === "cash" ? "cash" : "bank", reference: f.reference || "", notes: "Cash Book settlement",
    }));
    if (saved) { form.reset(); setSelectedObligation(""); }
  }

  function exportCsv() {
    downloadCsv(`bizflow-${kind}-book-${new Date().toISOString().slice(0, 10)}.csv`, ["Date", "Details", "Source", "Amount", "Balance"], (data?.entries ?? []).map((m) => [m.date, m.party, m.source, m.amount, m.balance]));
  }

  return (
    <AppLayout>
      <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-7">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {message && <p role="status" className="text-sm text-[#d7bc82]">{message}</p>}

        {mine.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <select aria-label="Account" className={box} value={id} onChange={(e) => { setChosen(e.target.value); setEntryId(""); }}>
                {mine.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              {data && <p className="text-sm">Opening {money(data.opening)} · <strong>Balance {money(data.closing)}</strong></p>}
              <button type="button" className={box} onClick={exportCsv}>Export CSV</button>
            </div>

            <form onSubmit={addEntry} onChange={() => setEntryId("")} className="grid gap-3 sm:grid-cols-3">
              <select aria-label="Type" className={box} value={type} onChange={(e) => setType(e.target.value)}>
                <option value="in">Money received</option>
                <option value="out">Money paid</option>
                {others.length > 0 && <option value="transfer">Transfer to {kind === "cash" ? "bank" : "cash"}</option>}
                <option value="count">{kind === "cash" ? "Counted cash" : "Statement balance"}</option>
              </select>
              <input name="amount" type="number" step="0.01" min="0" required placeholder={type === "count" ? "Actual balance" : "Amount"} className={box} />
              <input name="entry_date" type="date" required defaultValue={today()} className={box} />
              {type === "transfer" && (
                <select name="to" aria-label="To account" className={box}>
                  {others.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              )}
              {(type === "in" || type === "out") && (
                <select name="category" aria-label="Category" className={box}>
                  {["Miscellaneous", "Expense", "Income", "Owner capital", "Owner withdrawal"].map((c) => <option key={c}>{c}</option>)}
                </select>
              )}
              <input name="description" required maxLength={500} placeholder={type === "count" ? "Reason for difference" : "Details"} className={box} />
              <button className={`${box} text-[#55d18f]`}>Save entry</button>
            </form>

            <form onSubmit={settle} className="rounded-lg border border-[#31533c] bg-[#0d1510] p-4">
              <p className="mb-3 text-sm font-semibold">Settle an existing obligation</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <select className={box} value={selectedObligation} onChange={(e) => setSelectedObligation(e.target.value)} required>
                  <option value="">Select obligation...</option>
                  {obligations.filter((o) => Number(o.outstanding) > 0).map((o) => <option key={o.id} value={o.id}>{o.party_name} · {o.direction} · {o.currency || "INR"} {o.outstanding}</option>)}
                </select>
                <input name="amount" type="number" min="0.01" step="0.01" required placeholder="Payment amount" className={box} />
                <input name="paid_on" type="date" defaultValue={today()} required className={box} />
                {obligations.find((o) => o.id === selectedObligation)?.currency === "USD" && <input name="exchange_rate" type="number" min="0.0001" step="0.0001" required placeholder="USD → INR rate" className={box} />}
                <input name="reference" maxLength={100} placeholder="Reference (optional)" className={box} />
                <button className={`${box} text-[#55d18f]`}>Record settlement</button>
              </div>
            </form>

            <ul className="space-y-2">
              {[...(data?.entries ?? [])].reverse().map((m, i) => (
                <li key={m.entry_id ?? i} className="flex flex-wrap justify-between gap-2 rounded-lg border border-[#252b26] p-3 text-sm">
                  <div>
                    <p>{m.party}</p>
                    <p className="text-xs text-[#8e988f]">{m.date} · {m.source}</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span>{money(m.amount)}</span>
                    <span className="text-[#8e988f]">{money(m.balance)}</span>
                    {m.reversible && (
                      <button type="button" className={box} onClick={() => run(() => api(`/entries/${m.entry_id}/reverse`, undefined, "POST"))}>Reverse</button>
                    )}
                  </div>
                </li>
              ))}
              {!data?.entries.length && <li className="text-sm text-[#8e988f]">No entries yet.</li>}
            </ul>
          </>
        )}

        <form onSubmit={addAccount} className="flex flex-wrap gap-3 border-t border-[#252b26] pt-4">
          <input name="name" required maxLength={100} placeholder={`New ${kind} account name`} className={box} />
          <input name="opening_balance" type="number" step="0.01" required placeholder="Opening balance" className={box} />
          <button className={box}>Add account</button>
        </form>
      </div>
    </AppLayout>
  );
}
