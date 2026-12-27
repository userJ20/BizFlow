"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";

type AnyRecord = Record<string, unknown>;
type LedgerRow = {
  id: string;
  date: string;
  reference: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  category: string;
};
type Party = {
  id: string;
  name: string;
  openingBalance: number;
  entries: AnyRecord[];
};

const KEYS = {
  customers: "bizflow.customers.v1",
  suppliers: "bizflow.suppliers.v1",
  cash: "bizflow.cash-book.v1",
  bank: "bizflow.bank-book.v1",
  trading: "bizflow.trading.v1",
  brokerage: "bizflow.brokerage.v1",
  jewellery: "bizflow.jewellery.v1",
  otherProfits: "bizflow.other-profits.v2",
};

const tabs = [
  "Customers",
  "Suppliers",
  "Cash Book",
  "Bank Book",
  "Trading",
  "Brokerage",
  "Jewellery",
  "Other Profits",
] as const;
type Tab = (typeof tabs)[number];

const card = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const muted = "text-sm text-[#9aa69c]";
const money = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number.isFinite(n) ? n : 0);
const num = (v: unknown): number => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return 0;
};
const str = (v: unknown, fallback = ""): string =>
  typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : fallback;
const obj = (v: unknown): AnyRecord | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as AnyRecord) : null;
const arr = (v: unknown): AnyRecord[] =>
  Array.isArray(v) ? v.map(obj).filter((x): x is AnyRecord => x !== null) : [];
const dateText = (v: unknown) => str(v, "—");

/** Converts ISO (yyyy-mm-dd...) and dd/mm/yyyy or dd-mm-yyyy into a timestamp. Unknown dates sort last. */
function dateKey(value: string): number {
  const s = value.trim();
  const dmy = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (dmy) return Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
}

/** Sorts by real date, with original position as a tiebreaker so same-day order is stable. */
function sortByDate<T>(items: T[], getDate: (item: T) => string): T[] {
  return items
    .map((item, index) => ({ item, index, key: dateKey(getDate(item)) }))
    .sort((a, b) => a.key - b.key || a.index - b.index)
    .map((x) => x.item);
}

function read(key: string): AnyRecord {
  try {
    const value = localStorage.getItem(key);
    return value ? obj(JSON.parse(value)) ?? {} : {};
  } catch {
    return {};
  }
}

function partyList(key: string, field: "customers" | "suppliers"): Party[] {
  const root = read(key);
  return arr(root[field]).map((p, index) => ({
    id: str(p.id, String(index)),
    name: str(p.name, `${field === "customers" ? "Customer" : "Supplier"} ${index + 1}`),
    openingBalance: num(p.openingBalance),
    entries: arr(p.entries),
  }));
}

function makePartyRows(party: Party): LedgerRow[] {
  let balance = party.openingBalance;
  const orderedEntries = sortByDate(party.entries, (e) => dateText(e.date));
  return orderedEntries.map((entry, index) => {
    const debit = num(entry.debit);
    const credit = num(entry.credit);
    balance += debit - credit;
    return {
      id: str(entry.id, String(index)),
      date: dateText(entry.date),
      reference: str(entry.reference, "—"),
      description: str(entry.description, str(entry.kind, "Ledger entry")),
      debit,
      credit,
      balance,
      category: str(entry.kind, "manual"),
    };
  });
}

function recordRows(records: AnyRecord[], source: string): LedgerRow[] {
  return records.map((record, index) => ({
    id: str(record.id, `${source}-${index}`),
    date: dateText(record.date),
    reference: str(record.reference, str(record.batchNo, "—")),
    description: str(record.description, str(record.name, str(record.notes, source + " activity"))),
    debit: num(record.debit),
    credit: num(record.credit),
    balance: 0,
    category: str(record.kind, source),
  }));
}

