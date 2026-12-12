"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import AppLayout from "@/components/AppLayout";

type Row = Record<string, string | null>;
type Field = [name: string, label: string, type?: string, options?: [string, string][]];

const TABS = ["Receivables", "Payables", "Brokerage", "History"] as const;
const box = "rounded-lg border border-[#303831] bg-[#101411] px-3 py-2 text-sm";
const money = (v: string | null) => `₹${Number(v).toLocaleString("en-IN")}`;
const today = () => new Date().toLocaleDateString("en-CA");

async function api(path: string, body?: object) {
  const res = await fetch(`/api/finance${path}`, body && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = (await res.json().catch(() => null))?.detail;
    throw new Error(typeof detail === "string" ? detail : "Request failed. Check the fields and that the server is running.");
  }
  return res.json();
}

function Form({ title, fields, onSave }: { title: string; fields: Field[]; onSave: (v: Record<string, string>) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries([...new FormData(form)].filter(([, v]) => v !== "")) as Record<string, string>;
    setBusy(true);
    try { await onSave(values); form.reset(); } catch { /* message shown by parent */ }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="grid gap-3 rounded-lg border border-[#303831] p-4 sm:grid-cols-3">
      <h2 className="font-semibold sm:col-span-3">{title}</h2>
      {fields.map(([name, label, type = "text", options]) => {
        const optional = ["due_date", "new_due_date", "reference", "notes", "percent", "fixed"].includes(name);
        return (
          <label key={name} className="grid gap-1 text-xs text-[#9ca59d]">
            {label}
            {options ? (
              <select name={name} required className={box}>
                {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            ) : (
              <input name={name} type={type} step="0.01" required={!optional} className={box}
                defaultValue={name === "paid_on" || name === "deal_date" ? today() : undefined} />
            )}
          </label>
        );
      })}
      <button disabled={busy} className="rounded-lg bg-[#193b29] px-4 py-2 text-sm text-[#8bd4a8] sm:col-span-3">{busy ? "Saving…" : title}</button>
    </form>
  );
}

export default function PaymentsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Receivables");
  const [rows, setRows] = useState<Row[]>([]);
  const [accounts, setAccounts] = useState<Row[]>([]);
  const [paying, setPaying] = useState<{ row: Row; id: string } | null>(null);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const path = tab === "History" ? "/payments" : tab === "Brokerage" ? "/obligations?source=brokerage"
      : `/obligations?direction=${tab === "Payables" ? "payable" : "receivable"}`;
    try {
      const [list, accs] = await Promise.all([api(path), api("/accounts")]);
      setRows(list); setAccounts(accs);
    } catch (e) { setMessage((e as Error).message); }
  }, [tab]);
  useEffect(() => { void load(); }, [load]);

  async function save(path: string, body: object) {
    try { await api(path, body); setMessage("Saved."); setPaying(null); await load(); }
    catch (e) { setMessage((e as Error).message); throw e; }
  }

  return (
    <AppLayout>
      <main className="mx-auto max-w-5xl space-y-4 p-4 sm:p-7">
        <h1 className="text-2xl font-semibold">Payments</h1>
        <nav className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button key={t} onClick={() => { setTab(t); setRows([]); setPaying(null); setMessage(""); }}
              className={`${box} ${t === tab ? "text-[#55d18f]" : ""}`}>{t}</button>
          ))}
        </nav>
        {message && <p role="status" className="text-sm text-[#d7bc82]">{message}</p>}

        {paying && (
          <Form key={paying.id} title="Record payment" onSave={(v) => save(`/obligations/${paying.row.id}/payments`, { ...v, id: paying.id })}
            fields={[["account_id", `Account (${paying.row.party_name})`, "text", accounts.map((a) => [a.id!, a.name!])],
              ["amount", `Amount, up to ${money(paying.row.outstanding)}`, "number"], ["paid_on", "Date", "date"],
              ["method", "Method", "text", [["cash", "Cash"], ["bank", "Bank transfer"], ["upi", "UPI"], ["cheque", "Cheque"]]],
              ["reference", "Reference"], ["notes", "Notes"], ["new_due_date", "Revised due date", "date"]]} />
        )}

        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#252b26] p-3 text-sm">
              <div>
                <p className="font-medium">{r.party_name}</p>
                <p className="text-xs text-[#8e988f]">
                  {tab === "History" ? `${r.paid_on}, ${r.method} ${r.reference}` : `Due ${r.due_date ?? "not set"}, ${r.status}${r.reminder ? `, ${r.reminder.replace(/_/g, " ")} days`.replace("overdue days", "overdue") : ""}`}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span>{money(tab === "History" ? r.amount : r.outstanding)}</span>
                {tab !== "History" && r.status !== "paid" && (
                  <button className={box} onClick={() => setPaying({ row: r, id: crypto.randomUUID() })}>Pay</button>
                )}
              </div>
            </li>
          ))}
          {!rows.length && <li className="text-sm text-[#8e988f]">Nothing here yet.</li>}
        </ul>

        {(tab === "Receivables" || tab === "Payables") && (
          <Form key={tab} title={`Add ${tab.slice(0, -1).toLowerCase()}`}
            onSave={(v) => save("/obligations", { ...v, source: "manual", direction: tab === "Payables" ? "payable" : "receivable" })}
            fields={[["party_name", "Party"], ["amount", "Amount", "number"], ["due_date", "Due date", "date"]]} />
        )}
        {tab === "Brokerage" && (
          <Form title="Add brokerage deal" onSave={(v) => save("/brokerage", v)}
            fields={[["buyer", "Buyer"], ["seller", "Seller"], ["deal_value", "Deal value", "number"],
              ["percent", "Percent (or fixed)", "number"], ["fixed", "Fixed amount", "number"],
              ["payer", "Who pays brokerage", "text", [["buyer", "Buyer"], ["seller", "Seller"]]],
              ["deal_date", "Deal date", "date"], ["terms_days", "Payment terms (days)", "number"]]} />
        )}
        <Form title="Add account" onSave={(v) => save("/accounts", v)}
          fields={[["name", "Account name"], ["kind", "Type", "text", [["cash", "Cash"], ["bank", "Bank"]]]]} />
      </main>
    </AppLayout>
  );
}
