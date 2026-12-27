"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api, FIN } from "@/lib/api";
import {
  AmountForm, box, Field, FormShell, HistoryPanel, label, PayForm, RescheduleForm, reminderText,
  type Account,
} from "@/components/PayForms";
import { formatDate, money, newId } from "@/lib/format";

type Obligation = {
  id: string; direction: "receivable" | "payable"; source: string; party_name: string;
  amount: string; paid: string; outstanding: string; status: "pending" | "partial" | "paid";
  due_date: string | null; original_due: string | null; reminder: string | null;
};
type PaymentRow = {
  id: string; paid_on: string; party_name: string; direction: string; source: string;
  amount: string; method: string; reference: string;
};
type Party = { id: string; name: string };

const TABS = ["Receivables", "Payables", "Brokerage", "History"] as const;
export default function PaymentsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Receivables");
  const [rows, setRows] = useState<(Obligation & PaymentRow)[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [customers, setCustomers] = useState<Party[]>([]);
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [panel, setPanel] = useState<{ kind: "pay" | "due" | "amount" | "history"; id: string; key: string } | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++latest.current; // ignore replies that arrive after the user changed tab
    const path = tab === "History" ? "/payments" : tab === "Brokerage" ? "/obligations?source=brokerage"
      : `/obligations?direction=${tab === "Payables" ? "payable" : "receivable"}`;
    try {
      const [list, accs, cust, supp] = await Promise.all([
        api<(Obligation & PaymentRow)[]>(`${FIN}${path}`),
        api<Account[]>(`${FIN}/accounts`),
        api<Party[]>("/api/customers").catch(() => []),
        api<Party[]>("/api/suppliers").catch(() => []),
      ]);
      if (ticket !== latest.current) return;
      setRows(list); setAccounts(accs); setCustomers(cust); setSuppliers(supp); setLoading(false);
    } catch (e) {
      if (ticket === latest.current) { setMessage((e as Error).message); setLoading(false); }
    }
  }, [tab]);
  useEffect(() => { void load(); }, [load]);

  async function save(path: string, json: object, done = "Saved.") {
    try { await api(`${FIN}${path}`, { method: "POST", json }); setMessage(done); setPanel(null); await load(); }
    catch (e) { setMessage((e as Error).message); throw e; }
  }

  const open = (kind: "pay" | "due" | "amount" | "history", id: string) =>
    setPanel(panel?.kind === kind && panel.id === id ? null : { kind, id, key: newId() });
  const parties = tab === "Payables" ? suppliers : customers;

  return (
    <AppLayout>
      <main className="mx-auto max-w-5xl space-y-4 p-4 sm:p-7">
        <h1 className="text-2xl font-semibold">Payments</h1>
        <nav className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button key={t} onClick={() => { setTab(t); setRows([]); setPanel(null); setMessage(""); setLoading(true); }}
              className={`${box} ${t === tab ? "text-[#55d18f]" : ""}`}>{t}</button>
          ))}
        </nav>
        {message && <p role="status" className="text-sm text-[#d7bc82]">{message}</p>}

        <ul className="space-y-2">
          {rows.map((r) => {
            const shown = panel?.id === r.id ? panel : null;
            const isHistoryTab = tab === "History";
            return (
              <li key={r.id} className="space-y-3 rounded-lg border border-[#252b26] p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium">{r.party_name}</p>
                    <p className="text-xs text-[#8e988f]">
                      {isHistoryTab
                        ? `${formatDate(r.paid_on)} · ${r.direction === "receivable" ? "Received" : "Paid"} · ${r.method}${r.reference ? ` · ${r.reference}` : ""}`
                        : `Due ${formatDate(r.due_date)} · ${r.status}${r.reminder ? ` · ${reminderText(r.reminder)}` : ""}`}
                    </p>
                    {!isHistoryTab && r.status === "partial" && (
                      <p className="text-xs text-[#8e988f]">Paid {money(r.paid)} of {money(r.amount)}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mr-1">{money(isHistoryTab ? r.amount : r.outstanding)}</span>
                    {!isHistoryTab && (
                      <>
                        {r.status !== "paid" && <button className={box} onClick={() => open("pay", r.id)}>Pay</button>}
                        {r.status !== "paid" && <button className={box} onClick={() => open("due", r.id)}>Due date</button>}
                        {r.status !== "paid" && <button className={box} onClick={() => open("amount", r.id)}>Amount</button>}
                        <button className={box} onClick={() => open("history", r.id)}>History</button>
                      </>
                    )}
                  </div>
                </div>
                {shown?.kind === "pay" && (
                  <PayForm key={shown.key} row={r} accounts={accounts}
                    onSave={(v) => save(`/obligations/${r.id}/payments`, { ...v, id: shown.key }, "Payment recorded.")} />
                )}
                {shown?.kind === "due" && (
                  <RescheduleForm key={shown.key} row={r} onSave={(v) => save(`/obligations/${r.id}/due-date`, v, "Due date changed.")} />
                )}
                {shown?.kind === "amount" && (
                  <AmountForm key={shown.key} row={r} onSave={(v) => save(`/obligations/${r.id}/amount`, v, "Amount changed.")} />
                )}
                {shown?.kind === "history" && <HistoryPanel id={r.id} />}
              </li>
            );
          })}
          {!rows.length && <li className="text-sm text-[#8e988f]">{loading ? "Loading…" : "Nothing here yet."}</li>}
        </ul>

        {(tab === "Receivables" || tab === "Payables") && (
          <FormShell key={tab} title={`Add ${tab.slice(0, -1).toLowerCase()}`}
            onSave={(v) => save("/obligations", { ...v, source: "manual", direction: tab === "Payables" ? "payable" : "receivable" })}>
            <label className={label}>{tab === "Payables" ? "Supplier (optional)" : "Customer (optional)"}
              <select name={tab === "Payables" ? "supplier_id" : "customer_id"} className={box} defaultValue="">
                <option value="">Type a name instead</option>
                {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <Field name="party_name" text="Party name (if not chosen)" required={false} maxLength={255} />
            <Field name="amount" text="Amount" type="number" step="0.01" min="0.01" />
            <Field name="due_date" text="Due date" type="date" required={false} />
          </FormShell>
        )}
        {tab === "Brokerage" && (
          <p className="rounded-lg border border-[#303831] p-4 text-sm text-[#aab5ac]">
            Brokerage you are owed is listed here. To record a new deal, with a buyer and/or seller share and how each is settled, use{" "}
            <Link href="/brokerage" className="text-[#70d49a] underline">Brokerage</Link>.
          </p>
        )}
        <FormShell title="Add account" onSave={(v) => save("/accounts", v, "Account added.")}>
          <Field name="name" text="Account name" maxLength={100} />
          <label className={label}>Type
            <select name="kind" required className={box}><option value="cash">Cash</option><option value="bank">Bank</option></select>
          </label>
          <Field name="opening_balance" text="Opening balance" type="number" step="0.01" required={false} />
        </FormShell>
      </main>
    </AppLayout>
  );
}
