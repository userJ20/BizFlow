"use client";

import { useCallback, useEffect, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api, ApiError } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";

type Account = { id: string; name: string; kind: "cash" | "bank" };
type BookEntry = {
  date: string;
  party: string;
  source: string;
  amount: string | number;
  balance: string | number;
  reference: string;
};
type BookResponse = {
  account: string;
  opening: string | number;
  closing: string | number;
  entries: BookEntry[];
};

const money = (v: number | string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(v) || 0);
const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const inputClass =
  "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";
const buttonClass =
  "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#318c5b] disabled:opacity-50";

export default function CashBookPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [book, setBook] = useState<BookResponse | null>(null);
  const [newName, setNewName] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");
  const [message, setMessage] = useState("");

  const loadAccounts = useCallback(async () => {
    try {
      const all = await api.get<Account[]>("/api/finance/accounts");
      const cash = all.filter((a) => a.kind === "cash");
      setAccounts(cash);
      if (cash.length > 0 && !selectedId) setSelectedId(cash[0].id);
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Failed to load cash accounts.");
    }
  }, [selectedId]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  useEffect(() => {
    if (!selectedId) {
      setBook(null);
      return;
    }
    api
      .get<BookResponse>(`/api/finance/accounts/${selectedId}/book`)
      .then(setBook)
      .catch((err) => setMessage(err instanceof ApiError ? err.message : "Failed to load cash book."));
  }, [selectedId]);

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const created = await api.post<{ id: string }>("/api/finance/accounts", {
        name: newName.trim(),
        kind: "cash",
        opening_balance: openingBalance || "0",
      });
      setNewName("");
      setOpeningBalance("0");
      await loadAccounts();
      setSelectedId(created.id);
      setMessage("Cash account created.");
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Could not create cash account.");
    }
  }

  function exportCashBook() {
    downloadCsv(`bizflow-cash-book-${new Date().toISOString().slice(0, 10)}.csv`, ["Date", "Party", "Source", "Amount INR", "Balance INR", "Reference"], (book?.entries ?? []).map((entry) => [entry.date, entry.party, entry.source, entry.amount, entry.balance, entry.reference]));
  }

  return (
    <AppLayout>
      <main className="page-shell">
        <header>
          <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">FINANCIALS / CASH BOOK</p>
          <h1 className="mt-2 text-2xl font-semibold text-[#f0f2ee]">Cash Book</h1>
          <p className="mt-1 text-sm text-[#879188]">PostgreSQL-backed cash accounts and running balances.</p>
        </header>

        {message && (
          <div className="rounded-lg border border-[#304234] bg-[#131b15] px-4 py-3 text-sm text-[#b9e6c9]">
            {message}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section className={`${cardClass} space-y-4`}>
            <h2 className="text-base font-semibold text-[#f0f2ee]">Cash Accounts</h2>
            <div className="space-y-2">
              {accounts.length === 0 ? (
                <p className="text-sm text-[#879188]">No cash accounts yet.</p>
              ) : (
                accounts.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => setSelectedId(a.id)}
                    className={`w-full rounded-lg border p-3 text-left text-sm ${
                      a.id === selectedId ? "border-[#389966] bg-[#16261d]" : "border-[#252b26] bg-[#0d100e]"
                    }`}
                  >
                    {a.name}
                  </button>
                ))
              )}
            </div>
            <form onSubmit={handleCreateAccount} className="space-y-2 border-t border-[#252b26] pt-4">
              <p className="text-xs font-medium text-[#aab3aa]">Add Cash Account</p>
              <input className={inputClass} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Account name" required />
              <input className={inputClass} type="number" step="0.01" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} placeholder="Opening balance" />
              <button type="submit" className={buttonClass}>Create Account</button>
            </form>
          </section>

          <section className={`${cardClass} lg:col-span-2`}>
            {!book ? (
              <p className="text-sm text-[#879188]">Select or create a cash account to view entries.</p>
            ) : (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-4 border-b border-[#252b26] pb-4">
                  <div>
                    <h2 className="text-lg font-semibold text-[#f0f2ee]">{book.account}</h2>
                    <p className="text-xs text-[#879188]">Opening: {money(book.opening)}</p>
                  </div>
                  <div className="flex items-center gap-3"><button type="button" onClick={exportCashBook} className="rounded-lg border border-[#347c50] px-3 py-2 text-xs text-[#b8e7c7]">Export CSV</button><div className="text-right">
                    <p className="text-xs text-[#879188]">Closing Balance</p>
                    <p className="text-xl font-semibold text-[#64c990]">{money(book.closing)}</p>
                  </div></div>
                </div>
                {book.entries.length === 0 ? (
                  <p className="text-sm text-[#879188]">No cash movements recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {book.entries.map((entry, idx) => (
                      <div key={idx} className="flex items-center justify-between rounded-lg border border-[#252b26] bg-[#0d100e] p-3 text-sm">
                        <div>
                          <p className="font-medium text-[#f0f2ee]">{entry.party}</p>
                          <p className="text-xs text-[#879188]">{entry.date} · {entry.source} {entry.reference ? `· ${entry.reference}` : ""}</p>
                        </div>
                        <div className="text-right">
                          <p className={Number(entry.amount) >= 0 ? "text-[#64c990]" : "text-amber-300"}>
                            {money(entry.amount)}
                          </p>
                          <p className="text-xs text-[#879188]">Bal: {money(entry.balance)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </main>
    </AppLayout>
  );
}
