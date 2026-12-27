"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import AppLayout from "@/components/AppLayout";

type MovementKind = "Cash Received" | "Cash Paid" | "Cash Withdrawn from Bank" | "Cash Deposited to Bank" | "Cash Reconciliation";
type CashRecord = {
  id: string;
  source: string;
  sourceId: string;
  kind: MovementKind;
  date: string;
  description: string;
  party: string;
  reference: string;
  amount: number;
  notes: string;
  createdAt: string;
  origin: "module" | "manual" | "reconciliation";
};
type ManualRecord = CashRecord & { origin: "manual" | "reconciliation" };
type CashBookData = {
  openingBalance: number;
  manualRecords: ManualRecord[];
};
type UnknownRecord = Record<string, unknown>;

const STORAGE_KEY = "bizflow.cash-book.v1";
const SOURCE_KEYS = {
  customers: "bizflow.customers.v1",
  suppliers: "bizflow.suppliers.v1",
  brokerage: "bizflow.brokerage.v1",
  otherProfits: "bizflow.other-profits.v2",
};

const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const inputClass = "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";
const labelClass = "block text-xs text-[#aab3aa]";
const primaryButton = "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#318c5b] disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton = "rounded-lg border border-[#303831] px-4 py-2.5 text-sm text-[#dce4dc] hover:bg-[#171d18]";
const today = () => new Date().toISOString().slice(0, 10);
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0);

