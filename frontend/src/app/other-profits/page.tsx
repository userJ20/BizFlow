"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";

type Category =
  | "Shares"
  | "Mutual Funds"
  | "Property Investments"
  | "Rental Income"
  | "Interest Income"
  | "External Business Investments"
  | "Other Investment Sources";

type EntryType =
  | "Principal Invested"
  | "Principal Returned"
  | "Rental Income"
  | "Interest Income"
  | "Investment Sale Profit"
  | "Other Income";

type PaymentMethod = "Cash" | "Bank Transfer" | "UPI" | "Cheque" | "Other";

type SupportingDocument = {
  name: string;
  type: string;
  size: number;
};

type InvestmentEntry = {
  id: string;
  date: string;
  dueDate?: string;
  type: EntryType;
  amount: number;
  paymentMethod: PaymentMethod;
  notes: string;
  documents: SupportingDocument[];
};

type Investment = {
  id: string;
  name: string;
  category: Category;
  principal: number;
  date: string;
  paymentMethod: PaymentMethod;
  notes: string;
  documents: SupportingDocument[];
  entries: InvestmentEntry[];
};

const STORAGE_KEY = "bizflow.other-profits.v2";

const categories: Category[] = [
  "Shares",
  "Mutual Funds",
  "Property Investments",
  "Rental Income",
  "Interest Income",
  "External Business Investments",
  "Other Investment Sources",
];

const entryTypes: EntryType[] = [
  "Principal Returned",
  "Rental Income",
  "Interest Income",
  "Investment Sale Profit",
  "Other Income",
];

const paymentMethods: PaymentMethod[] = [
  "Cash",
  "Bank Transfer",
  "UPI",
  "Cheque",
  "Other",
];

const money = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);

const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const inputClass =
  "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";
const buttonClass =
  "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#318c5b] disabled:cursor-not-allowed disabled:opacity-50";
const labelClass = "block text-xs text-[#aab3aa]";

function totalsFor(investment: Investment) {
  const principalReturned = investment.entries
    .filter((entry) => entry.type === "Principal Returned")
    .reduce((sum, entry) => sum + entry.amount, 0);

  const income = investment.entries
    .filter((entry) => entry.type !== "Principal Returned")
    .reduce((sum, entry) => sum + entry.amount, 0);

  const rental = investment.entries
    .filter((entry) => entry.type === "Rental Income")
    .reduce((sum, entry) => sum + entry.amount, 0);

  const interest = investment.entries
    .filter((entry) => entry.type === "Interest Income")
    .reduce((sum, entry) => sum + entry.amount, 0);

  const saleProfit = investment.entries
    .filter((entry) => entry.type === "Investment Sale Profit")
    .reduce((sum, entry) => sum + entry.amount, 0);

  const otherIncome = investment.entries
    .filter((entry) => entry.type === "Other Income")
    .reduce((sum, entry) => sum + entry.amount, 0);

  return {
    principalReturned,
    principalOutstanding: Math.max(0, investment.principal - principalReturned),
    income,
    rental,
    interest,
    saleProfit,
    otherIncome,
  };
}

