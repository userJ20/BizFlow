"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api, ApiError } from "@/lib/api";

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

const money = (v: number | string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(v) || 0);
const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";

export default function LedgersPage() {
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [selectedParty, setSelectedParty] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get<Obligation[]>("/api/finance/obligations")
      .then((rows) => {
        setObligations(rows);
        if (rows.length > 0) setSelectedParty(rows[0].party_name);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Failed to load ledgers."))
      .finally(() => setLoading(false));
  }, []);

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

  return (
    <AppLayout>
      <main className="mx-auto max-w-[1500px] space-y-6 p-7">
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
            <h2 className="text-base font-semibold text-[#f0f2ee]">
              {selectedParty ? `${selectedParty} — Ledger Entries` : "Select a party"}
            </h2>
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
      </main>
    </AppLayout>
  );
}
