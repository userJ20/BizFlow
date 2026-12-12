
"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";

type LedgerEntry = {
  id: string;
  date: string;
  reference: string;
  description: string;
  debit: number;
  credit: number;
};

type AuditRecord = {
  id: string;
  supplierId: string;
  supplierName: string;
  action: "Created" | "Edited" | "Deleted";
  reference: string;
  timestamp: string;
  before?: LedgerEntry;
  after?: LedgerEntry;
};

type Supplier = {
  id: string;
  name: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  openingBalance: number;
  entries: LedgerEntry[];
};

const STORAGE_KEY = "bizflow.suppliers.v1";

const money = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);

const balanceOf = (supplier: Supplier) =>
  supplier.openingBalance +
  supplier.entries.reduce(
    (total, entry) => total + entry.debit - entry.credit,
    0
  );

export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [storageReady, setStorageReady] = useState(false);
  const [storageWritable, setStorageWritable] = useState(false);
  const [message, setMessage] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [gstin, setGstin] = useState("");
  const [address, setAddress] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");

  const [showEntryForm, setShowEntryForm] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [auditLog, setAuditLog] = useState<AuditRecord[]>([]);
  const [entryDate, setEntryDate] = useState("");

  useEffect(() => {
    setEntryDate(new Date().toISOString().slice(0, 10));
  }, []);
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [debit, setDebit] = useState("");
  const [credit, setCredit] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);

      if (saved) {
        const parsed: unknown = JSON.parse(saved);

        if (
          typeof parsed === "object" &&
          parsed !== null &&
          "suppliers" in parsed &&
          Array.isArray(parsed.suppliers)
        ) {
          const valid = parsed.suppliers.every(
            (supplier: Supplier) =>
              typeof supplier.id === "string" &&
              typeof supplier.name === "string" &&
              typeof supplier.phone === "string" &&
              typeof supplier.email === "string" &&
              typeof supplier.gstin === "string" &&
              typeof supplier.address === "string" &&
              typeof supplier.openingBalance === "number" &&
              Array.isArray(supplier.entries)
          );

          if (!valid) {
            setMessage("Saved supplier data is invalid. It has not been overwritten.");
            return;
          }

          setSuppliers(parsed.suppliers as Supplier[]);

          if ("auditLog" in parsed && Array.isArray(parsed.auditLog)) {
            setAuditLog(parsed.auditLog as AuditRecord[]);
          }

          if (
            "selectedId" in parsed &&
            (typeof parsed.selectedId === "string" ||
              parsed.selectedId === null)
          ) {
            setSelectedId(parsed.selectedId);
          }
        } else {
          setMessage("Saved supplier data has an unexpected format. It has not been overwritten.");
          return;
        }
      }

      setStorageWritable(true);
    } catch {
      setMessage("Could not load supplier data from browser storage.");
    } finally {
      setStorageReady(true);
    }
  }, []);

  useEffect(() => {
    if (!storageReady || !storageWritable) return;

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ suppliers, selectedId, auditLog })
      );
    } catch {
      setMessage("Could not save supplier data. Browser storage may be unavailable.");
    }
  }, [suppliers, selectedId, auditLog, storageReady, storageWritable]);

  const selectedSupplier = suppliers.find(
    (supplier) => supplier.id === selectedId
  );

  const filteredSuppliers = useMemo(() => {
    const query = search.trim().toLowerCase();

    return suppliers.filter(
      (supplier) =>
        supplier.name.toLowerCase().includes(query) ||
        supplier.phone.toLowerCase().includes(query)
    );
  }, [suppliers, search]);

  const totalPayables = suppliers.reduce(
    (total, supplier) => total + Math.max(0, balanceOf(supplier)),
    0
  );

  const totalAdvances = suppliers.reduce(
    (total, supplier) => total + Math.max(0, -balanceOf(supplier)),
    0
  );

  function createSupplier(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const balance = Number(openingBalance);

    if (!name.trim() || !phone.trim()) {
      setMessage("Supplier name and phone number are required.");
      return;
    }

    if (!Number.isFinite(balance)) {
      setMessage("Enter a valid opening balance.");
      return;
    }

    if (
      suppliers.some(
        (supplier) =>
          supplier.phone.trim() === phone.trim()
      )
    ) {
      setMessage("A supplier with this phone number already exists.");
      return;
    }

    const supplier: Supplier = {
      id: crypto.randomUUID(),
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      gstin: gstin.trim().toUpperCase(),
      address: address.trim(),
      openingBalance: balance,
      entries: [],
    };

    setSuppliers((current) => [...current, supplier]);
    setSelectedId(supplier.id);
    setShowForm(false);

    setName("");
    setPhone("");
    setEmail("");
    setGstin("");
    setAddress("");
    setOpeningBalance("0");
    setMessage("Supplier created successfully.");
  }

  function addLedgerEntry(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedSupplier || !description.trim()) {
      setMessage("Select a supplier and enter a description.");
      return;
    }

    const normalizedReference = reference.trim().toLowerCase();

    if (!normalizedReference) {
      setMessage("Transaction reference number is required.");
      return;
    }

    const debitValue = Number(debit || 0);
    const creditValue = Number(credit || 0);

    if (
      !Number.isFinite(debitValue) ||
      !Number.isFinite(creditValue) ||
      debitValue < 0 ||
      creditValue < 0 ||
      (debitValue === 0 && creditValue === 0)
    ) {
      setMessage("Enter a valid debit amount, credit amount, or both.");
      return;
    }

    const existingEntry = editingEntryId
      ? selectedSupplier.entries.find((entry) => entry.id === editingEntryId)
      : undefined;

    if (editingEntryId && !existingEntry) {
      setMessage("The transaction could not be found. Refresh and try again.");
      return;
    }

    const duplicateReference = selectedSupplier.entries.some(
      (entry) =>
        entry.id !== editingEntryId &&
        entry.reference.trim().toLowerCase() === normalizedReference
    );

    if (duplicateReference) {
      setMessage(
        "This reference number already exists for this supplier. Use a different reference number."
      );
      return;
    }

    const entry: LedgerEntry = {
      id: existingEntry?.id ?? crypto.randomUUID(),
      date: entryDate,
      reference: reference.trim(),
      description: description.trim(),
      debit: debitValue,
      credit: creditValue,
    };

    setSuppliers((current) =>
      current.map((supplier) =>
        supplier.id === selectedSupplier.id
          ? {
              ...supplier,
              entries: existingEntry
                ? supplier.entries.map((item) =>
                    item.id === editingEntryId ? entry : item
                  )
                : [...supplier.entries, entry],
            }
          : supplier
      )
    );

    setAuditLog((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        supplierId: selectedSupplier.id,
        supplierName: selectedSupplier.name,
        action: existingEntry ? "Edited" : "Created",
        reference: entry.reference,
        timestamp: new Date().toISOString(),
        ...(existingEntry ? { before: { ...existingEntry } } : {}),
        after: { ...entry },
      },
    ]);

    setShowEntryForm(false);
    setEditingEntryId(null);
    setReference("");
    setDescription("");
    setDebit("");
    setCredit("");
    setMessage(existingEntry ? "Ledger entry updated." : "Ledger entry added.");
  }

  function startEditingEntry(entry: LedgerEntry) {
    setEditingEntryId(entry.id);
    setEntryDate(entry.date);
    setReference(entry.reference);
    setDescription(entry.description);
    setDebit(String(entry.debit));
    setCredit(String(entry.credit));
    setMessage("");
    setShowEntryForm(true);
  }

  function deleteLedgerEntry(entry: LedgerEntry) {
    if (!selectedSupplier) return;

    const confirmed = window.confirm(
      `Delete transaction ${entry.reference} (${money(entry.debit - entry.credit)})? This action will be recorded in the audit history.`
    );

    if (!confirmed) return;

    setSuppliers((current) =>
      current.map((supplier) =>
        supplier.id === selectedSupplier.id
          ? {
              ...supplier,
              entries: supplier.entries.filter((item) => item.id !== entry.id),
            }
          : supplier
      )
    );

    setAuditLog((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        supplierId: selectedSupplier.id,
        supplierName: selectedSupplier.name,
        action: "Deleted",
        reference: entry.reference,
        timestamp: new Date().toISOString(),
        before: { ...entry },
      },
    ]);

    if (editingEntryId === entry.id) {
      setShowEntryForm(false);
      setEditingEntryId(null);
    }

    setMessage("Transaction deleted and recorded in audit history.");
  }

  const cardClass =
    "rounded-xl border border-[#252b26] bg-[#111512] p-5";

  const inputClass =
    "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";

  const buttonClass =
    "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#318c5b]";

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1600px] p-7">
        {!storageReady && (
          <p className="mb-4 text-xs text-[#8e988f]">
            Loading supplier records...
          </p>
        )}

        <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm text-[#8e988f]">Workspace / Suppliers</p>
            <h1 className="mt-1 text-2xl font-semibold">Suppliers</h1>
            <p className="mt-1 text-sm text-[#788279]">
              Manage supplier information, balances and individual ledgers.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowForm(true);
              setMessage("");
            }}
            className={buttonClass}
          >
            + Add Supplier
          </button>
        </div>

        {message && (
          <div className="mb-5 flex justify-between rounded-lg border border-[#303831] bg-[#151a16] px-4 py-3 text-sm text-[#8bd4a8]">
            {message}
            <button onClick={() => setMessage("")}>×</button>
          </div>
        )}

        <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className={cardClass}>
            <p className="text-xs text-[#939d94]">Total Suppliers</p>
            <p className="mt-3 text-2xl font-semibold">{suppliers.length}</p>
          </div>
          <div className={cardClass}>
            <p className="text-xs text-[#939d94]">Supplier Payables</p>
            <p className="mt-3 text-2xl font-semibold text-[#70d59a]">
              {money(totalPayables)}
            </p>
          </div>
          <div className={cardClass}>
            <p className="text-xs text-[#939d94]">Supplier Advances</p>
            <p className="mt-3 text-2xl font-semibold text-[#e5c46c]">
              {money(totalAdvances)}
            </p>
          </div>
        </section>

        {showForm && (
          <form onSubmit={createSupplier} className={`${cardClass} mb-6`}>
            <h2 className="text-base font-semibold">New Supplier</h2>

            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              <label className="text-xs text-[#aab3aa]">
                Supplier Name *
                <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name or business name" required />
              </label>

              <label className="text-xs text-[#aab3aa]">
                Phone Number *
                <input className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone number" required />
              </label>

              <label className="text-xs text-[#aab3aa]">
                Email
                <input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" />
              </label>

              <label className="text-xs text-[#aab3aa]">
                GSTIN
                <input className={inputClass} value={gstin} onChange={(e) => setGstin(e.target.value)} placeholder="GST identification number" />
              </label>

              <label className="text-xs text-[#aab3aa]">
                Opening Balance (₹)
                <input className={inputClass} type="number" step="0.01" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} />
              </label>

              <label className="text-xs text-[#aab3aa]">
                Address
                <input className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Business address" />
              </label>
            </div>

            <div className="mt-5 flex gap-3">
              <button type="submit" className={buttonClass}>Save Supplier</button>
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-[#303831] px-4 py-2.5 text-sm text-[#aab3aa]">Cancel</button>
            </div>
          </form>
        )}

        <section className="grid grid-cols-1 gap-5 xl:grid-cols-5">
          <div className={`${cardClass} xl:col-span-2`}>
            <h2 className="text-base font-semibold">Supplier Directory</h2>

            <input
              className={inputClass}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or phone..."
            />

            <div className="mt-4 space-y-2">
              {filteredSuppliers.map((supplier) => (
                <button
                  key={supplier.id}
                  onClick={() => setSelectedId(supplier.id)}
                  className={`w-full rounded-lg border p-4 text-left transition ${
                    selectedId === supplier.id
                      ? "border-[#389966] bg-[#17251b]"
                      : "border-[#252b26] hover:bg-[#171d18]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">{supplier.name}</p>
                    <span className="text-xs text-[#70d59a]">
                      {money(balanceOf(supplier))}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#788279]">{supplier.phone}</p>
                </button>
              ))}

              {filteredSuppliers.length === 0 && (
                <p className="py-8 text-center text-sm text-[#788279]">
                  No suppliers found.
                </p>
              )}
            </div>
          </div>

          <div className={`${cardClass} xl:col-span-3`}>
            {selectedSupplier ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#788279]">Supplier Profile</p>
                    <h2 className="mt-1 text-xl font-semibold">
                      {selectedSupplier.name}
                    </h2>
                    <p className="mt-1 text-xs text-[#8e988f]">
                      {selectedSupplier.phone}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setEditingEntryId(null);
                      setReference("");
                      setDescription("");
                      setDebit("");
                      setCredit("");
                      setMessage("");
                      setShowEntryForm(true);
                    }}
                    className={buttonClass}
                  >
                    + Ledger Entry
                  </button>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-[#0d100e] p-3">
                    <p className="text-xs text-[#788279]">Email</p>
                    <p className="mt-1 break-all text-sm">{selectedSupplier.email || "—"}</p>
                  </div>
                  <div className="rounded-lg bg-[#0d100e] p-3">
                    <p className="text-xs text-[#788279]">GSTIN</p>
                    <p className="mt-1 text-sm">{selectedSupplier.gstin || "—"}</p>
                  </div>
                  <div className="rounded-lg bg-[#0d100e] p-3 sm:col-span-2">
                    <p className="text-xs text-[#788279]">Address</p>
                    <p className="mt-1 text-sm">{selectedSupplier.address || "—"}</p>
                  </div>
                </div>

                <div className="mt-5 rounded-lg border border-[#303831] bg-[#0d100e] p-4">
                  <p className="text-xs text-[#788279]">Current Balance</p>
                  <p className="mt-2 text-2xl font-semibold text-[#70d59a]">
                    {money(balanceOf(selectedSupplier))}
                  </p>
                  <p className="mt-1 text-xs text-[#788279]">
                    Positive = you owe the supplier. Negative = supplier owes you (advance).
                  </p>
                </div>

                {showEntryForm && (
                  <form onSubmit={addLedgerEntry} className="mt-5 rounded-lg border border-[#303831] p-4">
                    <h3 className="text-sm font-semibold">{editingEntryId ? "Edit Ledger Entry" : "New Ledger Entry"}</h3>

                    {message && (
                      <p className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400" role="alert">
                        {message}
                      </p>
                    )}

                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="text-xs text-[#aab3aa]">
                        Date
                        <input className={inputClass} type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required />
                      </label>
                      <label className="text-xs text-[#aab3aa]">
                        Reference
                        <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Invoice or transaction ID" required />
                      </label>
                      <label className="text-xs text-[#aab3aa] sm:col-span-2">
                        Description
                        <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Diamond sale" required />
                      </label>
                      <label className="text-xs text-[#aab3aa]">
                        Purchase / Debit (₹)
                        <input className={inputClass} type="number" min="0" step="0.01" value={debit} onChange={(e) => setDebit(e.target.value)} />
                      </label>
                      <label className="text-xs text-[#aab3aa]">
                        Payment / Credit (₹)
                        <input className={inputClass} type="number" min="0" step="0.01" value={credit} onChange={(e) => setCredit(e.target.value)} />
                      </label>
                    </div>

                    <p className="mt-3 text-xs text-[#788279]">
                      Purchase / debit increases the amount payable. Payment / credit reduces it.
                    </p>

                    <div className="mt-4 flex flex-wrap gap-2">
                      <button className={buttonClass} type="submit">
                        {editingEntryId ? "Update Ledger Entry" : "Save Ledger Entry"}
                      </button>
                      <button
                        className="rounded-lg border border-[#303831] px-4 py-2.5 text-sm text-[#aab3aa]"
                        type="button"
                        onClick={() => {
                          setShowEntryForm(false);
                          setEditingEntryId(null);
                          setMessage("");
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                <div className="mt-6">
                  <h3 className="text-sm font-semibold">Supplier Ledger</h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#151a16] text-[#7e887f]">
                        <tr>
                          <th className="px-3 py-3">Date</th>
                          <th className="px-3 py-3">Reference / Description</th>
                          <th className="px-3 py-3 text-right">Debit</th>
                          <th className="px-3 py-3 text-right">Credit</th>
                          <th className="px-3 py-3 text-right">Balance</th>
                          <th className="px-3 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-t border-[#252b26]">
                          <td className="px-3 py-3">—</td>
                          <td className="px-3 py-3">Opening Balance</td>
                          <td className="px-3 py-3 text-right">{money(Math.max(0, selectedSupplier.openingBalance))}</td>
                          <td className="px-3 py-3 text-right">{money(Math.max(0, -selectedSupplier.openingBalance))}</td>
                          <td className="px-3 py-3 text-right">{money(selectedSupplier.openingBalance)}</td>
                        </tr>
                        {selectedSupplier.entries.reduce(
                          (rows, entry, index) => {
                            const previous = index === 0
                              ? selectedSupplier.openingBalance
                              : selectedSupplier.openingBalance +
                                selectedSupplier.entries
                                  .slice(0, index)
                                  .reduce((sum, item) => sum + item.debit - item.credit, 0);
                            const balance = previous + entry.debit - entry.credit;
                            rows.push(
                              <tr key={entry.id} className="border-t border-[#252b26]">
                                <td className="whitespace-nowrap px-3 py-3">{entry.date}</td>
                                <td className="px-3 py-3">
                                  <p>{entry.description}</p>
                                  <p className="mt-1 text-[#788279]">{entry.reference || "—"}</p>
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right">{money(entry.debit)}</td>
                                <td className="whitespace-nowrap px-3 py-3 text-right">{money(entry.credit)}</td>
                                <td className="whitespace-nowrap px-3 py-3 text-right">{money(balance)}</td>
                                <td className="whitespace-nowrap px-3 py-3 text-right">
                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      className="text-[#70d59a] hover:underline"
                                      onClick={() => startEditingEntry(entry)}
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      className="text-red-400 hover:underline"
                                      onClick={() => deleteLedgerEntry(entry)}
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                            return rows;
                          },
                          [] as React.ReactNode[]
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="mt-8">
                  <h3 className="text-sm font-semibold">Transaction Audit History</h3>
                  <div className="mt-3 space-y-2">
                    {auditLog.filter((item) => item.supplierId === selectedSupplier.id).length === 0 ? (
                      <p className="text-xs text-[#788279]">No audit history yet. New transactions and future changes will appear here.</p>
                    ) : (
                      auditLog
                        .filter((item) => item.supplierId === selectedSupplier.id)
                        .slice()
                        .reverse()
                        .map((item) => (
                          <div key={item.id} className="rounded-lg border border-[#252b26] bg-[#0d100e] p-3 text-xs">
                            <div className="flex flex-wrap justify-between gap-2">
                              <span className={
                                item.action === "Deleted"
                                  ? "font-semibold text-red-400"
                                  : item.action === "Edited"
                                    ? "font-semibold text-amber-300"
                                    : "font-semibold text-[#70d59a]"
                              }>
                                {item.action} · {item.reference}
                              </span>
                              <span className="text-[#788279]">
                                {new Date(item.timestamp).toLocaleString("en-IN")}
                              </span>
                            </div>
                            {item.before && (
                              <p className="mt-2 text-[#aab3aa]">
                                Before: {item.before.description} · Debit {money(item.before.debit)} · Credit {money(item.before.credit)}
                              </p>
                            )}
                            {item.after && (
                              <p className="mt-1 text-[#aab3aa]">
                                {item.action === "Edited" ? "After" : "Details"}: {item.after.description} · Debit {money(item.after.debit)} · Credit {money(item.after.credit)}
                              </p>
                            )}
                          </div>
                        ))
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="flex min-h-[350px] items-center justify-center text-center">
                <div>
                  <p className="text-base font-medium">Select a supplier</p>
                  <p className="mt-2 text-sm text-[#788279]">
                    Choose a supplier from the directory to view their profile and ledger.
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </AppLayout>
  );
}
