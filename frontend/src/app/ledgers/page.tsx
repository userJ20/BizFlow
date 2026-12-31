"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api, ApiError } from "@/lib/api";
import { downloadObjectsCsv } from "@/lib/csv";

type Obligation = {
  id: string;
  direction: "receivable" | "payable";
  source: string;
  party_name: string;
  amount: string | number;
  paid: string | number;
  outstanding: string | number;
  status: string;
  due_date: string | null;
};
type Account = { id: string; name: string; kind: "cash" | "bank" };
type AccountEntry = { date: string; party: string; source: string; amount: string | number; balance: string | number; reference?: string };
type AccountBook = { account: string; opening: string | number; closing: string | number; entries: AccountEntry[] };

const money = (v: number | string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(v) || 0);
const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";

export default function LedgersPage() {
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [selectedParty, setSelectedParty] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedAccount, setSelectedAccount] = useState("");
  const [accountBook, setAccountBook] = useState<AccountBook | null>(null);

  useEffect(() => {
    Promise.all([
      api.get<Obligation[]>("/api/finance/obligations"),
      api.get<Account[]>("/api/finance/accounts"),
    ])
      .then(([rows, accountRows]) => {
        setObligations(rows);
        if (rows.length > 0) setSelectedParty(rows[0].party_name);
        setAccounts(accountRows);
        if (accountRows.length > 0) setSelectedAccount(accountRows[0].id);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Failed to load ledgers."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedAccount) return;
    api.get<AccountBook>(`/api/finance/accounts/${selectedAccount}/book`)
      .then(setAccountBook)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Failed to load account ledger."));
  }, [selectedAccount]);

  const parties = useMemo(() => {
    const map = new Map<string, { receivable: number; payable: number }>();
    for (const o of obligations) {
      const cur = map.get(o.party_name) ?? { receivable: 0, payable: 0 };
      if (o.direction === "receivable") cur.receivable += Number(o.outstanding) || 0;
      else cur.payable += Number(o.outstanding) || 0;
      map.set(o.party_name, cur);
    }
    return Array.from(map.entries());
  }, [obligations]);

  const partyRows = useMemo(
    () => obligations.filter((o) => o.party_name === selectedParty),
    [obligations, selectedParty],
  );

  const exportLedger = () => downloadObjectsCsv(`bizflow-ledger-${new Date().toISOString().slice(0, 10)}.csv`, partyRows as unknown as Record<string, unknown>[]);
  const exportAccountLedger = () => downloadObjectsCsv(`bizflow-account-ledger-${new Date().toISOString().slice(0, 10)}.csv`, (accountBook?.entries ?? []).map((entry) => ({ account: accountBook?.account, ...entry })));

  return (
    <AppLayout>
      <main className="page-shell">
        <header>
          <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">FINANCIALS / LEDGERS</p>
          <h1 className="mt-2 text-2xl font-semibold text-[#f0f2ee]">Party Ledgers</h1>
          <p className="mt-1 text-sm text-[#879188]">Unified receivables and payables ledger from PostgreSQL.</p>
        </header>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section className={cardClass}>
            <h2 className="text-base font-semibold text-[#f0f2ee]">Parties</h2>
            <div className="mt-4 space-y-2">
              {loading ? (
                <p className="text-sm text-[#879188]">Loading...</p>
              ) : parties.length === 0 ? (
                <p className="text-sm text-[#879188]">No ledger entries yet.</p>
              ) : (
                parties.map(([party, totals]) => (
                  <button
                    key={party}
                    onClick={() => setSelectedParty(party)}
                    className={`w-full rounded-lg border p-3 text-left ${
                      party === selectedParty ? "border-[#389966] bg-[#16261d]" : "border-[#252b26] bg-[#0d100e]"
                    }`}
                  >
                    <p className="text-sm font-medium text-[#f0f2ee]">{party}</p>
                    <p className="mt-1 text-xs text-[#879188]">
                      Rec: {money(totals.receivable)} · Pay: {money(totals.payable)}
                    </p>
                  </button>
                ))
              )}
            </div>
          </section>

          <section className={`${cardClass} lg:col-span-2`}>
            <div className="flex items-center justify-between gap-2"><h2 className="text-base font-semibold text-[#f0f2ee]">
              {selectedParty ? `${selectedParty} — Ledger Entries` : "Select a party"}
            </h2><button type="button" onClick={exportLedger} className="rounded-lg border border-[#347c50] px-3 py-2 text-xs text-[#b8e7c7]">Export CSV</button></div>
            <div className="mt-4 space-y-2">
              {partyRows.map((row) => (
                <div key={row.id} className="flex items-center justify-between rounded-lg border border-[#252b26] bg-[#0d100e] p-3 text-sm">
                  <div>
                    <p className="font-medium text-[#f0f2ee] capitalize">
                      {row.direction} · {row.source}
                    </p>
                    <p className="text-xs text-[#879188]">
                      Status: {row.status} {row.due_date ? `· Due: ${row.due_date}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-medium text-[#f0f2ee]">{money(row.amount)}</p>
                    <p className="text-xs text-[#879188]">Outstanding: {money(row.outstanding)}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-base font-semibold text-[#f0f2ee]">Account-wise Ledger</h2><p className="mt-1 text-xs text-[#879188]">Settlements and financial entries from the selected cash or bank account.</p></div>
            <div className="flex flex-wrap gap-2"><select aria-label="Account ledger" value={selectedAccount} onChange={(event) => setSelectedAccount(event.target.value)} className="rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2 text-sm text-white"><option value="">Select account</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name} ({account.kind})</option>)}</select><button type="button" onClick={exportAccountLedger} className="rounded-lg border border-[#347c50] px-3 py-2 text-xs text-[#b8e7c7]">Export Account CSV</button></div>
          </div>
          {accountBook && <div className="mt-4 space-y-2">{accountBook.entries.map((entry, index) => <div key={`${entry.date}-${index}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#252b26] bg-[#0d100e] p-3 text-sm"><span>{entry.date} · {entry.party} · {entry.source}</span><span>{money(entry.amount)} · Balance {money(entry.balance)}</span></div>)}</div>}
        </section>
      </main>
    </AppLayout>
  );
}
