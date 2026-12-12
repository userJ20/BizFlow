"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";

type EntryKind = "manual" | "purchase" | "payment";

type LedgerEntry = {
  id: string;
  date: string;
  dueDate?: string;
  reference: string;
  description: string;
  debit: number;
  credit: number;
  kind?: EntryKind;
  paymentMethod?: string;
  purchaseCategory?: string;
};

type SupplierDocument = {
  id: string;
  name: string;
  type: string;
  size: number;
  addedAt: string;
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
  businessDetails?: string;
  notes?: string;
  documents?: SupplierDocument[];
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
  supplier.entries.reduce((total, entry) => total + entry.debit - entry.credit, 0);

const inputClass =
  "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";
const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const buttonClass =
  "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#318c5b]";
const secondaryButtonClass =
  "rounded-lg border border-[#303831] px-4 py-2.5 text-sm text-[#aab3aa] hover:bg-[#171d18]";

function isValidSupplier(value: unknown): value is Supplier {
  if (!value || typeof value !== "object") return false;
  const supplier = value as Supplier;
  return (
    typeof supplier.id === "string" &&
    typeof supplier.name === "string" &&
    typeof supplier.phone === "string" &&
    typeof supplier.email === "string" &&
    typeof supplier.gstin === "string" &&
    typeof supplier.address === "string" &&
    typeof supplier.openingBalance === "number" &&
    Array.isArray(supplier.entries)
  );
}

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
  const [businessDetails, setBusinessDetails] = useState("");
  const [notes, setNotes] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");

  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [profileDraft, setProfileDraft] = useState({
    name: "", phone: "", email: "", gstin: "", address: "", businessDetails: "", notes: "",
  });

  const [showEntryForm, setShowEntryForm] = useState(false);
  const [entryMode, setEntryMode] = useState<"manual" | "purchase" | "payment">("manual");
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [auditLog, setAuditLog] = useState<AuditRecord[]>([]);
  const [entryDate, setEntryDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [debit, setDebit] = useState("");
  const [credit, setCredit] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Bank Transfer");
  const [purchaseCategory, setPurchaseCategory] = useState("Diamond purchase");

  useEffect(() => {
    setEntryDate(new Date().toISOString().slice(0, 10));
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (
          typeof parsed !== "object" ||
          parsed === null ||
          !("suppliers" in parsed) ||
          !Array.isArray(parsed.suppliers)
        ) {
          setMessage("Saved supplier data has an unexpected format. It has not been overwritten.");
          return;
        }

        if (!parsed.suppliers.every(isValidSupplier)) {
          setMessage("Saved supplier data is invalid. It has not been overwritten.");
          return;
        }

        // Add optional fields in memory only; old v1 records remain compatible.
        const normalized = parsed.suppliers.map((supplier) => ({
          ...supplier,
          businessDetails: supplier.businessDetails ?? "",
          notes: supplier.notes ?? "",
          documents: Array.isArray(supplier.documents) ? supplier.documents : [],
          entries: supplier.entries.map((entry) => ({
            ...entry,
            kind: entry.kind ?? "manual",
          })),
        }));
        setSuppliers(normalized);

        if ("auditLog" in parsed && Array.isArray(parsed.auditLog)) {
          setAuditLog(parsed.auditLog as AuditRecord[]);
        }
        if (
          "selectedId" in parsed &&
          (typeof parsed.selectedId === "string" || parsed.selectedId === null)
        ) {
          setSelectedId(parsed.selectedId);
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
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ suppliers, selectedId, auditLog }));
    } catch {
      setMessage("Could not save supplier data. Browser storage may be unavailable.");
    }
  }, [suppliers, selectedId, auditLog, storageReady, storageWritable]);

  const selectedSupplier = suppliers.find((supplier) => supplier.id === selectedId);

  const filteredSuppliers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return suppliers.filter(
      (supplier) =>
        supplier.name.toLowerCase().includes(query) ||
        supplier.phone.toLowerCase().includes(query) ||
        supplier.email.toLowerCase().includes(query)
    );
  }, [suppliers, search]);

  const totalPayables = suppliers.reduce(
    (total, supplier) => total + Math.max(0, balanceOf(supplier)), 0
  );
  const totalAdvances = suppliers.reduce(
    (total, supplier) => total + Math.max(0, -balanceOf(supplier)), 0
  );

  function resetSupplierForm() {
    setName(""); setPhone(""); setEmail(""); setGstin(""); setAddress("");
    setBusinessDetails(""); setNotes(""); setOpeningBalance("0");
  }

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
    if (suppliers.some((supplier) => supplier.phone.trim() === phone.trim())) {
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
      businessDetails: businessDetails.trim(),
      notes: notes.trim(),
      documents: [],
      openingBalance: balance,
      entries: [],
    };
    setSuppliers((current) => [...current, supplier]);
    setSelectedId(supplier.id);
    setShowForm(false);
    resetSupplierForm();
    setMessage("Supplier created successfully.");
  }

  function openProfileEditor(supplier: Supplier) {
    setProfileDraft({
      name: supplier.name,
      phone: supplier.phone,
      email: supplier.email,
      gstin: supplier.gstin,
      address: supplier.address,
      businessDetails: supplier.businessDetails ?? "",
      notes: supplier.notes ?? "",
    });
    setShowProfileEditor(true);
    setMessage("");
  }

  function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSupplier) return;
    if (!profileDraft.name.trim() || !profileDraft.phone.trim()) {
      setMessage("Supplier name and phone number are required.");
      return;
    }
    if (
      suppliers.some(
        (supplier) =>
          supplier.id !== selectedSupplier.id &&
          supplier.phone.trim() === profileDraft.phone.trim()
      )
    ) {
      setMessage("Another supplier already uses this phone number.");
      return;
    }
    setSuppliers((current) =>
      current.map((supplier) =>
        supplier.id === selectedSupplier.id
          ? {
              ...supplier,
              name: profileDraft.name.trim(),
              phone: profileDraft.phone.trim(),
              email: profileDraft.email.trim(),
              gstin: profileDraft.gstin.trim().toUpperCase(),
              address: profileDraft.address.trim(),
              businessDetails: profileDraft.businessDetails.trim(),
              notes: profileDraft.notes.trim(),
            }
          : supplier
      )
    );
    setShowProfileEditor(false);
    setMessage("Supplier profile updated.");
  }

  function openEntryForm(mode: "manual" | "purchase" | "payment") {
    setEntryMode(mode);
    setEditingEntryId(null);
    setEntryDate(new Date().toISOString().slice(0, 10));
    setDueDate("");
    setReference("");
    setDescription("");
    setDebit("");
    setCredit("");
    setPaymentMethod("Bank Transfer");
    setPurchaseCategory("Diamond purchase");
    setMessage("");
    setShowEntryForm(true);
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
    if (entryMode === "purchase" && (debitValue <= 0 || creditValue !== 0)) {
      setMessage("A purchase must have a debit amount only.");
      return;
    }
    if (entryMode === "payment" && (creditValue <= 0 || debitValue !== 0)) {
      setMessage("A payment must have a credit amount only.");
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
      setMessage("This reference number already exists for this supplier. Use a different reference number.");
      return;
    }

    const entry: LedgerEntry = {
      id: existingEntry?.id ?? crypto.randomUUID(),
      date: entryDate,
      ...(dueDate ? { dueDate } : {}),
      reference: reference.trim(),
      description: description.trim(),
      debit: debitValue,
      credit: creditValue,
      kind: entryMode,
      ...(entryMode === "payment" ? { paymentMethod } : {}),
      ...(entryMode === "purchase" ? { purchaseCategory } : {}),
    };

    setSuppliers((current) =>
      current.map((supplier) =>
        supplier.id === selectedSupplier.id
          ? {
              ...supplier,
              entries: existingEntry
                ? supplier.entries.map((item) => item.id === editingEntryId ? entry : item)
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
    setMessage(existingEntry ? "Ledger entry updated." : `${entryMode === "purchase" ? "Purchase" : entryMode === "payment" ? "Payment" : "Ledger entry"} recorded.`);
  }

  function startEditingEntry(entry: LedgerEntry) {
    setEditingEntryId(entry.id);
    setEntryMode(entry.kind ?? "manual");
    setEntryDate(entry.date);
    setDueDate(entry.dueDate ?? "");
    setReference(entry.reference);
    setDescription(entry.description);
    setDebit(String(entry.debit));
    setCredit(String(entry.credit));
    setPaymentMethod(entry.paymentMethod ?? "Bank Transfer");
    setPurchaseCategory(entry.purchaseCategory ?? "Diamond purchase");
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
          ? { ...supplier, entries: supplier.entries.filter((item) => item.id !== entry.id) }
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

  function addDocument(event: React.ChangeEvent<HTMLInputElement>) {
    if (!selectedSupplier || !event.target.files?.length) return;
    const files = Array.from(event.target.files);
    const additions: SupplierDocument[] = files.map((file) => ({
      id: crypto.randomUUID(),
      name: file.name,
      type: file.type || "Unknown file type",
      size: file.size,
      addedAt: new Date().toISOString(),
    }));
    setSuppliers((current) =>
      current.map((supplier) =>
        supplier.id === selectedSupplier.id
          ? { ...supplier, documents: [...(supplier.documents ?? []), ...additions] }
          : supplier
      )
    );
    setMessage(`${additions.length} document record(s) added. File contents are not uploaded in this prototype.`);
    event.target.value = "";
  }

  function removeDocument(documentId: string) {
    if (!selectedSupplier) return;
    setSuppliers((current) =>
      current.map((supplier) =>
        supplier.id === selectedSupplier.id
          ? { ...supplier, documents: (supplier.documents ?? []).filter((doc) => doc.id !== documentId) }
          : supplier
      )
    );
  }

  const purchases = selectedSupplier?.entries.filter((entry) => entry.kind === "purchase") ?? [];
  const payments = selectedSupplier?.entries.filter((entry) => entry.kind === "payment") ?? [];
  const manualEntries = selectedSupplier?.entries.filter((entry) => !entry.kind || entry.kind === "manual") ?? [];

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1600px] p-7">
        {!storageReady && <p className="mb-4 text-xs text-[#8e988f]">Loading supplier records...</p>}

        <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm text-[#8e988f]">Workspace / Suppliers</p>
            <h1 className="mt-1 text-2xl font-semibold">Suppliers</h1>
            <p className="mt-1 text-sm text-[#788279]">Manage supplier profiles, purchases, payments, balances and individual ledgers.</p>
          </div>
          <button type="button" onClick={() => { setShowForm(true); setMessage(""); }} className={buttonClass}>
            + Add Supplier
          </button>
        </div>

        {message && (
          <div className="mb-5 flex justify-between gap-3 rounded-lg border border-[#303831] bg-[#151a16] px-4 py-3 text-sm text-[#8bd4a8]">
            <span>{message}</span>
            <button type="button" onClick={() => setMessage("")} aria-label="Dismiss message">×</button>
          </div>
        )}

        <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className={cardClass}><p className="text-xs text-[#939d94]">Total Suppliers</p><p className="mt-3 text-2xl font-semibold">{suppliers.length}</p></div>
          <div className={cardClass}><p className="text-xs text-[#939d94]">Supplier Payables</p><p className="mt-3 text-2xl font-semibold text-[#70d59a]">{money(totalPayables)}</p></div>
          <div className={cardClass}><p className="text-xs text-[#939d94]">Supplier Advances</p><p className="mt-3 text-2xl font-semibold text-[#e5c46c]">{money(totalAdvances)}</p></div>
        </section>

        {showForm && (
          <form onSubmit={createSupplier} className={`${cardClass} mb-6`}>
            <h2 className="text-base font-semibold">New Supplier</h2>
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              <label className="text-xs text-[#aab3aa]">Supplier Name *<input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name or business name" required /></label>
              <label className="text-xs text-[#aab3aa]">Phone Number *<input className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone number" required /></label>
              <label className="text-xs text-[#aab3aa]">Email<input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" /></label>
              <label className="text-xs text-[#aab3aa]">GSTIN<input className={inputClass} value={gstin} onChange={(e) => setGstin(e.target.value)} placeholder="GST identification number" /></label>
              <label className="text-xs text-[#aab3aa]">Opening Balance (₹)<input className={inputClass} type="number" step="0.01" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} /></label>
              <label className="text-xs text-[#aab3aa]">Address<input className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Business address" /></label>
              <label className="text-xs text-[#aab3aa] md:col-span-2 xl:col-span-3">Business Details<textarea className={inputClass} rows={2} value={businessDetails} onChange={(e) => setBusinessDetails(e.target.value)} placeholder="Company name, business type, contact person, etc." /></label>
              <label className="text-xs text-[#aab3aa] md:col-span-2 xl:col-span-3">Profile Notes<textarea className={inputClass} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Special instructions or relationship notes" /></label>
            </div>
            <div className="mt-5 flex gap-3">
              <button type="submit" className={buttonClass}>Save Supplier</button>
              <button type="button" onClick={() => { setShowForm(false); resetSupplierForm(); }} className={secondaryButtonClass}>Cancel</button>
            </div>
          </form>
        )}

        <section className="grid grid-cols-1 gap-5 xl:grid-cols-5">
          <div className={`${cardClass} xl:col-span-2`}>
            <h2 className="text-base font-semibold">Supplier Directory</h2>
            <input className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, phone or email..." />
            <div className="mt-4 space-y-2">
              {filteredSuppliers.map((supplier) => (
                <button key={supplier.id} type="button" onClick={() => { setSelectedId(supplier.id); setShowProfileEditor(false); setShowEntryForm(false); }} className={`w-full rounded-lg border p-4 text-left transition ${selectedId === supplier.id ? "border-[#389966] bg-[#17251b]" : "border-[#252b26] hover:bg-[#171d18]"}`}>
                  <div className="flex items-center justify-between gap-2"><p className="text-sm font-medium">{supplier.name}</p><span className="text-xs text-[#70d59a]">{money(balanceOf(supplier))}</span></div>
                  <p className="mt-1 text-xs text-[#788279]">{supplier.phone}</p>
                </button>
              ))}
              {filteredSuppliers.length === 0 && <p className="py-8 text-center text-sm text-[#788279]">No suppliers found.</p>}
            </div>
          </div>

          <div className={`${cardClass} xl:col-span-3`}>
            {selectedSupplier ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#788279]">Supplier Profile</p>
                    <h2 className="mt-1 text-xl font-semibold">{selectedSupplier.name}</h2>
                    <p className="mt-1 text-xs text-[#8e988f]">{selectedSupplier.phone}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => openProfileEditor(selectedSupplier)} className={secondaryButtonClass}>Edit Profile</button>
                    <button type="button" onClick={() => openEntryForm("manual")} className={secondaryButtonClass}>+ Ledger Entry</button>
                    <button type="button" onClick={() => openEntryForm("purchase")} className={buttonClass}>+ Record Purchase</button>
                    <button type="button" onClick={() => openEntryForm("payment")} className={buttonClass}>+ Record Payment</button>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-[#0d100e] p-3"><p className="text-xs text-[#788279]">Email</p><p className="mt-1 break-all text-sm">{selectedSupplier.email || "—"}</p></div>
                  <div className="rounded-lg bg-[#0d100e] p-3"><p className="text-xs text-[#788279]">GSTIN</p><p className="mt-1 text-sm">{selectedSupplier.gstin || "—"}</p></div>
                  <div className="rounded-lg bg-[#0d100e] p-3 sm:col-span-2"><p className="text-xs text-[#788279]">Address</p><p className="mt-1 text-sm whitespace-pre-wrap">{selectedSupplier.address || "—"}</p></div>
                  <div className="rounded-lg bg-[#0d100e] p-3 sm:col-span-2"><p className="text-xs text-[#788279]">Business Details</p><p className="mt-1 text-sm whitespace-pre-wrap">{selectedSupplier.businessDetails || "—"}</p></div>
                  <div className="rounded-lg bg-[#0d100e] p-3 sm:col-span-2"><p className="text-xs text-[#788279]">Notes</p><p className="mt-1 text-sm whitespace-pre-wrap">{selectedSupplier.notes || "—"}</p></div>
                </div>

                {showProfileEditor && (
                  <form onSubmit={saveProfile} className="mt-5 rounded-lg border border-[#303831] p-4">
                    <h3 className="text-sm font-semibold">Edit Supplier Profile</h3>
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="text-xs text-[#aab3aa]">Supplier Name *<input className={inputClass} value={profileDraft.name} onChange={(e) => setProfileDraft({ ...profileDraft, name: e.target.value })} required /></label>
                      <label className="text-xs text-[#aab3aa]">Phone Number *<input className={inputClass} value={profileDraft.phone} onChange={(e) => setProfileDraft({ ...profileDraft, phone: e.target.value })} required /></label>
                      <label className="text-xs text-[#aab3aa]">Email<input className={inputClass} type="email" value={profileDraft.email} onChange={(e) => setProfileDraft({ ...profileDraft, email: e.target.value })} /></label>
                      <label className="text-xs text-[#aab3aa]">GSTIN<input className={inputClass} value={profileDraft.gstin} onChange={(e) => setProfileDraft({ ...profileDraft, gstin: e.target.value })} /></label>
                      <label className="text-xs text-[#aab3aa] sm:col-span-2">Address<textarea className={inputClass} rows={2} value={profileDraft.address} onChange={(e) => setProfileDraft({ ...profileDraft, address: e.target.value })} /></label>
                      <label className="text-xs text-[#aab3aa] sm:col-span-2">Business Details<textarea className={inputClass} rows={2} value={profileDraft.businessDetails} onChange={(e) => setProfileDraft({ ...profileDraft, businessDetails: e.target.value })} /></label>
                      <label className="text-xs text-[#aab3aa] sm:col-span-2">Notes<textarea className={inputClass} rows={2} value={profileDraft.notes} onChange={(e) => setProfileDraft({ ...profileDraft, notes: e.target.value })} /></label>
                    </div>
                    <div className="mt-4 flex gap-2"><button type="submit" className={buttonClass}>Save Profile</button><button type="button" onClick={() => setShowProfileEditor(false)} className={secondaryButtonClass}>Cancel</button></div>
                  </form>
                )}

                <div className="mt-5 rounded-lg border border-[#303831] bg-[#0d100e] p-4">
                  <p className="text-xs text-[#788279]">Current Balance</p>
                  <p className="mt-2 text-2xl font-semibold text-[#70d59a]">{money(balanceOf(selectedSupplier))}</p>
                  <p className="mt-1 text-xs text-[#788279]">Positive = you owe the supplier. Negative = supplier owes you (advance).</p>
                </div>

                {showEntryForm && (
                  <form onSubmit={addLedgerEntry} className="mt-5 rounded-lg border border-[#303831] p-4">
                    <h3 className="text-sm font-semibold">{editingEntryId ? "Edit Transaction" : entryMode === "purchase" ? "Record Supplier Purchase" : entryMode === "payment" ? "Record Supplier Payment" : "New Ledger Entry"}</h3>
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="text-xs text-[#aab3aa]">Date<input className={inputClass} type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required /></label>
                      <label className="text-xs text-[#aab3aa]">Due Date (optional)<input className={inputClass} type="date" value={dueDate} min={entryDate || undefined} onChange={(e) => setDueDate(e.target.value)} /></label>
                      <label className="text-xs text-[#aab3aa]">Reference / Invoice No.<input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Invoice or transaction ID" required /></label>
                      <label className="text-xs text-[#aab3aa] sm:col-span-2">Description<input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={entryMode === "purchase" ? "e.g. 2.5 ct diamond purchase" : entryMode === "payment" ? "e.g. Payment against invoice" : "Transaction description"} required /></label>
                      {entryMode === "purchase" && <label className="text-xs text-[#aab3aa]">Purchase Category<select className={inputClass} value={purchaseCategory} onChange={(e) => setPurchaseCategory(e.target.value)}><option>Diamond purchase</option><option>Gold purchase</option><option>Jewellery purchase</option><option>Other purchase</option></select></label>}
                      {entryMode === "payment" && <label className="text-xs text-[#aab3aa]">Payment Method<select className={inputClass} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}><option>Cash</option><option>Bank Transfer</option><option>UPI</option><option>Cheque</option><option>Other</option></select></label>}
                      {entryMode !== "payment" && <label className="text-xs text-[#aab3aa]">Debit (₹)<input className={inputClass} type="number" min="0" step="0.01" value={debit} onChange={(e) => setDebit(e.target.value)} /></label>}
                      {entryMode !== "purchase" && <label className="text-xs text-[#aab3aa]">Credit (₹)<input className={inputClass} type="number" min="0" step="0.01" value={credit} onChange={(e) => setCredit(e.target.value)} /></label>}
                    </div>
                    <p className="mt-3 text-xs text-[#788279]">{entryMode === "purchase" ? "A purchase is recorded as a debit and increases the amount payable to the supplier." : entryMode === "payment" ? "A payment is recorded as a credit and reduces the amount payable to the supplier." : "Debit increases the amount payable. Credit reduces it."}</p>
                    <div className="mt-4 flex flex-wrap gap-2"><button className={buttonClass} type="submit">{editingEntryId ? "Update Transaction" : "Save Transaction"}</button><button className={secondaryButtonClass} type="button" onClick={() => { setShowEntryForm(false); setEditingEntryId(null); }}>Cancel</button></div>
                  </form>
                )}

                <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-[#252b26] bg-[#0d100e] p-3"><p className="text-xs text-[#788279]">Purchases Recorded</p><p className="mt-1 text-lg font-semibold">{money(purchases.reduce((sum, entry) => sum + entry.debit, 0))}</p><p className="text-xs text-[#788279]">{purchases.length} purchase(s)</p></div>
                  <div className="rounded-lg border border-[#252b26] bg-[#0d100e] p-3"><p className="text-xs text-[#788279]">Payments Made</p><p className="mt-1 text-lg font-semibold text-[#70d59a]">{money(payments.reduce((sum, entry) => sum + entry.credit, 0))}</p><p className="text-xs text-[#788279]">{payments.length} payment(s)</p></div>
                  <div className="rounded-lg border border-[#252b26] bg-[#0d100e] p-3"><p className="text-xs text-[#788279]">Outstanding Payable</p><p className="mt-1 text-lg font-semibold">{money(Math.max(0, balanceOf(selectedSupplier)))}</p></div>
                </div>

                <div className="mt-6">
                  <h3 className="text-sm font-semibold">Purchase History</h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#151a16] text-[#7e887f]"><tr><th className="px-3 py-3">Date</th><th className="px-3 py-3">Invoice / Description</th><th className="px-3 py-3">Category</th><th className="px-3 py-3 text-right">Amount</th></tr></thead>
                      <tbody>
                        {purchases.length ? purchases.map((entry) => <tr key={entry.id} className="border-t border-[#252b26]"><td className="whitespace-nowrap px-3 py-3">{entry.date}</td><td className="px-3 py-3">{entry.description}<p className="mt-1 text-[#788279]">{entry.reference}</p></td><td className="px-3 py-3">{entry.purchaseCategory ?? "Purchase"}</td><td className="whitespace-nowrap px-3 py-3 text-right">{money(entry.debit)}</td></tr>) : <tr><td colSpan={4} className="px-3 py-6 text-center text-[#788279]">No purchases recorded for this supplier.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="mt-6">
                  <h3 className="text-sm font-semibold">Payment History</h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#151a16] text-[#7e887f]"><tr><th className="px-3 py-3">Date</th><th className="px-3 py-3">Reference / Description</th><th className="px-3 py-3">Method</th><th className="px-3 py-3 text-right">Amount Paid</th></tr></thead>
                      <tbody>
                        {payments.length ? payments.map((entry) => <tr key={entry.id} className="border-t border-[#252b26]"><td className="whitespace-nowrap px-3 py-3">{entry.date}</td><td className="px-3 py-3">{entry.description}<p className="mt-1 text-[#788279]">{entry.reference}</p></td><td className="px-3 py-3">{entry.paymentMethod ?? "—"}</td><td className="whitespace-nowrap px-3 py-3 text-right">{money(entry.credit)}</td></tr>) : <tr><td colSpan={4} className="px-3 py-6 text-center text-[#788279]">No payments recorded for this supplier.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="mt-6">
                  <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-sm font-semibold">Supporting Documents</h3><label className={`${secondaryButtonClass} cursor-pointer`}>+ Add Document<input type="file" multiple className="hidden" onChange={addDocument} /></label></div>
                  <p className="mt-2 text-xs text-[#788279]">Prototype document register: file names and metadata are saved. The actual file contents are not uploaded or stored yet; secure document storage is planned for the infrastructure phase.</p>
                  <div className="mt-3 space-y-2">
                    {(selectedSupplier.documents ?? []).length ? (selectedSupplier.documents ?? []).map((doc) => <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#252b26] bg-[#0d100e] p-3 text-xs"><div><p className="font-medium">{doc.name}</p><p className="mt-1 text-[#788279]">{doc.type} · {(doc.size / 1024).toFixed(1)} KB · Added {new Date(doc.addedAt).toLocaleDateString("en-IN")}</p></div><button type="button" onClick={() => removeDocument(doc.id)} className="text-red-400 hover:underline">Remove</button></div>) : <p className="text-xs text-[#788279]">No supporting documents added.</p>}
                  </div>
                </div>

                <div className="mt-6">
                  <h3 className="text-sm font-semibold">Supplier Ledger</h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#151a16] text-[#7e887f]"><tr><th className="px-3 py-3">Date</th><th className="px-3 py-3">Reference / Description</th><th className="px-3 py-3 text-right">Debit</th><th className="px-3 py-3 text-right">Credit</th><th className="px-3 py-3 text-right">Balance</th><th className="px-3 py-3 text-right">Actions</th></tr></thead>
                      <tbody>
                        <tr className="border-t border-[#252b26]"><td className="px-3 py-3">—</td><td className="px-3 py-3">Opening Balance</td><td className="px-3 py-3 text-right">{money(Math.max(0, selectedSupplier.openingBalance))}</td><td className="px-3 py-3 text-right">{money(Math.max(0, -selectedSupplier.openingBalance))}</td><td className="px-3 py-3 text-right">{money(selectedSupplier.openingBalance)}</td><td className="px-3 py-3" /></tr>
                        {selectedSupplier.entries.map((entry, index) => {
                          const previous = selectedSupplier.openingBalance + selectedSupplier.entries.slice(0, index).reduce((sum, item) => sum + item.debit - item.credit, 0);
                          const balance = previous + entry.debit - entry.credit;
                          return <tr key={entry.id} className="border-t border-[#252b26]"><td className="whitespace-nowrap px-3 py-3">{entry.date}</td><td className="px-3 py-3"><p>{entry.description}</p><p className="mt-1 text-[#788279]">{entry.reference}{entry.dueDate ? ` · Due ${entry.dueDate}` : ""} · {entry.kind === "purchase" ? "Purchase" : entry.kind === "payment" ? "Payment" : "Manual entry"}</p></td><td className="whitespace-nowrap px-3 py-3 text-right">{money(entry.debit)}</td><td className="whitespace-nowrap px-3 py-3 text-right">{money(entry.credit)}</td><td className="whitespace-nowrap px-3 py-3 text-right">{money(balance)}</td><td className="whitespace-nowrap px-3 py-3 text-right"><div className="flex justify-end gap-2"><button type="button" className="text-[#70d59a] hover:underline" onClick={() => startEditingEntry(entry)}>Edit</button><button type="button" className="text-red-400 hover:underline" onClick={() => deleteLedgerEntry(entry)}>Delete</button></div></td></tr>;
                        })}
                      </tbody>
                    </table>
                  </div>
                  {manualEntries.length > 0 && <p className="mt-2 text-xs text-[#788279]">{manualEntries.length} manual ledger entr{manualEntries.length === 1 ? "y" : "ies"} included.</p>}
                </div>

                <div className="mt-8">
                  <h3 className="text-sm font-semibold">Transaction Audit History</h3>
                  <div className="mt-3 space-y-2">
                    {auditLog.filter((item) => item.supplierId === selectedSupplier.id).length === 0 ? (
                      <p className="text-xs text-[#788279]">No audit history yet. New transactions and future changes will appear here.</p>
                    ) : auditLog.filter((item) => item.supplierId === selectedSupplier.id).slice().reverse().map((item) => (
                      <div key={item.id} className="rounded-lg border border-[#252b26] bg-[#0d100e] p-3 text-xs">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className={item.action === "Deleted" ? "font-semibold text-red-400" : item.action === "Edited" ? "font-semibold text-amber-300" : "font-semibold text-[#70d59a]"}>{item.action} · {item.reference}</span>
                          <span className="text-[#788279]">{new Date(item.timestamp).toLocaleString("en-IN")}</span>
                        </div>
                        {item.before && <p className="mt-2 text-[#aab3aa]">Before: {item.before.description} · Debit {money(item.before.debit)} · Credit {money(item.before.credit)}</p>}
                        {item.after && <p className="mt-1 text-[#aab3aa]">{item.action === "Edited" ? "After" : "Details"}: {item.after.description} · Debit {money(item.after.debit)} · Credit {money(item.after.credit)}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="flex min-h-[350px] items-center justify-center text-center">
                <div><p className="text-base font-medium">Select a supplier</p><p className="mt-2 text-sm text-[#788279]">Choose a supplier from the directory to view their profile and ledger.</p></div>
              </div>
            )}
          </div>
        </section>
      </div>
    </AppLayout>
  );
}