function asObject(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : null;
}
function asArray(value: unknown): UnknownRecord[] {
  return Array.isArray(value) ? value.map(asObject).filter((item): item is UnknownRecord => item !== null) : [];
}
function textValue(record: UnknownRecord, keys: string[], fallback = ""): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }
  return fallback;
}
function numberValue(record: UnknownRecord, keys: string[]): number {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return 0;
}
function normalizeDate(value: string): string {
  if (!value) return today();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? today() : parsed.toISOString().slice(0, 10);
}
function isCashMethod(record: UnknownRecord): boolean {
  const method = textValue(record, ["paymentMethod", "paymentMode", "mode", "method"]).toLowerCase();
  return method === "cash" || method === "cash in hand";
}
function recordId(record: UnknownRecord, fallback: string): string {
  return textValue(record, ["id", "reference", "receiptId", "transactionId"], fallback);
}
function makeModuleRecord(args: {
  source: string; sourceId: string; kind: MovementKind; date: string;
  description: string; party?: string; reference?: string; amount: number; notes?: string;
}): CashRecord {
  return {
    id: `${args.source}:${args.sourceId}`,
    source: args.source,
    sourceId: args.sourceId,
    kind: args.kind,
    date: normalizeDate(args.date),
    description: args.description,
    party: args.party ?? "",
    reference: args.reference ?? "",
    amount: Math.abs(args.amount),
    notes: args.notes ?? "",
    createdAt: `${normalizeDate(args.date)}T00:00:00.000Z`,
    origin: "module",
  };
}
function readStored(key: string): UnknownRecord | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? asObject(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/**
 * Read only actual cash payments/receipts from modules that currently store
 * a payment method and a transaction amount. Never infer cash from a sale,
 * purchase, deal value, outstanding balance, or payment status.
 */
function collectModuleCashRecords(): CashRecord[] {
  const records: CashRecord[] = [];

  const customerData = readStored(SOURCE_KEYS.customers);
  asArray(customerData?.customers).forEach((customer) => {
    asArray(customer.entries).forEach((entry) => {
      if (textValue(entry, ["kind"]) !== "payment" || !isCashMethod(entry)) return;
      const amount = numberValue(entry, ["credit", "amount", "paidAmount"]);
      if (amount <= 0) return;
      records.push(makeModuleRecord({
        source: "Customers",
        sourceId: `${recordId(customer, "customer")}:${recordId(entry, "entry")}`,
        kind: "Cash Received",
        date: textValue(entry, ["date"]),
        description: textValue(entry, ["description"], "Customer payment received"),
        party: textValue(customer, ["name"], "Customer"),
        reference: textValue(entry, ["reference"]),
        amount,
      }));
    });
  });

  const supplierData = readStored(SOURCE_KEYS.suppliers);
  asArray(supplierData?.suppliers).forEach((supplier) => {
    asArray(supplier.entries).forEach((entry) => {
      if (textValue(entry, ["kind"]) !== "payment" || !isCashMethod(entry)) return;
      const amount = numberValue(entry, ["credit", "amount", "paidAmount"]);
      if (amount <= 0) return;
      records.push(makeModuleRecord({
        source: "Suppliers",
        sourceId: `${recordId(supplier, "supplier")}:${recordId(entry, "entry")}`,
        kind: "Cash Paid",
        date: textValue(entry, ["date"]),
        description: textValue(entry, ["description"], "Supplier payment made"),
        party: textValue(supplier, ["name"], "Supplier"),
        reference: textValue(entry, ["reference"]),
        amount,
      }));
    });
  });

  const brokerageData = readStored(SOURCE_KEYS.brokerage);
  const deals = asArray(brokerageData?.deals ?? brokerageData?.brokerageDeals);
  deals.forEach((deal) => {
    asArray(deal.receipts).forEach((receipt) => {
      if (!isCashMethod(receipt)) return;
      const amount = numberValue(receipt, ["amount", "receivedAmount", "paidAmount", "value"]);
      if (amount <= 0) return;
      records.push(makeModuleRecord({
        source: "Brokerage",
        sourceId: `${recordId(deal, "deal")}:${recordId(receipt, "receipt")}`,
        kind: "Cash Received",
        date: textValue(receipt, ["date", "receivedDate"]),
        description: textValue(receipt, ["description"], "Brokerage receipt"),
        party: textValue(deal, ["buyer", "seller"], "Brokerage party"),
        reference: textValue(receipt, ["reference", "receiptNo"]),
        amount,
      }));
    });
  });

  const otherProfitsData = readStored(SOURCE_KEYS.otherProfits);
  asArray(otherProfitsData?.investments).forEach((investment) => {
    const investmentName = textValue(investment, ["name"], "Investment");
    const principal = numberValue(investment, ["principal"]);
    if (principal > 0 && isCashMethod(investment)) {
      records.push(makeModuleRecord({
        source: "Other Profits",
        sourceId: `${recordId(investment, "investment")}:principal`,
        kind: "Cash Paid",
        date: textValue(investment, ["date"]),
        description: "Investment principal paid",
        party: investmentName,
        reference: textValue(investment, ["reference"]),
        amount: principal,
        notes: "Principal is a cash movement, not business expense or income.",
      }));
    }
    asArray(investment.entries).forEach((entry) => {
      if (!isCashMethod(entry)) return;
      const amount = numberValue(entry, ["amount"]);
      if (amount <= 0) return;
      const entryType = textValue(entry, ["type"], "Investment entry");
      const isReturned = entryType === "Principal Returned";
      records.push(makeModuleRecord({
        source: "Other Profits",
        sourceId: `${recordId(investment, "investment")}:${recordId(entry, "entry")}`,
        kind: isReturned ? "Cash Received" : "Cash Received",
        date: textValue(entry, ["date"]),
        description: entryType,
        party: investmentName,
        reference: textValue(entry, ["reference"]),
        amount,
        notes: isReturned ? "Returned principal: cash inflow, not income." : "Investment income cash receipt.",
      }));
    });
  });

  const unique = new Map<string, CashRecord>();
  records.forEach((record) => unique.set(record.id, record));
  return [...unique.values()];
}

function signedImpact(record: CashRecord): number {
  if (record.kind === "Cash Received" || record.kind === "Cash Withdrawn from Bank") return record.amount;
  if (record.kind === "Cash Reconciliation") return record.description.toLowerCase().includes("surplus") ? record.amount : -record.amount;
  return -record.amount;
}

export default function CashBookPage() {
  const [openingBalance, setOpeningBalance] = useState(0);
  const [openingDraft, setOpeningDraft] = useState("0");
  const [manualRecords, setManualRecords] = useState<ManualRecord[]>([]);
  const [moduleRecords, setModuleRecords] = useState<CashRecord[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("All");
  const [typeFilter, setTypeFilter] = useState("All");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showManualForm, setShowManualForm] = useState(false);
  const [showOpeningForm, setShowOpeningForm] = useState(false);
  const [showReconcileForm, setShowReconcileForm] = useState(false);
  const [manualDate, setManualDate] = useState("");
  const [manualType, setManualType] = useState<"Cash Received" | "Cash Paid">("Cash Paid");
  const [manualCategory, setManualCategory] = useState("Miscellaneous");
  const [manualDescription, setManualDescription] = useState("");
  const [manualParty, setManualParty] = useState("");
  const [manualReference, setManualReference] = useState("");
  const [manualAmount, setManualAmount] = useState("");
  const [manualNotes, setManualNotes] = useState("");
  const [physicalCash, setPhysicalCash] = useState("");
  const [reconcileReason, setReconcileReason] = useState("");

  const refreshModuleRecords = useCallback(() => {
    setModuleRecords(collectModuleCashRecords());
  }, []);

  useEffect(() => {
    setManualDate(today());
    try {
      const saved = readStored(STORAGE_KEY);
      if (saved) {
        const opening = numberValue(saved, ["openingBalance"]);
        setOpeningBalance(opening);
        setOpeningDraft(String(opening));
        const savedManuals = asArray(saved.manualRecords);
        const legacyEntries = asArray(saved.entries);
        const migrated: ManualRecord[] = [
          ...savedManuals.map((entry) => ({
            ...entry,
            source: textValue(entry, ["source"], "Manual · Miscellaneous"),
            sourceId: textValue(entry, ["sourceId"], recordId(entry, crypto.randomUUID())),
            origin: (textValue(entry, ["origin"], "manual") === "reconciliation" ? "reconciliation" : "manual") as "manual" | "reconciliation",
          })) as unknown as ManualRecord[],
          ...legacyEntries.map((entry) => ({
            id: textValue(entry, ["id"], crypto.randomUUID()),
            source: "Manual · Miscellaneous",
            sourceId: textValue(entry, ["id"], crypto.randomUUID()),
            kind: (textValue(entry, ["type"], "Cash Paid") as MovementKind),
            date: normalizeDate(textValue(entry, ["date"])),
            description: textValue(entry, ["description"], "Migrated cash entry"),
            party: textValue(entry, ["party"]),
            reference: textValue(entry, ["reference"]),
            amount: numberValue(entry, ["amount"]),
            notes: textValue(entry, ["notes"]),
            createdAt: textValue(entry, ["createdAt"], new Date().toISOString()),
            origin: "manual" as const,
          })),
        ];
        setManualRecords(migrated);
      }
    } catch {
      setMessage("Cash Book settings could not be loaded.");
    }
    refreshModuleRecords();
    setStorageReady(true);
  }, [refreshModuleRecords]);

  useEffect(() => {
    if (!storageReady) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ openingBalance, manualRecords } satisfies CashBookData));
    } catch {
      setMessage("Cash Book could not save changes. Check browser storage.");
    }
  }, [openingBalance, manualRecords, storageReady]);

  useEffect(() => {
    const refresh = () => refreshModuleRecords();
    const onVisibility = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshModuleRecords]);

  const allRecords = useMemo(() => [...moduleRecords, ...manualRecords], [moduleRecords, manualRecords]);
  const ordered = useMemo(() => [...allRecords].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)), [allRecords]);
  const closingBalance = openingBalance + ordered.reduce((sum, record) => sum + signedImpact(record), 0);
  const cashReceived = allRecords.filter((record) => record.kind === "Cash Received" || record.kind === "Cash Withdrawn from Bank").reduce((sum, record) => sum + record.amount, 0);
  const cashPaid = allRecords.filter((record) => record.kind === "Cash Paid" || record.kind === "Cash Deposited to Bank").reduce((sum, record) => sum + record.amount, 0);
  const runningBalance = useMemo(() => {
    let balance = openingBalance;
    const result = new Map<string, number>();
    ordered.forEach((record) => {
      balance += signedImpact(record);
      result.set(record.id, balance);
    });
    return result;
  }, [openingBalance, ordered]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...allRecords]
      .filter((record) => sourceFilter === "All" || record.source === sourceFilter)
      .filter((record) => typeFilter === "All" || record.kind === typeFilter)
      .filter((record) => !fromDate || record.date >= fromDate)
      .filter((record) => !toDate || record.date <= toDate)
      .filter((record) => !query || [record.description, record.party, record.reference, record.notes, record.source, record.kind].some((value) => value.toLowerCase().includes(query)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [allRecords, sourceFilter, typeFilter, fromDate, toDate, search]);

  function saveOpening(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(openingDraft);
    if (!Number.isFinite(value) || value < 0) {
      setMessage("Enter a valid opening cash balance (zero or more).");
      return;
    }
    setOpeningBalance(value);
    setShowOpeningForm(false);
    setMessage("Opening cash balance saved. All existing cash records were preserved.");
  }

  function addManualRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(manualAmount);
    if (!manualDate || !manualDescription.trim() || !Number.isFinite(value) || value <= 0) {
      setMessage("Enter a date, description and an amount greater than zero.");
      return;
    }
    const now = new Date().toISOString();
    const entry: ManualRecord = {
      id: `manual:${crypto.randomUUID()}`,
      source: `Manual · ${manualCategory}`,
      sourceId: crypto.randomUUID(),
      kind: manualType,
      date: manualDate,
      description: manualDescription.trim(),
      party: manualParty.trim(),
      reference: manualReference.trim(),
      amount: value,
      notes: manualNotes.trim(),
      createdAt: now,
      origin: "manual",
    };
    setManualRecords((current) => [...current, entry]);
    setShowManualForm(false);
    setManualDescription("");
    setManualParty("");
    setManualReference("");
    setManualAmount("");
    setManualNotes("");
    setMessage("Manual cash movement recorded.");
  }

  function reconcileCash(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const counted = Number(physicalCash);
    if (!Number.isFinite(counted) || counted < 0 || !reconcileReason.trim()) {
      setMessage("Enter the physical cash counted and a reason for the reconciliation.");
      return;
    }
    const difference = Number((counted - closingBalance).toFixed(2));
    if (Math.abs(difference) < 0.005) {
      setMessage("Physical cash matches the book balance. No adjustment is required.");
      setShowReconcileForm(false);
      return;
    }
    const now = new Date().toISOString();
    const adjustment: ManualRecord = {
      id: `reconciliation:${crypto.randomUUID()}`,
      source: "Cash Reconciliation",
      sourceId: crypto.randomUUID(),
      kind: "Cash Reconciliation",
      date: today(),
      description: difference > 0 ? "Physical cash surplus adjustment" : "Physical cash shortage adjustment",
      party: "Cash in Hand",
      reference: `RECON-${now.replace(/[-:.TZ]/g, "").slice(0, 14)}`,
      amount: Math.abs(difference),
      notes: `${reconcileReason.trim()} Physical count: ${money(counted)}; book balance before adjustment: ${money(closingBalance)}.`,
      createdAt: now,
      origin: "reconciliation",
    };
    setManualRecords((current) => [...current, adjustment]);
    setShowReconcileForm(false);
    setPhysicalCash("");
    setReconcileReason("");
    setMessage(`Cash reconciliation recorded: ${difference > 0 ? "surplus" : "shortage"} of ${money(Math.abs(difference))}.`);
  }

  function deleteManualRecord(record: CashRecord) {
    if (record.origin === "module") return;
    if (!window.confirm("Delete this manually entered cash record? The action cannot be undone.")) return;
    setManualRecords((current) => current.filter((item) => item.id !== record.id));
    setMessage("Manual cash record deleted.");
  }

  function exportCsv() {
    const rows = [
      ["Date", "Source", "Type", "Description", "Party", "Reference", "Amount", "Cash impact", "Running balance", "Notes"],
      ...filtered.map((record) => [
        record.date, record.source, record.kind, record.description, record.party, record.reference,
        String(record.amount), String(signedImpact(record)), String(runningBalance.get(record.id) ?? ""), record.notes,
      ]),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `bizflow-cash-book-${today()}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const sources = ["All", ...Array.from(new Set(allRecords.map((record) => record.source))).sort()];

  return (
    <AppLayout>
      <main className="mx-auto max-w-[1600px] space-y-6 p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-[#8e988f]">Financials / Cash Book</p>
            <h1 className="mt-1 text-2xl font-semibold">Cash Book</h1>
            <p className="mt-1 text-sm text-[#788279]">One consolidated view of actual cash movements across BizFlow.</p>
          </div>
          <button type="button" onClick={exportCsv} className={secondaryButton}>Export CSV</button>
        </div>

        {message && <div className="flex items-center justify-between rounded-lg border border-[#303831] bg-[#151a16] px-4 py-3 text-sm text-[#8bd4a8]"><span>{message}</span><button type="button" onClick={() => setMessage("")} aria-label="Dismiss message">×</button></div>}

        {/* Cash in hand is deliberately the first and most prominent section. */}
        <section className="rounded-2xl border border-[#285b3b] bg-gradient-to-br from-[#14271b] to-[#101512] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-sm text-[#a6c7b0]"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1c432d]"><span className="text-xl">₹</span></span> CASH IN HAND</div>
              <p className="mt-4 text-3xl font-semibold tracking-tight text-white tabular-nums">{money(closingBalance)}</p>
              <p className="mt-1 text-xs text-[#91a99a]">Calculated book balance · opening cash + actual cash movements</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondaryButton} onClick={() => { setOpeningDraft(String(openingBalance)); setShowOpeningForm((value) => !value); }}>Set Opening Cash</button>
              <button type="button" className={primaryButton} onClick={() => { setPhysicalCash(String(closingBalance.toFixed(2))); setShowReconcileForm((value) => !value); }}>Update Physical Cash</button>
            </div>
          </div>
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#31533c] bg-[#102017]/70 p-4"><p className="text-xs text-[#9bb5a1]">Opening cash</p><p className="mt-2 text-lg font-semibold text-white">{money(openingBalance)}</p></div>
            <div className="rounded-xl border border-[#31533c] bg-[#102017]/70 p-4"><p className="text-xs text-[#9bb5a1]">Cash received / withdrawn</p><p className="mt-2 text-lg font-semibold text-[#83d6a0]">{money(cashReceived)}</p></div>
            <div className="rounded-xl border border-[#31533c] bg-[#102017]/70 p-4"><p className="text-xs text-[#9bb5a1]">Cash paid / deposited</p><p className="mt-2 text-lg font-semibold text-[#e6a08c]">{money(cashPaid)}</p></div>
          </div>
          {showOpeningForm && (
            <form onSubmit={saveOpening} className="mt-4 rounded-xl border border-[#31533c] bg-[#0d1510] p-4">
              <h2 className="text-sm font-semibold">Set opening cash balance</h2>
              <p className="mt-1 text-xs text-[#91a99a]">Use this for the starting cash balance when bringing the books into BizFlow. It does not change or delete existing records.</p>
              <div className="mt-3 flex flex-wrap items-end gap-3"><label className={`${labelClass} min-w-[220px] flex-1`}>Opening cash (₹)<input className={inputClass} type="number" min="0" step="0.01" value={openingDraft} onChange={(e) => setOpeningDraft(e.target.value)} /></label><button className={primaryButton} type="submit">Save Opening Balance</button></div>
            </form>
          )}
          {showReconcileForm && (
            <form onSubmit={reconcileCash} className="mt-4 rounded-xl border border-[#31533c] bg-[#0d1510] p-4">
              <h2 className="text-sm font-semibold">Reconcile physical cash</h2>
              <p className="mt-1 text-xs text-[#91a99a]">Count the cash physically available. BizFlow will record only the difference as an auditable reconciliation entry; it will not overwrite the original transactions.</p>
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2"><label className={labelClass}>Physical cash counted (₹)<input className={inputClass} type="number" min="0" step="0.01" value={physicalCash} onChange={(e) => setPhysicalCash(e.target.value)} required /></label><label className={labelClass}>Reason for difference *<input className={inputClass} value={reconcileReason} onChange={(e) => setReconcileReason(e.target.value)} placeholder="e.g. Opening count / cash short / cash surplus" required /></label></div>
              <div className="mt-3 flex flex-wrap gap-2"><button className={primaryButton} type="submit">Save Reconciliation</button><button className={secondaryButton} type="button" onClick={() => setShowReconcileForm(false)}>Cancel</button></div>
            </form>
          )}
        </section>

        <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className={cardClass}><p className="text-xs text-[#939d94]">Automatic module records</p><p className="mt-2 text-2xl font-semibold">{moduleRecords.length}</p><p className="mt-1 text-xs text-[#788279]">Cash entries sourced from saved module payments</p></div>
          <div className={cardClass}><p className="text-xs text-[#939d94]">Manual / miscellaneous records</p><p className="mt-2 text-2xl font-semibold">{manualRecords.filter((record) => record.origin === "manual").length}</p><p className="mt-1 text-xs text-[#788279]">Exceptional cash records entered here</p></div>
          <div className={cardClass}><p className="text-xs text-[#939d94]">Reconciliation adjustments</p><p className="mt-2 text-2xl font-semibold">{manualRecords.filter((record) => record.origin === "reconciliation").length}</p><p className="mt-1 text-xs text-[#788279]">Physical cash count differences</p></div>
        </section>

        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-base font-semibold">Other cash record</h2><p className="mt-1 text-xs text-[#788279]">Use only for cash movements that do not belong to an existing BizFlow module.</p></div>
            <button type="button" className={primaryButton} onClick={() => { setManualDate(today()); setShowManualForm((value) => !value); }}>{showManualForm ? "Close form" : "+ Add other cash record"}</button>
          </div>
          {showManualForm && (
            <form onSubmit={addManualRecord} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className={labelClass}>Record type *<select className={inputClass} value={manualType} onChange={(e) => setManualType(e.target.value as "Cash Received" | "Cash Paid")}><option>Cash Received</option><option>Cash Paid</option></select></label>
              <label className={labelClass}>Category *<select className={inputClass} value={manualCategory} onChange={(e) => setManualCategory(e.target.value)}><option>Miscellaneous</option><option>Office Expense</option><option>Travel</option><option>Refreshments</option><option>Other Income</option><option>Cash Adjustment</option><option>Other</option></select></label>
              <label className={labelClass}>Date *<input className={inputClass} type="date" value={manualDate} onChange={(e) => setManualDate(e.target.value)} required /></label>
              <label className={labelClass}>Amount (₹) *<input className={inputClass} type="number" min="0.01" step="0.01" value={manualAmount} onChange={(e) => setManualAmount(e.target.value)} required /></label>
              <label className={`${labelClass} md:col-span-2`}>Description *<input className={inputClass} value={manualDescription} onChange={(e) => setManualDescription(e.target.value)} placeholder="Describe the cash movement" required /></label>
              <label className={labelClass}>Party / Person<input className={inputClass} value={manualParty} onChange={(e) => setManualParty(e.target.value)} /></label>
              <label className={labelClass}>Reference<input className={inputClass} value={manualReference} onChange={(e) => setManualReference(e.target.value)} /></label>
              <label className={`${labelClass} md:col-span-2`}>Notes<input className={inputClass} value={manualNotes} onChange={(e) => setManualNotes(e.target.value)} /></label>
              <div className="md:col-span-2 flex gap-2"><button type="submit" className={primaryButton}>Save Manual Cash Record</button><button type="button" className={secondaryButton} onClick={() => setShowManualForm(false)}>Cancel</button></div>
            </form>
          )}
        </section>

        <section className={cardClass}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="text-base font-semibold">All Cash Records</h2><p className="mt-1 text-xs text-[#788279]">{filtered.length} record(s) · module-generated records are read-only</p></div>
            <button type="button" className={secondaryButton} onClick={refreshModuleRecords}>Refresh module records</button>
          </div>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <input className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search party, reference..." />
            <select className={inputClass} value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>{sources.map((source) => <option key={source} value={source}>{source === "All" ? "All sources" : source}</option>)}</select>
            <select className={inputClass} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}><option value="All">All movement types</option><option>Cash Received</option><option>Cash Paid</option><option>Cash Withdrawn from Bank</option><option>Cash Deposited to Bank</option><option>Cash Reconciliation</option></select>
            <input className={inputClass} type="date" aria-label="From date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            <input className={inputClass} type="date" aria-label="To date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] text-left text-sm">
              <thead className="text-xs text-[#7e887f]"><tr className="border-b border-[#252b26]">{["Date","Source","Description","Party / Reference","Cash In","Cash Out","Balance","Record"].map((heading) => <th key={heading} className="whitespace-nowrap px-3 py-3 font-medium">{heading}</th>)}</tr></thead>
              <tbody>
                {filtered.map((record) => {
                  const incoming = signedImpact(record) > 0;
                  return <tr key={record.id} className="border-b border-[#252b26] hover:bg-[#171d18]">
                    <td className="whitespace-nowrap px-3 py-3">{record.date}</td>
                    <td className="whitespace-nowrap px-3 py-3"><span className={`rounded-md px-2 py-1 text-xs ${record.origin === "module" ? "bg-[#173c2a] text-[#8bd4a8]" : record.origin === "reconciliation" ? "bg-[#3b3020] text-[#e6c58b]" : "bg-[#252b26] text-[#c5cfc6]"}`}>{record.source}</span></td>
                    <td className="px-3 py-3"><div>{record.description}</div><div className="mt-1 text-xs text-[#788279]">{record.kind}</div></td>
                    <td className="px-3 py-3"><div>{record.party || "—"}</div><div className="mt-1 text-xs text-[#788279]">{record.reference || "—"}</div></td>
                    <td className="whitespace-nowrap px-3 py-3 text-[#70d59a]">{incoming ? money(record.amount) : "—"}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-[#e5a08a]">{incoming ? "—" : money(record.amount)}</td>
                    <td className="whitespace-nowrap px-3 py-3 font-medium">{money(runningBalance.get(record.id) ?? 0)}</td>
                    <td className="px-3 py-3">{record.origin === "module" ? <span className="text-xs text-[#8bd4a8]">Automatic</span> : <button type="button" className="text-xs text-[#d99583] hover:text-[#f0b3a3]" onClick={() => deleteManualRecord(record)}>Delete</button>}</td>
                  </tr>;
                })}
                {filtered.length === 0 && <tr><td colSpan={8} className="py-10 text-center text-sm text-[#788279]">No cash records match these filters.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <div className="rounded-xl border border-[#303831] bg-[#101411] p-4 text-xs leading-5 text-[#879188]">
          <p className="font-semibold text-[#c5cfc6]">Cash Book data rules</p>
          <p className="mt-1">Automatic entries are included only where a module stores both an actual payment amount and a Cash payment method. Sales totals, purchase totals, brokerage earned, outstanding balances and payment-status labels are never treated as cash.</p>
          <p className="mt-1">At present, automatic collection supports customer cash receipts, supplier cash payments, brokerage cash receipts where the receipt records a Cash method, and Other Profits cash principal/income movements. Trading and Jewellery currently do not expose complete cash payment records, so their amounts are not guessed. Their payment-capture integration is required before they can feed this register.</p>
          <p className="mt-1">UPI, bank transfer and cheque are excluded from Cash in Hand. The Bank Book will track bank-side movements separately.</p>
        </div>
      </main>
    </AppLayout>
  );
}