function buildSourceRows(tab: Tab, snapshot: AnyRecord): LedgerRow[] {
  let next: LedgerRow[] = [];

  if (tab === "Cash Book") {
    const data = obj(snapshot.cash) ?? {};
    next = recordRows(arr(data.manualRecords), "Cash Book");
  } else if (tab === "Bank Book") {
    const data = obj(snapshot.bank) ?? {};
    next = recordRows(arr(data.manualRecords), "Bank Book");
  } else if (tab === "Trading") {
    const data = obj(snapshot.trading) ?? {};
    next = arr(data.batches).flatMap((batch, index) => {
      const batchId = str(batch.id, String(index));
      // Fixed: empty string / 0 purchaseRate now correctly falls back to rate
      const purchase = num(batch.originalCarats) * (num(batch.purchaseRate) || num(batch.rate));
      const sales = arr(batch.sales).map((sale, saleIndex) => ({
        id: `${batchId}-sale-${saleIndex}`,
        date: dateText(sale.date),
        reference: str(sale.reference, str(batch.batchNo, "—")),
        description: `Sale from batch ${str(batch.batchNo, batchId)}`,
        debit: 0,
        credit: num(sale.total ?? sale.saleValue ?? sale.amount),
        balance: 0,
        category: "Sale (operational record)",
      }));
      return [
        {
          id: `${batchId}-purchase`,
          date: dateText(batch.date),
          reference: str(batch.batchNo, "—"),
          description: `Stock batch purchase — ${str(batch.supplier, "Supplier not specified")}`,
          debit: purchase,
          credit: 0,
          balance: 0,
          category: "Purchase estimate (if rate recorded)",
        },
        ...sales,
      ];
    });
  } else if (tab === "Brokerage") {
    const data = obj(snapshot.brokerage) ?? {};
    const receipts = obj(data.receipts) ?? {};
    next = arr(data.deals).flatMap((deal, index) => {
      const dealId = str(deal.id, String(index));
      const dealRow: LedgerRow = {
        id: `deal-${dealId}`,
        date: dateText(deal.dealDate),
        reference: str(deal.reference, "—"),
        description: `Brokerage earned — ${str(deal.buyer, "Buyer")} / ${str(deal.seller, "Seller")}`,
        debit: 0,
        credit: num(deal.brokerageEarned),
        balance: 0,
        category: "Earned (not necessarily received)",
      };
      const receiptRows = arr(receipts[dealId]).map((receipt, receiptIndex) => ({
        id: `receipt-${dealId}-${receiptIndex}`,
        date: dateText(receipt.date),
        reference: str(receipt.reference, str(deal.reference, "—")),
        description: `Brokerage receipt — ${str(receipt.note, "Receipt")}`,
        debit: 0,
        credit: num(receipt.amount),
        balance: 0,
        category: "Receipt recorded",
      }));
      return [dealRow, ...receiptRows];
    });
  } else if (tab === "Jewellery") {
    const data = obj(snapshot.jewellery) ?? {};
    next = [
      ...arr(data.purchases).map((p, i) => ({
        id: `purchase-${str(p.id, String(i))}`,
        date: dateText(p.date),
        reference: "—",
        description: `${str(p.type, "Material")} purchase — ${str(p.supplier, "Supplier")}`,
        debit: num(p.total),
        credit: 0,
        balance: 0,
        category: "Purchase value (payment not confirmed)",
      })),
      ...arr(data.sales).map((s, i) => ({
        id: `sale-${str(s.id, String(i))}`,
        date: dateText(s.date),
        reference: "—",
        description: `Jewellery sale — ${str(s.customer, "Customer")}`,
        debit: 0,
        credit: num(s.sellingPrice),
        balance: 0,
        category: `Sale value (${str(s.paymentStatus, "status unknown")})`,
      })),
    ];
  } else if (tab === "Other Profits") {
    const data = obj(snapshot.otherProfits) ?? {};
    next = arr(data.investments).flatMap((investment, index) => {
      const id = str(investment.id, String(index));
      const entries = arr(investment.entries).map((entry, entryIndex) => {
        const type = str(entry.type, "Investment entry");
        return {
          id: `${id}-${entryIndex}`,
          date: dateText(entry.date),
          reference: "—",
          description: `${type} — ${str(investment.name, "Investment")}`,
          debit: 0,
          credit: num(entry.amount),
          balance: 0,
          category: type === "Principal Returned" ? "Principal returned (not income)" : "Investment income",
        };
      });
      return [
        {
          id: `${id}-principal`,
          date: dateText(investment.date),
          reference: "—",
          description: `Investment principal — ${str(investment.name, "Investment")}`,
          debit: num(investment.principal),
          credit: 0,
          balance: 0,
          category: "Capital deployed (not an expense)",
        },
        ...entries,
      ];
    });
  }

  return sortByDate(next, (r) => r.date);
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={card}>
      <p className={muted}>{label}</p>
      <p className="mt-2 text-xl font-semibold text-[#f1f4f0]">{value}</p>
    </div>
  );
}

