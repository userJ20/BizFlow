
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

type Customer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  openingBalance: number;
  entries: LedgerEntry[];
};

const STORAGE_KEY = "bizflow.customers.v1";

const money = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);

const balanceOf = (customer: Customer) =>
  customer.openingBalance +
  customer.entries.reduce(
    (total, entry) => total + entry.debit - entry.credit,
    0
  );

export default function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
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
          "customers" in parsed &&
          Array.isArray(parsed.customers)
        ) {
          const valid = parsed.customers.every(
            (customer: Customer) =>
              typeof customer.id === "string" &&
              typeof customer.name === "string" &&
              typeof customer.phone === "string" &&
              typeof customer.email === "string" &&
              typeof customer.gstin === "string" &&
              typeof customer.address === "string" &&
              typeof customer.openingBalance === "number" &&
              Array.isArray(customer.entries)
          );

          if (!valid) {
            setMessage("Saved customer data is invalid. It has not been overwritten.");
            return;
          }

          setCustomers(parsed.customers as Customer[]);

          if (
            "selectedId" in parsed &&
            (typeof parsed.selectedId === "string" ||
              parsed.selectedId === null)
          ) {
            setSelectedId(parsed.selectedId);
          }
        } else {
          setMessage("Saved customer data has an unexpected format. It has not been overwritten.");
          return;
        }
      }

      setStorageWritable(true);
    } catch {
      setMessage("Could not load customer data from browser storage.");
    } finally {
      setStorageReady(true);
    }
  }, []);

  useEffect(() => {
    if (!storageReady || !storageWritable) return;

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ customers, selectedId })
      );
    } catch {
      setMessage("Could not save customer data. Browser storage may be unavailable.");
    }
  }, [customers, selectedId, storageReady, storageWritable]);

  const selectedCustomer = customers.find(
    (customer) => customer.id === selectedId
  );

  const filteredCustomers = useMemo(() => {
    const query = search.trim().toLowerCase();

    return customers.filter(
      (customer) =>
        customer.name.toLowerCase().includes(query) ||
        customer.phone.toLowerCase().includes(query)
    );
  }, [customers, search]);

  const totalReceivables = customers.reduce(
    (total, customer) => total + Math.max(0, balanceOf(customer)),
    0
  );

  const totalPayables = customers.reduce(
    (total, customer) => total + Math.max(0, -balanceOf(customer)),
    0
  );

  function createCustomer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const balance = Number(openingBalance);

    if (!name.trim() || !phone.trim()) {
      setMessage("Customer name and phone number are required.");
      return;
    }

    if (!Number.isFinite(balance)) {
      setMessage("Enter a valid opening balance.");
      return;
    }

    if (
      customers.some(
        (customer) =>
          customer.phone.trim() === phone.trim()
      )
    ) {
      setMessage("A customer with this phone number already exists.");
      return;
    }

    const customer: Customer = {
      id: crypto.randomUUID(),
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      gstin: gstin.trim().toUpperCase(),
      address: address.trim(),
      openingBalance: balance,
      entries: [],
    };

    setCustomers((current) => [...current, customer]);
    setSelectedId(customer.id);
    setShowForm(false);

    setName("");
    setPhone("");
    setEmail("");
    setGstin("");
    setAddress("");
    setOpeningBalance("0");
    setMessage("Customer created successfully.");
  }

  function addLedgerEntry(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedCustomer || !description.trim()) {
      setMessage("Select a customer and enter a description.");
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

    // Reference numbers must be unique within this customer.
    if (
      selectedCustomer.entries.some(
        (entry) =>
          entry.reference.trim().toLowerCase() === normalizedReference
      )
    ) {
      setMessage(
        "This reference number already exists for this customer. Use a different reference number."
      );
      return;
    }

    const entry: LedgerEntry = {
      id: crypto.randomUUID(),
      date: entryDate,
      reference: reference.trim(),
      description: description.trim(),
      debit: debitValue,
      credit: creditValue,
    };

    setCustomers((current) =>
      current.map((customer) =>
        customer.id === selectedCustomer.id
          ? { ...customer, entries: [...customer.entries, entry] }
          : customer
      )
    );

    setShowEntryForm(false);
    setReference("");
    setDescription("");
    setDebit("");
    setCredit("");
    setMessage("Ledger entry added.");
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
            Loading customer records...
          </p>
        )}

        <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm text-[#8e988f]">Workspace / Customers</p>
            <h1 className="mt-1 text-2xl font-semibold">Customers</h1>
            <p className="mt-1 text-sm text-[#788279]">
              Manage customer information, balances and individual ledgers.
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
            + Add Customer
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
            <p className="text-xs text-[#939d94]">Total Customers</p>
            <p className="mt-3 text-2xl font-semibold">{customers.length}</p>
          </div>
          <div className={cardClass}>
            <p className="text-xs text-[#939d94]">Customer Receivables</p>
            <p className="mt-3 text-2xl font-semibold text-[#70d59a]">
              {money(totalReceivables)}
            </p>
          </div>
          <div className={cardClass}>
            <p className="text-xs text-[#939d94]">Customer Payables</p>
            <p className="mt-3 text-2xl font-semibold text-[#e5c46c]">
              {money(totalPayables)}
            </p>
          </div>
        </section>

        {showForm && (
          <form onSubmit={createCustomer} className={`${cardClass} mb-6`}>
            <h2 className="text-base font-semibold">New Customer</h2>

            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              <label className="text-xs text-[#aab3aa]">
                Customer Name *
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
              <button type="submit" className={buttonClass}>Save Customer</button>
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-[#303831] px-4 py-2.5 text-sm text-[#aab3aa]">Cancel</button>
            </div>
          </form>
        )}

        <section className="grid grid-cols-1 gap-5 xl:grid-cols-5">
          <div className={`${cardClass} xl:col-span-2`}>
            <h2 className="text-base font-semibold">Customer Directory</h2>

            <input
              className={inputClass}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or phone..."
            />

            <div className="mt-4 space-y-2">
              {filteredCustomers.map((customer) => (
                <button
                  key={customer.id}
                  onClick={() => setSelectedId(customer.id)}
                  className={`w-full rounded-lg border p-4 text-left transition ${
                    selectedId === customer.id
                      ? "border-[#389966] bg-[#17251b]"
                      : "border-[#252b26] hover:bg-[#171d18]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">{customer.name}</p>
                    <span className="text-xs text-[#70d59a]">
                      {money(balanceOf(customer))}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#788279]">{customer.phone}</p>
                </button>
              ))}

              {filteredCustomers.length === 0 && (
                <p className="py-8 text-center text-sm text-[#788279]">
                  No customers found.
                </p>
              )}
            </div>
          </div>

          <div className={`${cardClass} xl:col-span-3`}>
            {selectedCustomer ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#788279]">Customer Profile</p>
                    <h2 className="mt-1 text-xl font-semibold">
                      {selectedCustomer.name}
                    </h2>
                    <p className="mt-1 text-xs text-[#8e988f]">
                      {selectedCustomer.phone}
                    </p>
                  </div>
                  <button
                    onClick={() => setShowEntryForm(!showEntryForm)}
                    className={buttonClass}
                  >
                    + Ledger Entry
                  </button>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-lg bg-[#0d100e] p-3">
                    <p className="text-xs text-[#788279]">Email</p>
                    <p className="mt-1 break-all text-sm">{selectedCustomer.email || "—"}</p>
                  </div>
                  <div className="rounded-lg bg-[#0d100e] p-3">
                    <p className="text-xs text-[#788279]">GSTIN</p>
                    <p className="mt-1 text-sm">{selectedCustomer.gstin || "—"}</p>
                  </div>
                  <div className="rounded-lg bg-[#0d100e] p-3 sm:col-span-2">
                    <p className="text-xs text-[#788279]">Address</p>
                    <p className="mt-1 text-sm">{selectedCustomer.address || "—"}</p>
                  </div>
                </div>

                <div className="mt-5 rounded-lg border border-[#303831] bg-[#0d100e] p-4">
                  <p className="text-xs text-[#788279]">Current Balance</p>
                  <p className="mt-2 text-2xl font-semibold text-[#70d59a]">
                    {money(balanceOf(selectedCustomer))}
                  </p>
                  <p className="mt-1 text-xs text-[#788279]">
                    Positive = customer owes you. Negative = you owe customer.
                  </p>
                </div>

                {showEntryForm && (
                  <form onSubmit={addLedgerEntry} className="mt-5 rounded-lg border border-[#303831] p-4">
                    <h3 className="text-sm font-semibold">New Ledger Entry</h3>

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
                        Debit (₹)
                        <input className={inputClass} type="number" min="0" step="0.01" value={debit} onChange={(e) => { setDebit(e.target.value); if (e.target.value) setCredit(""); }} />
                      </label>
                      <label className="text-xs text-[#aab3aa]">
                        Credit (₹)
                        <input className={inputClass} type="number" min="0" step="0.01" value={credit} onChange={(e) => { setCredit(e.target.value); if (e.target.value) setDebit(""); }} />
                      </label>
                    </div>

                    <p className="mt-3 text-xs text-[#788279]">
                      Debit increases the amount receivable. Credit reduces it.
                    </p>

                    <button className={`${buttonClass} mt-4`} type="submit">
                      Save Ledger Entry
                    </button>
                  </form>
                )}

                <div className="mt-6">
                  <h3 className="text-sm font-semibold">Customer Ledger</h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#151a16] text-[#7e887f]">
                        <tr>
                          <th className="px-3 py-3">Date</th>
                          <th className="px-3 py-3">Reference / Description</th>
                          <th className="px-3 py-3 text-right">Debit</th>
                          <th className="px-3 py-3 text-right">Credit</th>
                          <th className="px-3 py-3 text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-t border-[#252b26]">
                          <td className="px-3 py-3">—</td>
                          <td className="px-3 py-3">Opening Balance</td>
                          <td className="px-3 py-3 text-right">{money(Math.max(0, selectedCustomer.openingBalance))}</td>
                          <td className="px-3 py-3 text-right">{money(Math.max(0, -selectedCustomer.openingBalance))}</td>
                          <td className="px-3 py-3 text-right">{money(selectedCustomer.openingBalance)}</td>
                        </tr>
                        {selectedCustomer.entries.reduce(
                          (rows, entry, index) => {
                            const previous = index === 0
                              ? selectedCustomer.openingBalance
                              : selectedCustomer.openingBalance +
                                selectedCustomer.entries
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
              </>
            ) : (
              <div className="flex min-h-[350px] items-center justify-center text-center">
                <div>
                  <p className="text-base font-medium">Select a customer</p>
                  <p className="mt-2 text-sm text-[#788279]">
                    Choose a customer from the directory to view their profile and ledger.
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
