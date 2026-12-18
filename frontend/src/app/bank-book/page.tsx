"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import AppLayout from "@/components/AppLayout";
import {
  createFinanceAccount,
  getFinanceAccounts,
  getFinanceAccountBook,
} from "@/lib/finance-api";

type BankKind = "Money Received" | "Money Paid" | "Cash Deposited" | "Cash Withdrawn" | "Bank Transfer In" | "Bank Transfer Out" | "Bank Interest" | "Bank Charges" | "Bank Reconciliation";
type BankRecord = {
  id: string;
  source: string;
  sourceId: string;
  account: string;
  kind: BankKind;
  date: string;
  description: string;
  party: string;
  reference: string;
  amount: number;
  notes: string;
  createdAt: string;
  origin: "module" | "manual" | "reconciliation";
};
type ManualRecord = BankRecord & { origin: "manual" | "reconciliation" };
type AccountOpening = { account: string; openingBalance: number; backendId?: string };
type BankBookData = { accounts: AccountOpening[]; manualRecords: ManualRecord[] };
type UnknownRecord = Record<string, unknown>;

const STORAGE_KEY = "bizflow.bank-book.v1";
const SOURCE_KEYS = {
  customers: "bizflow.customers.v1",
  suppliers: "bizflow.suppliers.v1",
  otherProfits: "bizflow.other-profits.v2",
};
const DEFAULT_ACCOUNT = "Primary Bank Account";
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
function paymentMethod(record: UnknownRecord): string {
  return textValue(record, ["paymentMethod", "paymentMode", "mode", "method"]).toLowerCase();
}
function isBankMethod(record: UnknownRecord): boolean {
  const method = paymentMethod(record);
  return ["bank transfer", "bank", "upi", "cheque", "neft", "rtgs", "imps"].includes(method);
}
function recordId(record: UnknownRecord, fallback: string): string {
  return textValue(record, ["id", "reference", "transactionId"], fallback);
}
function makeRecord(args: {
  source: string; sourceId: string; kind: BankKind; date: string;
  description: string; party?: string; reference?: string; amount: number; notes?: string;
}): BankRecord {
  return {
    id: `${args.source}:${args.sourceId}`,
    source: args.source,
    sourceId: args.sourceId,
    account: DEFAULT_ACCOUNT,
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
function collectModuleRecords(): BankRecord[] {
  const records: BankRecord[] = [];

  const customerData = readStored(SOURCE_KEYS.customers);
  asArray(customerData?.customers).forEach((customer) => {
    asArray(customer.entries).forEach((entry) => {
      if (textValue(entry, ["kind"]) !== "payment" || !isBankMethod(entry)) return;
      const amount = numberValue(entry, ["credit", "amount", "paidAmount"]);
      if (amount <= 0) return;
      records.push(makeRecord({
        source: "Customers",
        sourceId: `${recordId(customer, "customer")}:${recordId(entry, "entry")}`,
        kind: "Money Received",
        date: textValue(entry, ["date"]),
        description: textValue(entry, ["description"], "Customer payment received"),
        party: textValue(customer, ["name"], "Customer"),
        reference: textValue(entry, ["reference"]),
        amount,
        notes: `Payment method: ${textValue(entry, ["paymentMethod"], "Bank")}.`,
      }));
    });
  });

  const supplierData = readStored(SOURCE_KEYS.suppliers);
  asArray(supplierData?.suppliers).forEach((supplier) => {
    asArray(supplier.entries).forEach((entry) => {
      if (textValue(entry, ["kind"]) !== "payment" || !isBankMethod(entry)) return;
      const amount = numberValue(entry, ["credit", "amount", "paidAmount"]);
      if (amount <= 0) return;
      records.push(makeRecord({
        source: "Suppliers",
        sourceId: `${recordId(supplier, "supplier")}:${recordId(entry, "entry")}`,
        kind: "Money Paid",
        date: textValue(entry, ["date"]),
        description: textValue(entry, ["description"], "Supplier payment made"),
        party: textValue(supplier, ["name"], "Supplier"),
        reference: textValue(entry, ["reference"]),
        amount,
        notes: `Payment method: ${textValue(entry, ["paymentMethod"], "Bank")}.`,
      }));
    });
  });

  const otherProfitsData = readStored(SOURCE_KEYS.otherProfits);
  asArray(otherProfitsData?.investments).forEach((investment) => {
    const investmentName = textValue(investment, ["name"], "Investment");
    const principal = numberValue(investment, ["principal"]);
    if (principal > 0 && isBankMethod(investment)) {
      records.push(makeRecord({
        source: "Other Profits",
        sourceId: `${recordId(investment, "investment")}:principal`,
        kind: "Money Paid",
        date: textValue(investment, ["date"]),
        description: "Investment principal paid",
        party: investmentName,
        reference: textValue(investment, ["reference"]),
        amount: principal,
        notes: "Principal invested is a bank movement, not a business expense.",
      }));
    }
    asArray(investment.entries).forEach((entry) => {
      if (!isBankMethod(entry)) return;
      const amount = numberValue(entry, ["amount"]);
      if (amount <= 0) return;
      const entryType = textValue(entry, ["type"], "Investment entry");
      const isPrincipalReturn = entryType === "Principal Returned";
      records.push(makeRecord({
        source: "Other Profits",
        sourceId: `${recordId(investment, "investment")}:${recordId(entry, "entry")}`,
        kind: "Money Received",
        date: textValue(entry, ["date"]),
        description: entryType,
        party: investmentName,
        reference: textValue(entry, ["reference"]),
        amount,
        notes: isPrincipalReturn ? "Returned principal: bank inflow, not income." : "Investment income bank receipt.",
      }));
    });
  });

  const unique = new Map<string, BankRecord>();
  records.forEach((record) => unique.set(record.id, record));
  return [...unique.values()];
}
function impact(record: BankRecord): number {
  if (["Money Received", "Cash Deposited", "Bank Transfer In"].includes(record.kind)) return record.amount;
  if (record.kind === "Bank Reconciliation") return record.description.toLowerCase().includes("surplus") ? record.amount : -record.amount;
  return -record.amount;
}
function isNeutralTransfer(record: BankRecord): boolean {
  return ["Cash Deposited", "Cash Withdrawn", "Bank Transfer In", "Bank Transfer Out"].includes(record.kind);
}

export default function BankBookPage() {
  const [accounts, setAccounts] = useState<AccountOpening[]>([{ account: DEFAULT_ACCOUNT, openingBalance: 0 }]);
  const [manualRecords, setManualRecords] = useState<ManualRecord[]>([]);
  const [moduleRecords, setModuleRecords] = useState<BankRecord[]>([]);
  const [backendRecords, setBackendRecords] = useState<BankRecord[]>([]);
  const [selectedAccount, setSelectedAccount] = useState(DEFAULT_ACCOUNT);
  const [storageReady, setStorageReady] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [showEntryForm, setShowEntryForm] = useState(false);
  const [showReconcileForm, setShowReconcileForm] = useState(false);
  const [accountName, setAccountName] = useState("");
  const [openingDraft, setOpeningDraft] = useState("0");
  const [entryDate, setEntryDate] = useState("");
  const [entryKind, setEntryKind] = useState<BankKind>("Money Paid");
  const [entryDescription, setEntryDescription] = useState("");
  const [entryParty, setEntryParty] = useState("");
  const [entryReference, setEntryReference] = useState("");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryNotes, setEntryNotes] = useState("");
  const [physicalBalance, setPhysicalBalance] = useState("");
  const [reconcileReason, setReconcileReason] = useState("");

  const refreshModuleRecords = useCallback(() => setModuleRecords(collectModuleRecords()), []);

  useEffect(() => {
    setEntryDate(today());
    try {
      const saved = readStored(STORAGE_KEY);
      if (saved) {
        const savedAccounts = asArray(saved.accounts)
          .map((item) => ({ account: textValue(item, ["account"], DEFAULT_ACCOUNT), openingBalance: numberValue(item, ["openingBalance"]), backendId: textValue(item, ["backendId"]) || undefined }))
          .filter((item) => item.account);
        if (savedAccounts.length) {
          setAccounts(savedAccounts);
          setSelectedAccount(savedAccounts[0].account);
        }
        const savedRecords = asArray(saved.manualRecords).map((item) => ({
          id: textValue(item, ["id"], crypto.randomUUID()),
          source: textValue(item, ["source"], "Manual"),
          sourceId: textValue(item, ["sourceId"], crypto.randomUUID()),
          account: textValue(item, ["account"], DEFAULT_ACCOUNT),
          kind: textValue(item, ["kind"], "Money Paid") as BankKind,
          date: normalizeDate(textValue(item, ["date"])),
          description: textValue(item, ["description"], "Migrated bank record"),
          party: textValue(item, ["party"]),
          reference: textValue(item, ["reference"]),
          amount: numberValue(item, ["amount"]),
          notes: textValue(item, ["notes"]),
          createdAt: textValue(item, ["createdAt"], new Date().toISOString()),
          origin: (textValue(item, ["origin"], "manual") === "reconciliation" ? "reconciliation" : "manual") as "manual" | "reconciliation",
        }));
        setManualRecords(savedRecords);
      }
    } catch {
      setMessage("Bank Book data could not be loaded. Existing browser data has not been overwritten.");
    }
    refreshModuleRecords();
    setStorageReady(true);
  }, [refreshModuleRecords]);

  useEffect(() => {
    if (!storageReady) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ accounts, manualRecords } satisfies BankBookData));
    } catch {
      setMessage("Bank Book could not save changes. Check browser storage.");
    }
  }, [accounts, manualRecords, storageReady]);

  // Attach PostgreSQL account IDs to matching local accounts and load server accounts.
  // Existing local-only accounts and manual records are preserved.
  useEffect(() => {
    if (!storageReady) return;

    let cancelled = false;

    async function loadBackendAccounts() {
      try {
        const backendAccounts = await getFinanceAccounts();
        const backendWithBooks = await Promise.all(
          backendAccounts
            .filter((account) => account.kind === "bank")
            .map(async (account) => {
              const book = await getFinanceAccountBook(account.id);
              return {
                account: account.name,
                openingBalance: Number(book.opening) || 0,
                backendId: account.id,
              } satisfies AccountOpening;
            }),
        );

        if (cancelled) return;

        setAccounts((current) => {
          const merged = [...current];

          backendWithBooks.forEach((backendAccount) => {
            const existingIndex = merged.findIndex(
              (item) => item.account.toLowerCase() === backendAccount.account.toLowerCase(),
            );

            if (existingIndex >= 0) {
              merged[existingIndex] = {
                ...merged[existingIndex],
                openingBalance: backendAccount.openingBalance,
                backendId: backendAccount.backendId,
              };
            } else {
              merged.push(backendAccount);
            }
          });

          return merged;
        });
      } catch (error) {
        if (!cancelled) {
          setMessage(
            error instanceof Error
              ? `Could not load bank accounts from the server: ${error.message}`
              : "Could not load bank accounts from the server.",
          );
        }
      }
    }

    void loadBackendAccounts();

    return () => {
      cancelled = true;
    };
  }, [storageReady]);

  // Load payment entries from PostgreSQL for the currently selected bank account.
  useEffect(() => {
    if (!storageReady) return;

    const backendId = accounts.find((account) => account.account === selectedAccount)?.backendId;
    if (typeof backendId !== "string" || backendId.length === 0) {
      setBackendRecords([]);
      return;
    }

    let cancelled = false;

    async function loadBackendEntries(accountId: string) {
      try {
        const book = await getFinanceAccountBook(accountId);
        if (cancelled) return;

        const records: BankRecord[] = book.entries.map((entry, index) => {
          const signedAmount = Number(entry.amount) || 0;
          const isInflow = signedAmount >= 0;
          const date = normalizeDate(entry.date);
          const reference = entry.reference || "";
          const party = entry.party || "";
          const source = entry.source || "Finance payment";

          return {
            id: `finance:${accountId}:${index}:${date}:${signedAmount}:${reference}`,
            source: "Finance",
            sourceId: `${accountId}:${index}`,
            account: selectedAccount,
            kind: isInflow ? "Money Received" : "Money Paid",
            date,
            description: source,
            party,
            reference,
            amount: Math.abs(signedAmount),
            notes: "Read-only entry loaded from the PostgreSQL account book.",
            createdAt: `${date}T00:00:00.000Z`,
            origin: "module",
          };
        });

        setBackendRecords(records);
        setMessage("");
      } catch (error) {
        if (!cancelled) {
          setBackendRecords([]);
          setMessage(
            error instanceof Error
              ? `Could not load server transactions: ${error.message}`
              : "Could not load server transactions.",
          );
        }
      }
    }

    void loadBackendEntries(backendId);
    return () => {
      cancelled = true;
    };
  }, [accounts, selectedAccount, storageReady]);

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

  const allRecords = useMemo(() => {
    // Avoid showing a second copy when a server payment is already represented
    // by an existing browser-generated module record.
    const moduleKeys = new Set(moduleRecords.map((record) => [
      record.date,
      record.party.trim().toLowerCase(),
      record.description.trim().toLowerCase(),
      record.amount.toFixed(2),
      record.reference.trim().toLowerCase(),
    ].join("|")));

    const uniqueBackendRecords = backendRecords.filter((record) => {
      const key = [
        record.date,
        record.party.trim().toLowerCase(),
        record.description.trim().toLowerCase(),
        record.amount.toFixed(2),
        record.reference.trim().toLowerCase(),
      ].join("|");
      return !moduleKeys.has(key);
    });

    return [...moduleRecords, ...uniqueBackendRecords, ...manualRecords];
  }, [backendRecords, manualRecords, moduleRecords]);
  const accountOpening = accounts.find((account) => account.account === selectedAccount)?.openingBalance ?? 0;
  const selectedRecords = useMemo(() => allRecords.filter((record) => record.account === selectedAccount), [allRecords, selectedAccount]);
  const ordered = useMemo(() => [...selectedRecords].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)), [selectedRecords]);
  const closingBalance = accountOpening + ordered.reduce((sum, record) => sum + impact(record), 0);
  const totalIn = selectedRecords.filter((record) => impact(record) > 0).reduce((sum, record) => sum + Math.abs(impact(record)), 0);
  const totalOut = selectedRecords.filter((record) => impact(record) < 0).reduce((sum, record) => sum + Math.abs(impact(record)), 0);
  const runningBalances = useMemo(() => {
    let balance = accountOpening;
    const result = new Map<string, number>();
    ordered.forEach((record) => { balance += impact(record); result.set(record.id, balance); });
    return result;
  }, [accountOpening, ordered]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...selectedRecords]
      .filter((record) => typeFilter === "All" || record.kind === typeFilter)
      .filter((record) => !fromDate || record.date >= fromDate)
      .filter((record) => !toDate || record.date <= toDate)
      .filter((record) => !query || [record.description, record.party, record.reference, record.notes, record.source, record.kind].some((value) => value.toLowerCase().includes(query)))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  }, [selectedRecords, typeFilter, fromDate, toDate, search]);

  async function addAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = accountName.trim();
    const opening = Number(openingDraft);

    if (!name || !Number.isFinite(opening) || opening < 0) {
      setMessage("Enter an account name and a valid opening balance.");
      return;
    }

    if (accounts.some((account) => account.account.toLowerCase() === name.toLowerCase())) {
      setMessage("An account with this name already exists.");
      return;
    }

    try {
      const created = await createFinanceAccount({
        name,
        kind: "bank",
        opening_balance: opening,
      });

      const newAccount: AccountOpening = {
        account: name,
        openingBalance: opening,
        backendId: created.id,
      };

      setAccounts((current) => [...current, newAccount]);
      setSelectedAccount(name);
      setAccountName("");
      setOpeningDraft("0");
      setShowAccountForm(false);
      setMessage("Bank account saved to PostgreSQL.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Could not save bank account: ${error.message}`
          : "Could not save bank account to the server.",
      );
    }
  }

  function addEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(entryAmount);
    if (!entryDate || !entryDescription.trim() || !Number.isFinite(amount) || amount <= 0) {
      setMessage("Enter a date, description and amount greater than zero.");
      return;
    }
    const now = new Date().toISOString();
    const record: ManualRecord = {
      id: `manual:${crypto.randomUUID()}`,
      source: "Manual",
      sourceId: crypto.randomUUID(),
      account: selectedAccount,
      kind: entryKind,
      date: entryDate,
      description: entryDescription.trim(),
      party: entryParty.trim(),
      reference: entryReference.trim(),
      amount,
      notes: entryNotes.trim(),
      createdAt: now,
      origin: "manual",
    };
    setManualRecords((current) => [...current, record]);
    setShowEntryForm(false);
    setEntryDescription("");
    setEntryParty("");
    setEntryReference("");
    setEntryAmount("");
    setEntryNotes("");
    setMessage("Bank transaction recorded.");
  }

  function reconcile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const counted = Number(physicalBalance);
    if (!Number.isFinite(counted) || counted < 0 || !reconcileReason.trim()) {
      setMessage("Enter the statement balance and a reason for the difference.");
      return;
    }
    const difference = Number((counted - closingBalance).toFixed(2));
    if (Math.abs(difference) < 0.005) {
      setShowReconcileForm(false);
      setMessage("Statement balance matches the book balance. No adjustment is needed.");
      return;
    }
    const now = new Date().toISOString();
    const record: ManualRecord = {
      id: `reconciliation:${crypto.randomUUID()}`,
      source: "Bank Reconciliation",
      sourceId: crypto.randomUUID(),
      account: selectedAccount,
      kind: "Bank Reconciliation",
      date: today(),
      description: difference > 0 ? "Bank statement surplus adjustment" : "Bank statement shortage adjustment",
      party: selectedAccount,
      reference: `BANK-RECON-${now.replace(/[-:.TZ]/g, "").slice(0, 14)}`,
      amount: Math.abs(difference),
      notes: `${reconcileReason.trim()} Statement balance: ${money(counted)}; book balance before adjustment: ${money(closingBalance)}.`,
      createdAt: now,
      origin: "reconciliation",
    };
    setManualRecords((current) => [...current, record]);
    setShowReconcileForm(false);
    setPhysicalBalance("");
    setReconcileReason("");
    setMessage(`Bank reconciliation adjustment recorded: ${money(Math.abs(difference))}.`);
  }

  function deleteManual(record: BankRecord) {
    if (record.origin === "module") return;
    if (!window.confirm("Delete this manually entered bank record?")) return;
    setManualRecords((current) => current.filter((item) => item.id !== record.id));
    setMessage("Bank record deleted.");
  }

  function exportCsv() {
    const rows = [
      ["Account", "Date", "Source", "Type", "Description", "Party", "Reference", "Amount", "Bank impact", "Running balance", "Profit and loss treatment", "Notes"],
      ...filtered.map((record) => [
        record.account, record.date, record.source, record.kind, record.description, record.party, record.reference,
        String(record.amount), String(impact(record)), String(runningBalances.get(record.id) ?? ""),
        isNeutralTransfer(record) ? "Balance-sheet transfer only" : record.kind === "Bank Charges" ? "Expense" : record.kind === "Bank Interest" ? "Income" : "Review classification",
        record.notes,
      ]),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `bizflow-bank-book-${today()}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppLayout>
      <main className="mx-auto max-w-[1600px] space-y-6 p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-[#8e988f]">Financials / Bank Book</p>
            <h1 className="mt-1 text-2xl font-semibold">Bank Book</h1>
            <p className="mt-1 text-sm text-[#788279]">Bank-wise transaction register with balances, references and reconciliation.</p>
          </div>
          <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} onClick={exportCsv}>Export CSV</button><button type="button" className={primaryButton} onClick={() => { setAccountName(""); setOpeningDraft("0"); setShowAccountForm((value) => !value); }}>+ Add bank account</button></div>
        </div>

        {message && <div className="flex items-center justify-between rounded-lg border border-[#303831] bg-[#151a16] px-4 py-3 text-sm text-[#8bd4a8]"><span>{message}</span><button type="button" onClick={() => setMessage("")} aria-label="Dismiss message">×</button></div>}

        <section className="rounded-2xl border border-[#285b3b] bg-gradient-to-br from-[#14271b] to-[#101512] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div><p className="text-sm text-[#a6c7b0]">BANK BALANCE</p><p className="mt-3 text-3xl font-semibold tracking-tight text-white tabular-nums">{money(closingBalance)}</p><p className="mt-1 text-xs text-[#91a99a]">{selectedAccount} · opening balance + recorded bank movements</p></div>
            <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} onClick={() => { setPhysicalBalance(closingBalance.toFixed(2)); setShowReconcileForm((value) => !value); }}>Reconcile statement</button><button type="button" className={primaryButton} onClick={() => { setEntryDate(today()); setShowEntryForm((value) => !value); }}>+ Add bank transaction</button></div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <label className="text-xs text-[#a6c7b0]">Select account<select className={`${inputClass} mt-1 min-w-[240px]`} value={selectedAccount} onChange={(e) => setSelectedAccount(e.target.value)}>{accounts.map((account) => <option key={account.account} value={account.account}>{account.account}</option>)}</select></label>
          </div>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#31533c] bg-[#102017]/70 p-4"><p className="text-xs text-[#9bb5a1]">Opening balance</p><p className="mt-2 text-lg font-semibold text-white">{money(accountOpening)}</p></div>
            <div className="rounded-xl border border-[#31533c] bg-[#102017]/70 p-4"><p className="text-xs text-[#9bb5a1]">Total bank inflow</p><p className="mt-2 text-lg font-semibold text-[#83d6a0]">{money(totalIn)}</p></div>
            <div className="rounded-xl border border-[#31533c] bg-[#102017]/70 p-4"><p className="text-xs text-[#9bb5a1]">Total bank outflow</p><p className="mt-2 text-lg font-semibold text-[#e6a08c]">{money(totalOut)}</p></div>
          </div>
          {showAccountForm && <form onSubmit={addAccount} className="mt-4 rounded-xl border border-[#31533c] bg-[#0d1510] p-4"><h2 className="text-sm font-semibold">Add bank account</h2><div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2"><label className={labelClass}>Account name *<input className={inputClass} value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="e.g. HDFC Current Account" required /></label><label className={labelClass}>Opening balance (₹) *<input className={inputClass} type="number" min="0" step="0.01" value={openingDraft} onChange={(e) => setOpeningDraft(e.target.value)} required /></label></div><div className="mt-3 flex gap-2"><button type="submit" className={primaryButton}>Save account</button><button type="button" className={secondaryButton} onClick={() => setShowAccountForm(false)}>Cancel</button></div></form>}
          {showReconcileForm && <form onSubmit={reconcile} className="mt-4 rounded-xl border border-[#31533c] bg-[#0d1510] p-4"><h2 className="text-sm font-semibold">Reconcile bank statement</h2><p className="mt-1 text-xs text-[#91a99a]">Enter the actual statement balance. Any difference is recorded as an auditable reconciliation adjustment; source transactions remain unchanged.</p><div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2"><label className={labelClass}>Statement balance (₹) *<input className={inputClass} type="number" min="0" step="0.01" value={physicalBalance} onChange={(e) => setPhysicalBalance(e.target.value)} required /></label><label className={labelClass}>Reason for difference *<input className={inputClass} value={reconcileReason} onChange={(e) => setReconcileReason(e.target.value)} required placeholder="e.g. bank fee / timing difference" /></label></div><div className="mt-3 flex gap-2"><button type="submit" className={primaryButton}>Save reconciliation</button><button type="button" className={secondaryButton} onClick={() => setShowReconcileForm(false)}>Cancel</button></div></form>}
        </section>

        {showEntryForm && <section className={cardClass}><h2 className="text-base font-semibold">Record bank transaction · {selectedAccount}</h2><form onSubmit={addEntry} className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <label className={labelClass}>Transaction type *<select className={inputClass} value={entryKind} onChange={(e) => setEntryKind(e.target.value as BankKind)}>{(["Money Received","Money Paid","Cash Deposited","Cash Withdrawn","Bank Transfer In","Bank Transfer Out","Bank Interest","Bank Charges"] as BankKind[]).map((kind) => <option key={kind}>{kind}</option>)}</select></label>
          <label className={labelClass}>Date *<input className={inputClass} type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required /></label>
          <label className={labelClass}>Amount (₹) *<input className={inputClass} type="number" min="0.01" step="0.01" value={entryAmount} onChange={(e) => setEntryAmount(e.target.value)} required /></label>
          <label className={`${labelClass} md:col-span-2 xl:col-span-3`}>Description *<input className={inputClass} value={entryDescription} onChange={(e) => setEntryDescription(e.target.value)} placeholder="Purpose or details of transaction" required /></label>
          <label className={labelClass}>Party / Account<input className={inputClass} value={entryParty} onChange={(e) => setEntryParty(e.target.value)} /></label>
          <label className={labelClass}>Reference / UTR / Cheque no.<input className={inputClass} value={entryReference} onChange={(e) => setEntryReference(e.target.value)} /></label>
          <label className={`${labelClass} md:col-span-2 xl:col-span-3`}>Notes<input className={inputClass} value={entryNotes} onChange={(e) => setEntryNotes(e.target.value)} /></label>
          <div className="md:col-span-2 xl:col-span-3 rounded-lg border border-[#303831] bg-[#0d100e] p-3 text-xs text-[#aab3aa]">{isNeutralTransfer({ kind: entryKind } as BankRecord) ? "Transfer/deposit/withdrawal: changes bank balance but is not business income or expense. Record the matching cash-side movement in Cash Book when applicable." : entryKind === "Bank Interest" ? "Bank interest is an income item." : entryKind === "Bank Charges" ? "Bank charges are an expense item." : "Receipt/payment is recorded as a bank movement. Its profit-and-loss classification should be linked to the underlying business transaction."}</div>
          <div className="md:col-span-2 xl:col-span-3 flex gap-2"><button type="submit" className={primaryButton}>Save bank transaction</button><button type="button" className={secondaryButton} onClick={() => setShowEntryForm(false)}>Cancel</button></div>
        </form></section>}

        <section className={cardClass}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-semibold">Bank Transactions</h2><p className="mt-1 text-xs text-[#788279]">{filtered.length} record(s) · module-generated entries are read-only</p></div><button type="button" className={secondaryButton} onClick={refreshModuleRecords}>Refresh module records</button></div>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"><input className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search description, party, UTR..." /><select className={inputClass} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}><option value="All">All transaction types</option>{(["Money Received","Money Paid","Cash Deposited","Cash Withdrawn","Bank Transfer In","Bank Transfer Out","Bank Interest","Bank Charges","Bank Reconciliation"] as BankKind[]).map((kind) => <option key={kind}>{kind}</option>)}</select><input className={inputClass} type="date" aria-label="From date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /><input className={inputClass} type="date" aria-label="To date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-left text-sm"><thead className="text-xs text-[#7e887f]"><tr className="border-b border-[#252b26]">{["Date","Source","Type","Description","Party / Reference","Money In","Money Out","Balance","Record"].map((heading) => <th key={heading} className="whitespace-nowrap px-3 py-3 font-medium">{heading}</th>)}</tr></thead><tbody>
            {filtered.map((record) => { const value = impact(record); return <tr key={record.id} className="border-b border-[#252b26] hover:bg-[#171d18]"><td className="whitespace-nowrap px-3 py-3">{record.date}</td><td className="px-3 py-3 text-xs">{record.source}</td><td className="px-3 py-3 text-xs">{record.kind}{isNeutralTransfer(record) && <div className="mt-1 text-[#d7bc82]">Neutral transfer</div>}</td><td className="px-3 py-3">{record.description}</td><td className="px-3 py-3"><div>{record.party || "—"}</div><div className="mt-1 text-xs text-[#788279]">{record.reference || "—"}</div></td><td className="whitespace-nowrap px-3 py-3 text-[#70d59a]">{value > 0 ? money(value) : "—"}</td><td className="whitespace-nowrap px-3 py-3 text-[#e5a08a]">{value < 0 ? money(Math.abs(value)) : "—"}</td><td className="whitespace-nowrap px-3 py-3 font-medium">{money(runningBalances.get(record.id) ?? 0)}</td><td className="px-3 py-3">{record.origin === "module" ? <span className="text-xs text-[#8bd4a8]">Automatic</span> : <button type="button" className="text-xs text-[#d99583]" onClick={() => deleteManual(record)}>Delete</button>}</td></tr>; })}
            {filtered.length === 0 && <tr><td colSpan={9} className="py-10 text-center text-sm text-[#788279]">No bank transactions match these filters.</td></tr>}
          </tbody></table></div>
        </section>

        <div className="rounded-xl border border-[#303831] bg-[#101411] p-4 text-xs leading-5 text-[#879188]"><p className="font-semibold text-[#c5cfc6]">Bank Book data rules</p><p className="mt-1">Automatic entries include only recorded bank/UPI/cheque payments with actual amounts from Customer and Supplier ledgers, and recorded bank-method movements from Other Profits. Brokerage receipts do not currently store a payment method, so they are not assigned to a bank account automatically.</p><p className="mt-1">Investment principal and principal returned are bank movements, not profit or loss. Cash deposits, withdrawals and bank transfers affect account balances only; they must not be treated as income or expenses. Trading and Jewellery payment capture is still required before they can feed this register.</p><p className="mt-1">Automatic module records are shown under a single default account until account allocation is captured in the originating modules. Assigning individual transactions to the correct bank account is a later integration requirement; do not interpret the default account as a verified account mapping.</p></div>
      </main>
    </AppLayout>
  );
}