export default function LedgersPage() {
  const [activeTab, setActiveTab] = useState<Tab>("Customers");
  const [customers, setCustomers] = useState<Party[]>([]);
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [selectedPartyId, setSelectedPartyId] = useState("");
  const [search, setSearch] = useState("");
  const [snapshot, setSnapshot] = useState<AnyRecord>({});
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(() => {
    setCustomers(partyList(KEYS.customers, "customers"));
    setSuppliers(partyList(KEYS.suppliers, "suppliers"));
    setSnapshot({
      cash: read(KEYS.cash),
      bank: read(KEYS.bank),
      trading: read(KEYS.trading),
      brokerage: read(KEYS.brokerage),
      jewellery: read(KEYS.jewellery),
      otherProfits: read(KEYS.otherProfits),
    });
    setLoaded(true);
  }, []);

  // Load on mount and refresh when the tab regains focus or storage changes elsewhere
  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener("focus", load);
      window.removeEventListener("storage", load);
    };
  }, [load]);

  const isPartyLedger = activeTab === "Customers" || activeTab === "Suppliers";
  const partyOptions = activeTab === "Suppliers" ? suppliers : customers;

  // Single source of truth for the selected party (used by dropdown, rows and stats)
  const selectedParty = isPartyLedger
    ? partyOptions.find((p) => p.id === selectedPartyId) ?? partyOptions[0]
    : undefined;

  const rows = useMemo<LedgerRow[]>(() => {
    if (isPartyLedger) return selectedParty ? makePartyRows(selectedParty) : [];
    return buildSourceRows(activeTab, snapshot);
  }, [activeTab, isPartyLedger, selectedParty, snapshot]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      [row.date, row.reference, row.description, row.category, String(row.debit), String(row.credit)].some((v) =>
        v.toLowerCase().includes(q)
      )
    );
  }, [rows, search]);

  const totalDebit = visibleRows.reduce((sum, row) => sum + row.debit, 0);
  const totalCredit = visibleRows.reduce((sum, row) => sum + row.credit, 0);

  // Closing balance uses the full (unfiltered) ledger so searching doesn't change it
  const closingBalance = rows.length ? rows[rows.length - 1].balance : selectedParty?.openingBalance ?? 0;

  return (
    <AppLayout>
      <main className="min-h-screen space-y-6 bg-[#0b0e0c] p-4 text-[#eef2ee] md:p-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#65bd88]">Financials</p>
          <h1 className="mt-2 text-3xl font-semibold">Ledger Center</h1>
          <p className="mt-2 max-w-3xl text-sm text-[#9aa69c]">
            Read-only ledger views assembled from the records already saved in BizFlow. This page does not create or duplicate transactions.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <button
              key={tab}
              onClick={() => {
                setActiveTab(tab);
                setSearch("");
                setSelectedPartyId("");
              }}
              className={`rounded-lg border px-3 py-2 text-sm transition ${
                activeTab === tab
                  ? "border-[#347c50] bg-[#173322] text-[#a9e4bd]"
                  : "border-[#2a322c] bg-[#111512] text-[#b8c2ba] hover:bg-[#171e19]"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {isPartyLedger && (
          <section className={card}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0 flex-1">
                <label className="text-xs text-[#9aa69c]">
                  {activeTab === "Customers" ? "Select customer" : "Select supplier"}
                </label>
                <select
                  value={selectedParty?.id ?? ""}
                  onChange={(e) => setSelectedPartyId(e.target.value)}
                  className="mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-3 text-sm text-white outline-none focus:border-[#389966]"
                >
                  {partyOptions.length === 0 && <option value="">No records</option>}
                  {partyOptions.map((party) => (
                    <option key={party.id} value={party.id}>
                      {party.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-sm text-[#aab5ac]">
                Opening balance: <span className="font-semibold text-white">{money(selectedParty?.openingBalance ?? 0)}</span>
              </div>
            </div>
          </section>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Debit in current view" value={money(totalDebit)} />
          <Stat label="Credit in current view" value={money(totalCredit)} />
          <Stat
            label={isPartyLedger ? "Closing balance" : "Net displayed activity (debit − credit)"}
            value={money(isPartyLedger ? closingBalance : totalDebit - totalCredit)}
          />
        </div>

        <section className={card}>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold">{activeTab} ledger</h2>
              <p className={muted}>{loaded ? `${visibleRows.length} record(s) in this view` : "Loading…"}</p>
            </div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search date, reference, description or amount..."
              className="w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966] sm:max-w-xs"
            />
          </div>

          {!loaded ? (
            <div className="rounded-lg border border-dashed border-[#303831] p-8 text-center">
              <p className={muted}>Loading records…</p>
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#303831] p-8 text-center">
              <p className="font-medium text-[#dce5dd]">No records to display</p>
              <p className={`mt-1 ${muted}`}>Records will appear here when they exist in the selected module.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-212.5 text-left text-sm">
                <thead className="border-b border-[#303831] text-xs uppercase tracking-wide text-[#9aa69c]">
                  <tr>
                    <th className="px-3 py-3">Date</th>
                    <th className="px-3 py-3">Reference</th>
                    <th className="px-3 py-3">Description</th>
                    <th className="px-3 py-3">Category / status</th>
                    <th className="px-3 py-3 text-right">Debit</th>
                    <th className="px-3 py-3 text-right">Credit</th>
                    {isPartyLedger && <th className="px-3 py-3 text-right">Balance</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#252b26]">
                  {visibleRows.map((row, i) => (
                    <tr key={`${row.id}-${i}`} className="text-[#dce4dc] hover:bg-[#171d18]">
                      <td className="whitespace-nowrap px-3 py-3">{row.date}</td>
                      <td className="px-3 py-3">{row.reference}</td>
                      <td className="max-w-xs px-3 py-3">{row.description}</td>
                      <td className="px-3 py-3 text-[#9eaaa0]">{row.category}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right">{row.debit ? money(row.debit) : "—"}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right">{row.credit ? money(row.credit) : "—"}</td>
                      {isPartyLedger && (
                        <td className="whitespace-nowrap px-3 py-3 text-right font-medium">{money(row.balance)}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-[#303831] font-semibold text-white">
                  <tr>
                    <td className="px-3 py-3" colSpan={4}>Visible totals</td>
                    <td className="px-3 py-3 text-right">{money(totalDebit)}</td>
                    <td className="px-3 py-3 text-right">{money(totalCredit)}</td>
                    {isPartyLedger && <td className="px-3 py-3 text-right">—</td>}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#55472a] bg-[#19160f] p-4">
          <p className="text-sm font-medium text-[#e8d7a9]">Accounting scope and accuracy</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-[#c9bea0]">
            <li>Customer and supplier balances use their saved opening balances and debit/credit entries.</li>
            <li>Cash Book and Bank Book tabs show manually saved book entries only; imported source activity remains in the respective book views and is not recreated here.</li>
            <li>Trading, Brokerage, Jewellery and Other Profits tabs are source-activity views, not a complete double-entry general ledger.</li>
            <li>Sales, earned brokerage, investment principal, receipts and actual cash/bank movements are different measures. Do not treat every displayed amount as money received or paid.</li>
            <li>Some existing module records do not yet capture actual payment amounts or payment methods. Those cannot safely be posted as cash or bank movements.</li>
          </ul>
        </section>
      </main>
    </AppLayout>
  );
}