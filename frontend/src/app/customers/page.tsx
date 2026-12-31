"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api, ApiError } from "@/lib/api";
import { downloadObjectsCsv } from "@/lib/csv";

type CustomerProfile = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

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
  reminder: string | null;
};

type Account = {
  id: string;
  name: string;
  kind: "cash" | "bank";
};

const money = (value: number | string) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const inputClass =
  "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";
const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const buttonClass =
  "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#318c5b] disabled:opacity-50";
const secondaryButtonClass =
  "rounded-lg border border-[#303831] px-4 py-2.5 text-sm text-[#aab3aa] hover:bg-[#171d18]";

export default function CustomersPage() {
  const [customers, setCustomers] = useState<CustomerProfile[]>([]);
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");

  const [editingProfile, setEditingProfile] = useState(false);
  const [draft, setDraft] = useState({ name: "", phone: "", email: "", address: "", notes: "" });

  const [showObligationForm, setShowObligationForm] = useState(false);
  const [obAmount, setObAmount] = useState("");
  const [obSource, setObSource] = useState("trading");
  const [obDueDate, setObDueDate] = useState("");

  const [payingObId, setPayingObId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payAccountId, setPayAccountId] = useState("");
  const [payMethod, setPayMethod] = useState("bank");
  const [payRef, setPayRef] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [custs, obs, accs] = await Promise.all([
        api.get<CustomerProfile[]>("/api/customers"),
        api.get<Obligation[]>("/api/finance/obligations?direction=receivable"),
        api.get<Account[]>("/api/finance/accounts"),
      ]);
      setCustomers(custs);
      setObligations(obs);
      setAccounts(accs);
      if (accs.length > 0 && !payAccountId) setPayAccountId(accs[0].id);
      if (custs.length > 0 && !selectedId) setSelectedId(custs[0].id);
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Failed to load customers.");
    } finally {
      setLoading(false);
    }
  }, [payAccountId, selectedId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone || "").toLowerCase().includes(q) ||
        (c.email || "").toLowerCase().includes(q),
    );
  }, [customers, search]);

  const exportCustomers = () => downloadObjectsCsv(`bizflow-customers-${new Date().toISOString().slice(0, 10)}.csv`, filtered as unknown as Record<string, unknown>[]);

  const selected = useMemo(
    () => customers.find((c) => c.id === selectedId) ?? null,
    [customers, selectedId],
  );

  const selectedObligations = useMemo(() => {
    if (!selected) return [];
    const key = selected.name.trim().toLowerCase();
    return obligations.filter((o) => o.party_name.trim().toLowerCase() === key);
  }, [obligations, selected]);

  const totalOutstanding = useMemo(
    () => selectedObligations.reduce((s, o) => s + Number(o.outstanding || 0), 0),
    [selectedObligations],
  );

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setMessage("Customer name is required.");
    setSaving(true);
    try {
      const created = await api.post<CustomerProfile>("/api/customers", {
        name: name.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
        address: address.trim() || null,
        notes: notes.trim() || null,
      });
      setCustomers((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setName("");
      setPhone("");
      setEmail("");
      setAddress("");
      setNotes("");
      setShowForm(false);
      setMessage("Customer saved to database.");
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Could not create customer.");
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      const updated = await api.put<CustomerProfile>(`/api/customers/${selected.id}`, {
        name: draft.name.trim(),
        phone: draft.phone.trim() || null,
        email: draft.email.trim() || null,
        address: draft.address.trim() || null,
        notes: draft.notes.trim() || null,
      });
      setCustomers((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setEditingProfile(false);
      setMessage("Customer updated.");
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Could not update customer.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!selected || !window.confirm(`Delete customer "${selected.name}"?`)) return;
    setSaving(true);
    try {
      await api.delete(`/api/customers/${selected.id}`);
      const remaining = customers.filter((c) => c.id !== selected.id);
      setCustomers(remaining);
      setSelectedId(remaining[0]?.id ?? null);
      setMessage("Customer deleted.");
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Could not delete customer.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateObligation(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      const created = await api.post<Obligation>("/api/finance/obligations", {
        direction: "receivable",
        source: obSource,
        party_name: selected.name,
        amount: obAmount,
        due_date: obDueDate || null,
      });
      setObligations((prev) => [...prev, created]);
      setObAmount("");
      setObDueDate("");
      setShowObligationForm(false);
      setMessage("Receivable recorded.");
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Could not record receivable.");
    } finally {
      setSaving(false);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payingObId || !payAccountId) return;
    setSaving(true);
    try {
      const updated = await api.post<Obligation>(`/api/finance/obligations/${payingObId}/payments`, {
        id: crypto.randomUUID(),
        account_id: payAccountId,
        amount: payAmount,
        paid_on: new Date().toISOString().slice(0, 10),
        method: payMethod,
        reference: payRef.trim(),
        notes: "",
      });
      setObligations((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      setPayingObId(null);
      setPayAmount("");
      setPayRef("");
      setMessage("Payment recorded.");
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Could not record payment.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppLayout>
      <main className="page-shell">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">WORKSPACE / CUSTOMERS</p>
            <h1 className="mt-2 text-2xl font-semibold text-[#f0f2ee]">Customers</h1>
            <p className="mt-1 text-sm text-[#879188]">PostgreSQL-backed customer profiles and receivables.</p>
          </div>
          <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButtonClass} onClick={exportCustomers}>Export CSV</button><button className={buttonClass} onClick={() => setShowForm((v) => !v)}>
            {showForm ? "Cancel" : "+ New Customer"}
          </button></div>
        </header>

        {message && (
          <div className="rounded-lg border border-[#304234] bg-[#131b15] px-4 py-3 text-sm text-[#b9e6c9]">
            {message}
          </div>
        )}

        {showForm && (
          <form onSubmit={handleCreate} className={`${cardClass} grid grid-cols-1 gap-4 md:grid-cols-2`}>
            <div>
              <label className="text-xs text-[#aab3aa]">Customer Name *</label>
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div>
              <label className="text-xs text-[#aab3aa]">Phone</label>
              <input className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div>
              <label className="text-xs text-[#aab3aa]">Email</label>
              <input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <label className="text-xs text-[#aab3aa]">Address</label>
              <input className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div className="md:col-span-2">
              <label className="text-xs text-[#aab3aa]">Notes</label>
              <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <div className="md:col-span-2 flex justify-end gap-2">
              <button type="submit" disabled={saving} className={buttonClass}>
                {saving ? "Saving..." : "Save Customer"}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <section className={cardClass}>
            <input
              className="w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2 text-sm text-white outline-none focus:border-[#389966]"
              placeholder="Search customers..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="mt-4 space-y-2">
              {loading ? (
                <p className="text-sm text-[#879188]">Loading customers...</p>
              ) : filtered.length === 0 ? (
                <p className="text-sm text-[#879188]">No customers found.</p>
              ) : (
                filtered.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setSelectedId(c.id);
                      setEditingProfile(false);
                    }}
                    className={`w-full rounded-lg border p-3 text-left transition ${
                      c.id === selectedId
                        ? "border-[#389966] bg-[#16261d]"
                        : "border-[#252b26] bg-[#0d100e] hover:border-[#38463a]"
                    }`}
                  >
                    <p className="font-medium text-[#f0f2ee]">{c.name}</p>
                    <p className="mt-1 text-xs text-[#879188]">{c.phone || c.email || "No contact info"}</p>
                  </button>
                ))
              )}
            </div>
          </section>

          <section className={`${cardClass} lg:col-span-2 space-y-6`}>
            {!selected ? (
              <p className="text-sm text-[#879188]">Select a customer to view profile and receivables.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#252b26] pb-4">
                  <div>
                    <h2 className="text-xl font-semibold text-[#f0f2ee]">{selected.name}</h2>
                    <p className="mt-1 text-xs text-[#879188]">
                      {selected.phone || "—"} · {selected.email || "—"}
                    </p>
                    {selected.address && <p className="mt-1 text-xs text-[#879188]">{selected.address}</p>}
                  </div>
                  <div className="flex gap-2">
                    <button
                      className={secondaryButtonClass}
                      onClick={() => {
                        setDraft({
                          name: selected.name,
                          phone: selected.phone || "",
                          email: selected.email || "",
                          address: selected.address || "",
                          notes: selected.notes || "",
                        });
                        setEditingProfile((v) => !v);
                      }}
                    >
                      Edit
                    </button>
                    <button className={secondaryButtonClass} onClick={handleDelete}>
                      Delete
                    </button>
                  </div>
                </div>

                {editingProfile && (
                  <form onSubmit={handleUpdate} className="grid grid-cols-1 gap-3 rounded-lg border border-[#252b26] bg-[#0d100e] p-4 md:grid-cols-2">
                    <input className={inputClass} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Name" required />
                    <input className={inputClass} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder="Phone" />
                    <input className={inputClass} value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} placeholder="Email" />
                    <input className={inputClass} value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} placeholder="Address" />
                    <input className={`${inputClass} md:col-span-2`} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="Notes" />
                    <div className="md:col-span-2 flex justify-end gap-2">
                      <button type="button" className={secondaryButtonClass} onClick={() => setEditingProfile(false)}>Cancel</button>
                      <button type="submit" disabled={saving} className={buttonClass}>Save Changes</button>
                    </div>
                  </form>
                )}

                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-xs text-[#879188]">Outstanding Receivable</p>
                    <p className="text-2xl font-semibold text-[#64c990]">{money(totalOutstanding)}</p>
                  </div>
                  <button className={buttonClass} onClick={() => setShowObligationForm((v) => !v)}>
                    + Add Receivable
                  </button>
                </div>

                {showObligationForm && (
                  <form onSubmit={handleCreateObligation} className="grid grid-cols-1 gap-3 rounded-lg border border-[#252b26] bg-[#0d100e] p-4 md:grid-cols-3">
                    <input className={inputClass} type="number" step="0.01" min="0.01" value={obAmount} onChange={(e) => setObAmount(e.target.value)} placeholder="Amount (INR)" required />
                    <input className={inputClass} value={obSource} onChange={(e) => setObSource(e.target.value)} placeholder="Source (e.g. trading)" required />
                    <input className={inputClass} type="date" value={obDueDate} onChange={(e) => setObDueDate(e.target.value)} />
                    <div className="md:col-span-3 flex justify-end">
                      <button type="submit" disabled={saving} className={buttonClass}>Create Receivable</button>
                    </div>
                  </form>
                )}

                {payingObId && (
                  <form onSubmit={handleRecordPayment} className="grid grid-cols-1 gap-3 rounded-lg border border-[#389966]/40 bg-[#0d100e] p-4 md:grid-cols-4">
                    <input className={inputClass} type="number" step="0.01" min="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="Amount" required />
                    <select className={inputClass} value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)} required>
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.name} ({a.kind})</option>
                      ))}
                    </select>
                    <input className={inputClass} value={payMethod} onChange={(e) => setPayMethod(e.target.value)} placeholder="Method" required />
                    <input className={inputClass} value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Reference" />
                    <div className="md:col-span-4 flex justify-end gap-2">
                      <button type="button" className={secondaryButtonClass} onClick={() => setPayingObId(null)}>Cancel</button>
                      <button type="submit" disabled={saving} className={buttonClass}>Confirm Payment</button>
                    </div>
                  </form>
                )}

                <div className="space-y-2">
                  {selectedObligations.length === 0 ? (
                    <p className="text-sm text-[#879188]">No receivables recorded for this customer.</p>
                  ) : (
                    selectedObligations.map((ob) => (
                      <div key={ob.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#252b26] bg-[#0d100e] p-3">
                        <div>
                          <p className="text-sm font-medium text-[#f0f2ee]">
                            {ob.source} · {money(ob.amount)}
                          </p>
                          <p className="text-xs text-[#879188]">
                            Outstanding: {money(ob.outstanding)} · Status: {ob.status}
                            {ob.due_date ? ` · Due: ${ob.due_date}` : ""}
                          </p>
                        </div>
                        {Number(ob.outstanding) > 0 && (
                          <button
                            className={secondaryButtonClass}
                            onClick={() => {
                              setPayingObId(ob.id);
                              setPayAmount(String(ob.outstanding));
                            }}
                          >
                            Record Payment
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      </main>
    </AppLayout>
  );
}
