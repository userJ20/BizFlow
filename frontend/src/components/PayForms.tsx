"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, FIN } from "@/lib/api";
import { formatDate, money, todayLocal } from "@/lib/format";

export type Account = { id: string; name: string; kind: "cash" | "bank"; balance: string };

/** The fields every screen needs to act on one receivable or payable. */
export type Item = {
  id: string; party_name: string; amount: string; paid: string; outstanding: string;
  status: "pending" | "partial" | "paid" | "cancelled"; due_date: string | null; reminder: string | null;
};

export const box = "rounded-lg border border-[#303831] bg-[#101411] px-3 py-2 text-sm";
export const label = "grid gap-1 text-xs text-[#9ca59d]";
const primary = "rounded-lg bg-[#193b29] px-4 py-2 text-sm text-[#8bd4a8] disabled:opacity-50 sm:col-span-3";

const METHODS: Record<"cash" | "bank", [string, string][]> = {
  cash: [["cash", "Cash"]],
  bank: [["bank", "Bank transfer"], ["upi", "UPI"], ["cheque", "Cheque"], ["other", "Other"]],
};

export function reminderText(r: string | null) {
  if (!r) return "";
  if (r === "overdue") return "Overdue";
  const days = Number(r.replace("due_in_", ""));
  return days === 0 ? "Due today" : `Due in ${days} day${days === 1 ? "" : "s"}`;
}

/** Form shell: reads the fields, shows "Saving…", and clears itself only when the save worked. */
export function FormShell({ title, className = "", button, onSave, children }: {
  title: string; className?: string; button?: string; children: React.ReactNode;
  onSave: (values: Record<string, string>) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries([...new FormData(form)].filter(([, v]) => v !== "")) as Record<string, string>;
    setBusy(true);
    try { await onSave(values); form.reset(); } catch { /* the page shows the message */ }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className={`grid gap-3 rounded-lg border border-[#303831] p-4 sm:grid-cols-3 ${className}`}>
      <h2 className="font-semibold sm:col-span-3">{title}</h2>
      {children}
      <button disabled={busy} className={primary}>{busy ? "Saving…" : button ?? title}</button>
    </form>
  );
}

export function Field({ name, text, type = "text", required = true, ...rest }: {
  name: string; text: string; type?: string; required?: boolean;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={label}>{text}
      <input name={name} type={type} required={required} className={box} {...rest} />
    </label>
  );
}

export function PayForm({ row, accounts, title = "Record payment", onSave }: {
  row: Item; accounts: Account[]; title?: string; onSave: (v: Record<string, string>) => Promise<void>;
}) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const kind = accounts.find((a) => a.id === accountId)?.kind ?? "cash";
  if (!accounts.length) {
    return <p className="text-sm text-[#d7bc82]">Add a cash or bank account in the Cash Book or Bank Book before recording money.</p>;
  }
  return (
    <FormShell title={title} onSave={onSave}>
      <label className={label}>Account ({row.party_name})
        <select name="account_id" required className={box} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.kind})</option>)}
        </select>
      </label>
      <Field name="amount" text={`Amount, up to ${money(row.outstanding)}`} type="number" step="0.01" min="0.01"
        max={row.outstanding} defaultValue={row.outstanding} />
      <Field name="paid_on" text="Date" type="date" defaultValue={todayLocal()} />
      <label className={label}>Method
        <select key={kind} name="method" required className={box}>
          {METHODS[kind].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </label>
      <Field name="reference" text="Reference" required={false} maxLength={100} />
      <Field name="notes" text="Notes" required={false} maxLength={500} />
      <Field name="new_due_date" text="Revised due date (if part-paid)" type="date" required={false} />
    </FormShell>
  );
}

export function RescheduleForm({ row, onSave }: { row: Item; onSave: (v: Record<string, string>) => Promise<void> }) {
  return (
    <FormShell title="Change due date" onSave={onSave}>
      <Field name="new_due_date" text={`New due date (now ${formatDate(row.due_date)})`} type="date" />
      <Field name="reason" text="Reason" required={false} maxLength={255} />
    </FormShell>
  );
}

export function AmountForm({ row, onSave }: { row: Item; onSave: (v: Record<string, string>) => Promise<void> }) {
  return (
    <FormShell title="Adjust amount" button="Save new amount" onSave={onSave}>
      <Field name="new_amount" text={`New amount (now ${money(row.amount)}, already paid ${money(row.paid)})`}
        type="number" step="0.01" min={row.paid === "0.00" || Number(row.paid) === 0 ? "0.01" : row.paid} />
      <Field name="reason" text="Reason (kept in the history)" maxLength={255} />
    </FormShell>
  );
}

type History = {
  payments: { id: string; paid_on: string; amount: string; method: string; account: string; reference: string }[];
  due_date_changes: { old_date: string | null; new_date: string; reason: string | null }[];
  amount_changes: { old_amount: string; new_amount: string; reason: string | null }[];
};

export function HistoryPanel({ id }: { id: string }) {
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<History>(`${FIN}/obligations/${id}/history`)
      .then((d) => live && setData(d))
      .catch((e) => live && setError((e as Error).message));
    return () => { live = false; };
  }, [id]);
  if (error) return <p className="text-xs text-[#d7bc82]">{error}</p>;
  if (!data) return <p className="text-xs text-[#8e988f]">Loading…</p>;
  return (
    <div className="grid gap-3 text-xs text-[#aab5ac] sm:grid-cols-3">
      <div>
        <p className="mb-1 font-semibold text-[#dce4dc]">Money received / paid</p>
        {data.payments.length ? data.payments.map((p) => (
          <p key={p.id}>{formatDate(p.paid_on)} · {money(p.amount)} · {p.method} → {p.account}{p.reference ? ` · ${p.reference}` : ""}</p>
        )) : <p>None yet.</p>}
      </div>
      <div>
        <p className="mb-1 font-semibold text-[#dce4dc]">Due-date changes</p>
        {data.due_date_changes.length ? data.due_date_changes.map((c, i) => (
          <p key={i}>{formatDate(c.old_date)} → {formatDate(c.new_date)}{c.reason ? ` · ${c.reason}` : ""}</p>
        )) : <p>Never changed.</p>}
      </div>
      <div>
        <p className="mb-1 font-semibold text-[#dce4dc]">Amount changes</p>
        {data.amount_changes.length ? data.amount_changes.map((a, i) => (
          <p key={i}>{money(a.old_amount)} → {money(a.new_amount)}{a.reason ? ` · ${a.reason}` : ""}</p>
        )) : <p>Never changed.</p>}
      </div>
    </div>
  );
}