export default function OtherProfitsPage() {
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [message, setMessage] = useState("");
  const [selectedId, setSelectedId] = useState("");

  const [name, setName] = useState("");
  const [category, setCategory] = useState<Category>("Shares");
  const [principal, setPrincipal] = useState("");
  const [investmentDate, setInvestmentDate] = useState("");
  const [investmentPayment, setInvestmentPayment] = useState<PaymentMethod>("Bank Transfer");
  const [investmentNotes, setInvestmentNotes] = useState("");
  const [investmentDocuments, setInvestmentDocuments] = useState<SupportingDocument[]>([]);

  const [entryDate, setEntryDate] = useState("");
  const [entryDueDate, setEntryDueDate] = useState("");
  const [entryType, setEntryType] = useState<EntryType>("Rental Income");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryPayment, setEntryPayment] = useState<PaymentMethod>("Bank Transfer");
  const [entryNotes, setEntryNotes] = useState("");
  const [entryDocuments, setEntryDocuments] = useState<SupportingDocument[]>([]);

  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    setInvestmentDate(today);
    setEntryDate(today);

    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = ((v) => (Array.isArray(v) ? v : v?.investments ?? []))(JSON.parse(saved)) as Investment[];
        if (Array.isArray(parsed)) setInvestments(parsed);
      }
    } catch {
      setMessage("Saved records could not be loaded. Existing browser data was left untouched.");
    } finally {
      setStorageReady(true);
    }
  }, []);

  useEffect(() => {
    if (storageReady) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ investments }));
    }
  }, [investments, storageReady]);

  const selectedInvestment =
    investments.find((investment) => investment.id === selectedId) ?? null;

  const summary = useMemo(
    () =>
      investments.reduce(
        (total, investment) => {
          const values = totalsFor(investment);
          total.principalInvested += investment.principal;
          total.principalReturned += values.principalReturned;
          total.principalOutstanding += values.principalOutstanding;
          total.externalIncome += values.income;
          total.rental += values.rental;
          total.interest += values.interest;
          total.saleProfit += values.saleProfit;
          return total;
        },
        {
          principalInvested: 0,
          principalReturned: 0,
          principalOutstanding: 0,
          externalIncome: 0,
          rental: 0,
          interest: 0,
          saleProfit: 0,
        },
      ),
    [investments],
  );

  function readDocuments(files: FileList | null, setter: (docs: SupportingDocument[]) => void) {
    setter(
      Array.from(files ?? []).map((file) => ({
        name: file.name,
        type: file.type || "Unknown",
        size: file.size,
      })),
    );
  }

  function addInvestment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const principalValue = Number(principal);

    if (!name.trim() || !investmentDate) {
      setMessage("Enter an investment name and transaction date.");
      return;
    }
    if (!Number.isFinite(principalValue) || principalValue <= 0) {
      setMessage("Principal amount must be greater than zero.");
      return;
    }

    const investment: Investment = {
      id: crypto.randomUUID(),
      name: name.trim(),
      category,
      principal: principalValue,
      date: investmentDate,
      paymentMethod: investmentPayment,
      notes: investmentNotes.trim(),
      documents: investmentDocuments,
      entries: [],
    };

    setInvestments((current) => [investment, ...current]);
    setSelectedId(investment.id);
    setName("");
    setPrincipal("");
    setInvestmentNotes("");
    setInvestmentDocuments([]);
    setMessage("Investment recorded. Principal is kept separate from income.");
  }

  function addEntry(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedInvestment) return;

    const amount = Number(entryAmount);
    const currentTotals = totalsFor(selectedInvestment);

    if (!Number.isFinite(amount) || amount <= 0 || !entryDate) {
      setMessage("Enter a valid amount and transaction date.");
      return;
    }
    if (entryType === "Principal Returned" && amount > currentTotals.principalOutstanding + 0.005) {
      setMessage(
        `Principal returned cannot exceed ${money(currentTotals.principalOutstanding)} outstanding.`,
      );
      return;
    }

    const entry: InvestmentEntry = {
      id: crypto.randomUUID(),
      date: entryDate,
      ...(entryDueDate ? { dueDate: entryDueDate } : {}),
      type: entryType,
      amount,
      paymentMethod: entryPayment,
      notes: entryNotes.trim(),
      documents: entryDocuments,
    };

    setInvestments((current) =>
      current.map((investment) =>
        investment.id === selectedInvestment.id
          ? { ...investment, entries: [...investment.entries, entry] }
          : investment,
      ),
    );

    setEntryAmount("");
    setEntryDueDate("");
    setEntryNotes("");
    setEntryDocuments([]);
    setMessage(`${entryType} recorded.`);
  }

  return (
    <AppLayout>
      <main className="mx-auto max-w-[1600px] space-y-6 p-7">
        {!storageReady && (
          <p className="text-xs text-[#8e988f]">Loading other profit records...</p>
        )}

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-[#8e988f]">Business / Other Profits</p>
            <h1 className="mt-1 text-2xl font-semibold">Other Profits</h1>
            <p className="mt-1 text-sm text-[#788279]">
              Record external investments and income without mixing them with diamond-business profit.
            </p>
          </div>
          <span className="rounded-lg border border-[#303831] px-3 py-2 text-xs text-[#8e988f]">
            Frontend prototype
          </span>
        </div>

        {message && (
          <div className="flex items-center justify-between rounded-lg border border-[#303831] bg-[#151a16] px-4 py-3 text-sm text-[#8bd4a8]">
            <span>{message}</span>
            <button onClick={() => setMessage("")} aria-label="Dismiss message">×</button>
          </div>
        )}

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["Principal Invested", money(summary.principalInvested)],
            ["Principal Outstanding", money(summary.principalOutstanding)],
            ["External Investment Income", money(summary.externalIncome)],
            ["Investment Sale Profit", money(summary.saleProfit)],
          ].map(([label, value]) => (
            <div className={cardClass} key={label}>
              <p className="text-xs text-[#939d94]">{label}</p>
              <p className="mt-3 text-xl font-semibold tabular-nums">{value}</p>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            ["Rental Income", summary.rental],
            ["Interest Income", summary.interest],
            ["Principal Returned", summary.principalReturned],
          ].map(([label, value]) => (
            <div className={cardClass} key={label as string}>
              <p className="text-xs text-[#939d94]">{label}</p>
              <p className="mt-2 text-lg font-semibold tabular-nums">{money(value as number)}</p>
            </div>
          ))}
        </section>

        <section className={cardClass}>
          <div className="mb-5">
            <h2 className="text-base font-semibold">Add Investment</h2>
            <p className="mt-1 text-xs text-[#788279]">
              Enter the principal amount paid to create an investment record.
            </p>
          </div>
          <form onSubmit={addInvestment} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <label className={labelClass}>
              Investment name *
              <input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. ABC Ltd shares / Shop property" required />
            </label>
            <label className={labelClass}>
              Investment category *
              <select className={inputClass} value={category} onChange={(event) => setCategory(event.target.value as Category)}>
                {categories.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label className={labelClass}>
              Principal amount (₹) *
              <input className={inputClass} type="number" min="0.01" step="0.01" value={principal} onChange={(event) => setPrincipal(event.target.value)} placeholder="0.00" required />
            </label>
            <label className={labelClass}>
              Transaction date *
              <input className={inputClass} type="date" value={investmentDate} onChange={(event) => setInvestmentDate(event.target.value)} required />
            </label>
            <label className={labelClass}>
              Payment method *
              <select className={inputClass} value={investmentPayment} onChange={(event) => setInvestmentPayment(event.target.value as PaymentMethod)}>
                {paymentMethods.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label className={labelClass}>
              Notes
              <input className={inputClass} value={investmentNotes} onChange={(event) => setInvestmentNotes(event.target.value)} placeholder="Optional details" />
            </label>
            <label className={`${labelClass} md:col-span-2 xl:col-span-3`}>
              Supporting documents
              <input className={`${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-[#1d3928] file:px-3 file:py-1.5 file:text-xs file:text-[#a8e5be]`} type="file" multiple onChange={(event) => readDocuments(event.target.files, setInvestmentDocuments)} />
              {investmentDocuments.length > 0 && (
                <span className="mt-2 block text-xs text-[#8e988f]">{investmentDocuments.map((file) => file.name).join(", ")}</span>
              )}
            </label>
            <div className="md:col-span-2 xl:col-span-3">
              <button className={buttonClass} type="submit">Save Investment</button>
            </div>
          </form>
        </section>

        <section className={cardClass}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Investment Register</h2>
              <p className="mt-1 text-xs text-[#788279]">Select an investment to record income or principal returned.</p>
            </div>
            <span className="text-xs text-[#8e988f]">{investments.length} investment(s)</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-[#7e887f]">
                <tr className="border-b border-[#252b26]">
                  {["Investment", "Category", "Date", "Principal", "Returned", "Outstanding", "Income / Profit"].map((heading) => (
                    <th key={heading} className="whitespace-nowrap px-3 py-3 font-medium">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {investments.map((investment) => {
                  const values = totalsFor(investment);
                  return (
                    <tr
                      key={investment.id}
                      onClick={() => setSelectedId(investment.id)}
                      className={`cursor-pointer border-b border-[#252b26] hover:bg-[#171d18] ${selectedId === investment.id ? "bg-[#17251b]" : ""}`}
                    >
                      <td className="whitespace-nowrap px-3 py-4 font-medium text-[#8bd4a8]">{investment.name}</td>
                      <td className="whitespace-nowrap px-3 py-4">{investment.category}</td>
                      <td className="whitespace-nowrap px-3 py-4">{investment.date}</td>
                      <td className="whitespace-nowrap px-3 py-4">{money(investment.principal)}</td>
                      <td className="whitespace-nowrap px-3 py-4 text-[#70d59a]">{money(values.principalReturned)}</td>
                      <td className="whitespace-nowrap px-3 py-4 text-[#e5c46c]">{money(values.principalOutstanding)}</td>
                      <td className="whitespace-nowrap px-3 py-4 text-[#70d59a]">{money(values.income)}</td>
                    </tr>
                  );
                })}
                {investments.length === 0 && (
                  <tr><td colSpan={7} className="py-10 text-center text-sm text-[#788279]">No investments recorded yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {selectedInvestment && (
          <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <div className={cardClass}>
              <h2 className="text-base font-semibold">Record Income / Principal Return</h2>
              <p className="mt-1 text-xs text-[#788279]">{selectedInvestment.name} · {selectedInvestment.category}</p>
              <form onSubmit={addEntry} className="mt-5 space-y-4">
                <label className={labelClass}>
                  Transaction type *
                  <select className={inputClass} value={entryType} onChange={(event) => setEntryType(event.target.value as EntryType)}>
                    {entryTypes.map((item) => <option key={item}>{item}</option>)}
                  </select>
                </label>
                <label className={labelClass}>
                  Transaction date *
                  <input className={inputClass} type="date" value={entryDate} onChange={(event) => setEntryDate(event.target.value)} required />
                </label>
                <label className={labelClass}>
                  Due date (optional)
                  <input className={inputClass} type="date" value={entryDueDate} min={entryDate || undefined} onChange={(event) => setEntryDueDate(event.target.value)} />
                </label>
                <label className={labelClass}>
                  Amount (₹) *
                  <input className={inputClass} type="number" min="0.01" step="0.01" value={entryAmount} onChange={(event) => setEntryAmount(event.target.value)} placeholder="0.00" required />
                </label>
                <label className={labelClass}>
                  Payment method *
                  <select className={inputClass} value={entryPayment} onChange={(event) => setEntryPayment(event.target.value as PaymentMethod)}>
                    {paymentMethods.map((item) => <option key={item}>{item}</option>)}
                  </select>
                </label>
                <label className={labelClass}>
                  Notes
                  <input className={inputClass} value={entryNotes} onChange={(event) => setEntryNotes(event.target.value)} placeholder="Optional details" />
                </label>
                <label className={labelClass}>
                  Supporting documents
                  <input className={`${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-[#1d3928] file:px-3 file:py-1.5 file:text-xs file:text-[#a8e5be]`} type="file" multiple onChange={(event) => readDocuments(event.target.files, setEntryDocuments)} />
                  {entryDocuments.length > 0 && <span className="mt-2 block text-xs text-[#8e988f]">{entryDocuments.map((file) => file.name).join(", ")}</span>}
                </label>
                <button className={buttonClass} type="submit">Save Entry</button>
              </form>
            </div>

            <div className={cardClass}>
              <h2 className="text-base font-semibold">Investment Breakdown</h2>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between gap-4"><dt className="text-[#939d94]">Principal invested</dt><dd>{money(selectedInvestment.principal)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-[#939d94]">Principal returned</dt><dd className="text-[#70d59a]">{money(totalsFor(selectedInvestment).principalReturned)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-[#939d94]">Principal outstanding</dt><dd className="text-[#e5c46c]">{money(totalsFor(selectedInvestment).principalOutstanding)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-[#939d94]">Rental income</dt><dd>{money(totalsFor(selectedInvestment).rental)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-[#939d94]">Interest income</dt><dd>{money(totalsFor(selectedInvestment).interest)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-[#939d94]">Investment sale profit</dt><dd>{money(totalsFor(selectedInvestment).saleProfit)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-[#939d94]">Other income</dt><dd>{money(totalsFor(selectedInvestment).otherIncome)}</dd></div>
              </dl>

              <h3 className="mt-7 text-sm font-semibold">Transaction History</h3>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[#7e887f]"><tr className="border-b border-[#252b26]"><th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Type</th><th className="py-2 pr-3">Amount</th><th className="py-2 pr-3">Method</th><th className="py-2">Notes / Documents</th></tr></thead>
                  <tbody>
                    {selectedInvestment.entries.map((entry) => (
                      <tr key={entry.id} className="border-b border-[#252b26]">
                        <td className="whitespace-nowrap py-3 pr-3">{entry.date}</td>
                        <td className="whitespace-nowrap py-3 pr-3">{entry.type}</td>
                        <td className="whitespace-nowrap py-3 pr-3">{money(entry.amount)}</td>
                        <td className="whitespace-nowrap py-3 pr-3">{entry.paymentMethod}</td>
                        <td className="py-3">{[entry.notes, ...entry.documents.map((document) => document.name)].filter(Boolean).join(" · ") || "—"}</td>
                      </tr>
                    ))}
                    {selectedInvestment.entries.length === 0 && (
                      <tr><td colSpan={5} className="py-6 text-center text-[#788279]">No income or principal-return entries recorded.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        <p className="text-xs text-[#687169]">
          Principal is excluded from income totals. Rental income, interest income and investment sale profit are reported separately from the diamond business. Supporting documents are listed in this Phase 2 prototype; secure file storage and retrieval will be connected in the infrastructure phase.
        </p>
      </main>
    </AppLayout>
  );
}
