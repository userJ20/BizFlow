"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";

type RawRecord = Record<string, unknown>;

type TransactionRow = {
  id: string;
  date: string;
  reference: string;
  party: string;
  type: string;
  source: string;
  amount: number | null;
  status: string;
  notes: string;
};

const STORAGE_KEYS = {
  trading: "bizflow.trading.v1",
  brokerage: "bizflow.brokerage.v1",
  jewellery: "bizflow.jewellery.v1",
  customers: "bizflow.customers.v1",
  suppliers: "bizflow.suppliers.v1",
  otherProfits: "bizflow.other-profits.v2",
};

const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const inputClass =
  "rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";

function isRecord(value: unknown): value is RawRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): RawRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function readArrayOrProperty(value: unknown, keys: string[]): RawRecord[] {
  if (Array.isArray(value)) return asArray(value);
  if (!isRecord(value)) return [];
  for (const key of keys) {
    if (Array.isArray(value[key])) return asArray(value[key]);
  }
  return [];
}

function getText(record: RawRecord, keys: string[], fallback = "—"): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return fallback;
}

function getNumber(record: RawRecord, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value.replace(/,/g, ""));
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function money(value: number | null): string {
  if (value === null) return "Not recorded";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);
}

function normalizeDate(value: string): string {
  if (!value || value === "—") return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function makeRow(
  source: string,
  record: RawRecord,
  index: number,
  defaults: Partial<TransactionRow> = {},
): TransactionRow {
  return {
    id: `${source.toLowerCase().replace(/\s+/g, "-")}-${getText(record, ["id", "reference", "batchNo"], String(index))}`,
    date: getText(record, ["date", "transactionDate", "createdAt", "purchaseDate", "saleDate"]),
    reference: getText(record, ["reference", "ref", "invoiceNo", "batchNo", "id"]),
    party: getText(record, ["party", "customer", "customerName", "supplier", "supplierName", "buyer", "seller", "name"], defaults.party ?? "—"),
    type: getText(record, ["type", "entryType", "category", "description"], defaults.type ?? source),
    source,
    amount: getNumber(record, ["amount", "total", "totalAmount", "dealValue", "saleAmount", "purchaseAmount", "value", "principal"]),
    status: getText(record, ["status", "paymentStatus", "dealStatus"], "Recorded"),
    notes: getText(record, ["notes", "description", "remarks"], ""),
  };
}

function loadStored(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function collectRows(): TransactionRow[] {
  const rows: TransactionRow[] = [];

  // Trading: batches are the saved top-level records. Their linked sales are
  // shown as child activity; carat-only records are not assigned a rupee value.
  const trading = loadStored(STORAGE_KEYS.trading);
  const batches = readArrayOrProperty(trading, ["batches"]);
  batches.forEach((batch, index) => {
    rows.push(
      makeRow("Trading", batch, index, {
        type: "Stock purchase / batch",
        party: getText(batch, ["supplier"], "Supplier not recorded"),
      }),
    );
    const sales = asArray(batch.sales);
    sales.forEach((sale, saleIndex) => {
      rows.push(
        makeRow("Trading", sale, saleIndex, {
          type: "Stock sale",
          party: getText(sale, ["customer", "buyer"], "Customer not recorded"),
        }),
      );
    });
  });

  // Brokerage deals and their brokerage receipts are read from the brokerage
  // module's saved deal register. No estimated brokerage is treated as cash.
  const brokerage = loadStored(STORAGE_KEYS.brokerage);
  const deals = readArrayOrProperty(brokerage, ["deals", "brokerageDeals"]);
  deals.forEach((deal, index) => {
    rows.push(
      makeRow("Brokerage", deal, index, {
        type: "Brokerage deal",
        party: getText(deal, ["buyer", "seller"], "Parties not recorded"),
      }),
    );
    const receipts = asArray(deal.receipts);
    receipts.forEach((receipt, receiptIndex) => {
      rows.push(
        makeRow("Brokerage", receipt, receiptIndex, {
          type: "Brokerage receipt",
          party: getText(deal, ["buyer", "seller"], "Brokerage party"),
        }),
      );
    });
  });

  // Jewellery purchases, production cost records and sales are shown only
  // where their saved arrays exist. Cost sheets are labelled as costing,
  // not as additional cash purchases.
  const jewellery = loadStored(STORAGE_KEYS.jewellery);
  const jewelleryGroups: Array<[string, string[]]> = [
    ["Diamond purchase", ["diamondPurchases", "diamonds"]],
    ["Gold purchase", ["goldPurchases", "gold"]],
    ["Labour purchase", ["labourPurchases", "labourEntries"]],
    ["Product costing", ["products", "costSheets"]],
    ["Jewellery sale", ["sales", "jewellerySales"]],
  ];
  for (const [label, keys] of jewelleryGroups) {
    const records = readArrayOrProperty(jewellery, keys);
    records.forEach((record, index) => {
      rows.push(makeRow("Jewellery", record, index, { type: label }));
    });
  }

  // Customer and supplier ledger rows are included as ledger activity.
  // They remain attributed to their ledger and are not rewritten as cash
  // movements in this register.
  const customers = loadStored(STORAGE_KEYS.customers);
  const customerRecords = readArrayOrProperty(customers, ["customers"]);
  customerRecords.forEach((customer) => {
    asArray(customer.entries).forEach((entry, index) => {
      const kind = getText(entry, ["kind"], "manual");
      if (kind === "sale" || kind === "payment") return;
      rows.push(
        makeRow("Customer ledger", entry, index, {
          type: "Customer ledger adjustment",
          party: getText(customer, ["name"], "Customer"),
        }),
      );
    });
  });

  const suppliers = loadStored(STORAGE_KEYS.suppliers);
  const supplierRecords = readArrayOrProperty(suppliers, ["suppliers"]);
  supplierRecords.forEach((supplier) => {
    asArray(supplier.entries).forEach((entry, index) => {
      const kind = getText(entry, ["kind"], "manual");
      if (kind === "purchase" || kind === "payment") return;
      rows.push(
        makeRow("Supplier ledger", entry, index, {
          type: "Supplier ledger adjustment",
          party: getText(supplier, ["name"], "Supplier"),
        }),
      );
    });
  });

  // Other Profits is stored as an investment array. Initial principal is
  // shown separately from income; principal returned is not classified as income.
  const otherProfits = loadStored(STORAGE_KEYS.otherProfits);
  const investments = readArrayOrProperty(otherProfits, ["investments"]);
  investments.forEach((investment, index) => {
    rows.push(
      makeRow("Other Profits", investment, index, {
        type: "Principal invested",
        party: getText(investment, ["name"], "Investment"),
      }),
    );
    asArray(investment.entries).forEach((entry, entryIndex) => {
      rows.push(
        makeRow("Other Profits", entry, entryIndex, {
          type: getText(entry, ["type"], "Investment entry"),
          party: getText(investment, ["name"], "Investment"),
        }),
      );
    });
  });

  return rows.sort((a, b) => {
    const aDate = Date.parse(a.date);
    const bDate = Date.parse(b.date);
    if (Number.isNaN(aDate) && Number.isNaN(bDate)) return 0;
    if (Number.isNaN(aDate)) return 1;
    if (Number.isNaN(bDate)) return -1;
    return bDate - aDate;
  });
}

export default function TransactionsPage() {
  const [rows, setRows] = useState<TransactionRow[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("All sources");
  const [typeFilter, setTypeFilter] = useState("All types");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  function refresh() {
    setRows(collectRows());
    setStorageReady(true);
  }

  useEffect(() => {
    refresh();
    const handleFocus = () => refresh();
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, []);

  const sources = useMemo(
    () => ["All sources", ...Array.from(new Set(rows.map((row) => row.source))).sort()],
    [rows],
  );
  const types = useMemo(
    () => ["All types", ...Array.from(new Set(rows.map((row) => row.type))).sort()],
    [rows],
  );

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => {
      const searchable = [row.id, row.reference, row.party, row.type, row.source, row.status, row.notes]
        .join(" ")
        .toLowerCase();
      const dateValue = row.date.slice(0, 10);
      return (
        (!query || searchable.includes(query)) &&
        (sourceFilter === "All sources" || row.source === sourceFilter) &&
        (typeFilter === "All types" || row.type === typeFilter) &&
        (!dateFrom || (dateValue !== "—" && dateValue >= dateFrom)) &&
        (!dateTo || (dateValue !== "—" && dateValue <= dateTo))
      );
    });
  }, [rows, search, sourceFilter, typeFilter, dateFrom, dateTo]);

  const recordedAmounts = filteredRows.reduce(
    (sum, row) => sum + (row.amount ?? 0),
    0,
  );
  const amountCount = filteredRows.filter((row) => row.amount !== null).length;

  return (
    <AppLayout>
      <main className="mx-auto max-w-[1600px] space-y-6 p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-[#8e988f]">Workspace / Transactions</p>
            <h1 className="mt-1 text-2xl font-semibold">Transaction Register</h1>
            <p className="mt-1 max-w-2xl text-sm text-[#788279]">
              A consolidated, read-only view of activity recorded across BizFlow modules.
              Original records remain in their respective modules.
            </p>
          </div>
          <button
            type="button"
            onClick={refresh}
            className="rounded-lg border border-[#303831] px-4 py-2.5 text-sm text-[#c0c8c0] hover:bg-[#171d18]"
          >
            Refresh records
          </button>
        </div>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className={cardClass}>
            <p className="text-xs text-[#939d94]">Visible records</p>
            <p className="mt-3 text-2xl font-semibold tabular-nums">{filteredRows.length}</p>
          </div>
          <div className={cardClass}>
            <p className="text-xs text-[#939d94]">Records with recorded amounts</p>
            <p className="mt-3 text-2xl font-semibold tabular-nums">{amountCount}</p>
          </div>
          <div className={cardClass}>
            <p className="text-xs text-[#939d94]">Sum of displayed amounts</p>
            <p className="mt-3 text-2xl font-semibold tabular-nums">{money(recordedAmounts)}</p>
            <p className="mt-1 text-[11px] text-[#788279]">Mixed transaction types; not a revenue or cash-balance figure.</p>
          </div>
        </section>

        <section className={`${cardClass} space-y-4`}>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-5">
            <input
              className={`${inputClass} lg:col-span-2`}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search party, reference, type, notes..."
            />
            <select className={inputClass} value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)}>
              {sources.map((source) => <option key={source}>{source}</option>)}
            </select>
            <select className={inputClass} value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
              {types.map((type) => <option key={type}>{type}</option>)}
            </select>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSourceFilter("All sources");
                setTypeFilter("All types");
                setDateFrom("");
                setDateTo("");
              }}
              className="rounded-lg border border-[#303831] px-3 py-2.5 text-sm text-[#aab3aa] hover:bg-[#171d18]"
            >
              Clear filters
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs text-[#939d94]">
              From date
              <input className={`${inputClass} mt-2 w-full`} type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
            </label>
            <label className="text-xs text-[#939d94]">
              To date
              <input className={`${inputClass} mt-2 w-full`} type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
            </label>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-[#252b26] bg-[#111512]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#252b26] px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold">All recorded activity</h2>
              <p className="mt-1 text-xs text-[#788279]">
                {storageReady ? `${filteredRows.length} matching record(s)` : "Loading records..."}
              </p>
            </div>
            <span className="rounded-md border border-[#303831] px-2.5 py-1 text-[10px] text-[#8e988f]">Read only</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] text-left text-xs">
              <thead className="bg-[#151a16] text-[#7e887f]">
                <tr>
                  {["Date", "Reference", "Party / Investment", "Transaction", "Source", "Amount", "Status"].map((heading) => (
                    <th key={heading} className="whitespace-nowrap px-4 py-3 font-medium">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.id} className="border-t border-[#252b26] hover:bg-[#171d18]">
                    <td className="whitespace-nowrap px-4 py-4 text-[#a1aaa2]">{normalizeDate(row.date)}</td>
                    <td className="whitespace-nowrap px-4 py-4 text-[#8bd4a8]">{row.reference}</td>
                    <td className="whitespace-nowrap px-4 py-4 font-medium">{row.party}</td>
                    <td className="whitespace-nowrap px-4 py-4 text-[#c1c9c1]">{row.type}</td>
                    <td className="whitespace-nowrap px-4 py-4 text-[#929c93]">{row.source}</td>
                    <td className="whitespace-nowrap px-4 py-4 font-medium tabular-nums">{money(row.amount)}</td>
                    <td className="whitespace-nowrap px-4 py-4 text-[#aab3aa]">{row.status}</td>
                  </tr>
                ))}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-14 text-center text-sm text-[#788279]">
                      {storageReady ? "No saved activity matches these filters." : "Loading saved activity..."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div className="rounded-lg border border-[#3a3422] bg-[#17150f] px-4 py-3 text-xs leading-5 text-[#c9b982]">
          Amounts are displayed only when a source record contains a recognizable amount field.
          Carat-only records, payment statuses without actual receipt amounts, and unrecorded cash/bank
          movements are not converted into money. The displayed amount sum mixes different record
          types and must not be used as total sales, income, cash, or bank balance.
        </div>
      </main>
    </AppLayout>
  );
}
