
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api, ApiError } from "@/lib/api";
import { downloadObjectsCsv } from "@/lib/csv";

type EntryType =
  | "Principal Returned"
  | "Rental Income"
  | "Interest Income"
  | "Investment Sale Profit"
  | "Other Income";

type PaymentMethod =
  | "Cash"
  | "Bank Transfer"
  | "UPI"
  | "Cheque"
  | "Other";

type InvestmentEntry = {
  id: string;
  date: string;
  due_date: string | null;
  entry_type: EntryType;
  amount: number | string;
  payment_method: PaymentMethod;
  notes: string;
};

type Investment = {
  id: string;
  name: string;
  category: string;
  principal: number | string;
  principal_returned: number | string;
  active_principal: number | string;
  total_profit: number | string;
  date: string;
  payment_method: PaymentMethod;
  notes: string;
  entries: InvestmentEntry[];
};

const categories = [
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

const cardClass =
  "rounded-xl border border-[#252b26] bg-[#111512] p-5";

const inputClass =
  "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";

const buttonClass =
  "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#318c5b] disabled:cursor-not-allowed disabled:opacity-50";

const labelClass = "block text-xs text-[#aab3aa]";

const money = (value: number | string) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

function localDate() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export default function OtherProfitsPage() {
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    const today = localDate();
    setInvestmentDate(today);
    setEntryDate(today);
  }, []);

  // Investment form
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Shares");
  const [principal, setPrincipal] = useState("");
  const [investmentDate, setInvestmentDate] = useState("");
  const [investmentPayment, setInvestmentPayment] =
    useState<PaymentMethod>("Bank Transfer");
  const [investmentNotes, setInvestmentNotes] = useState("");

  // Transaction form
  const [entryType, setEntryType] =
    useState<EntryType>("Interest Income");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryDate, setEntryDate] = useState("");
  const [entryDueDate, setEntryDueDate] = useState("");
  const [entryPayment, setEntryPayment] =
    useState<PaymentMethod>("Bank Transfer");
  const [entryNotes, setEntryNotes] = useState("");

  const loadAll = useCallback(async () => {
    try {
      const rows = await api.get<Investment[]>(
        "/api/other-profits/investments"
      );

      setInvestments(rows);
      setSelectedId((current) =>
        current && rows.some((item) => item.id === current)
          ? current
          : rows[0]?.id ?? ""
      );
    } catch (err) {
      setError(true);
      setMessage(
        err instanceof ApiError
          ? err.message
          : "Failed to load investments."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedInvestment =
    investments.find((item) => item.id === selectedId) ?? null;

  const summary = useMemo(() => {
    return investments.reduce(
      (total, investment) => {
        total.principalInvested += Number(investment.principal) || 0;
        total.principalReturned +=
          Number(investment.principal_returned) || 0;
        total.principalOutstanding +=
          Number(investment.active_principal) || 0;
        total.income += Number(investment.total_profit) || 0;

        for (const entry of investment.entries ?? []) {
          const amount = Number(entry.amount) || 0;

          if (entry.entry_type === "Rental Income") {
            total.rental += amount;
          } else if (entry.entry_type === "Interest Income") {
            total.interest += amount;
          } else if (entry.entry_type === "Investment Sale Profit") {
            total.saleProfit += amount;
          }
        }

        return total;
      },
      {
        principalInvested: 0,
        principalReturned: 0,
        principalOutstanding: 0,
        income: 0,
        rental: 0,
        interest: 0,
        saleProfit: 0,
      }
    );
  }, [investments]);

  async function handleCreateInvestment(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!name.trim() || !investmentDate) {
      setError(true);
      setMessage("Enter an investment name and transaction date.");
      return;
    }

    if (!Number.isFinite(Number(principal)) || Number(principal) < 0) {
      setError(true);
      setMessage("Enter a valid principal amount.");
      return;
    }

    setSaving(true);
    setMessage("");

    try {
      const created = await api.post<Investment>(
        "/api/other-profits/investments",
        {
          name: name.trim(),
          category,
          principal: principal || "0",
          date: investmentDate,
          payment_method: investmentPayment,
          notes: investmentNotes.trim(),
        }
      );

      setName("");
      setPrincipal("");
      setInvestmentNotes("");
      setSelectedId(created.id);

      setError(false);
      setMessage("Investment saved successfully.");

      await loadAll();
      setSelectedId(created.id);
    } catch (err) {
      setError(true);
      setMessage(
        err instanceof ApiError
          ? err.message
          : "Could not save investment."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleAddEntry(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!selectedInvestment) return;

    const amount = Number(entryAmount);
    const outstanding =
      Number(selectedInvestment.active_principal) || 0;

    if (!Number.isFinite(amount) || amount <= 0 || !entryDate) {
      setError(true);
      setMessage("Enter a valid amount and transaction date.");
      return;
    }

    if (
      entryType === "Principal Returned" &&
      amount > outstanding + 0.005
    ) {
      setError(true);
      setMessage(
        `Principal returned cannot exceed ${money(outstanding)} outstanding.`
      );
      return;
    }

    setSaving(true);
    setMessage("");

    try {
      await api.post(
        `/api/other-profits/investments/${selectedInvestment.id}/entries`,
        {
          date: entryDate,
          due_date: entryDueDate || null,
          entry_type: entryType,
          amount: entryAmount,
          payment_method: entryPayment,
          notes: entryNotes.trim(),
        }
      );

      setEntryAmount("");
      setEntryDueDate("");
      setEntryNotes("");

      setError(false);
      setMessage(`${entryType} recorded successfully.`);

      await loadAll();
    } catch (err) {
      setError(true);
      setMessage(
        err instanceof ApiError
          ? err.message
          : "Could not record transaction."
      );
    } finally {
      setSaving(false);
    }
  }

  const exportOtherProfits = () => downloadObjectsCsv(`bizflow-other-profits-${new Date().toISOString().slice(0, 10)}.csv`, investments as unknown as Record<string, unknown>[]);

  return (
    <AppLayout>
      <main className="page-shell">
        <header>
          <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">
            BUSINESS / OTHER PROFITS
          </p>
          <div className="flex items-center justify-between gap-3"><h1 className="mt-2 text-2xl font-semibold text-[#f0f2ee]">
            Other Profits &amp; Investments
          </h1><button type="button" onClick={exportOtherProfits} className="rounded-lg border border-[#347c50] px-3 py-2 text-xs text-[#b8e7c7]">Export CSV</button></div>
          <p className="mt-1 text-sm text-[#879188]">
            Track external investments, principal returns and income
            separately from diamond-business profits.
          </p>
        </header>

        {message && (
          <div
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
              error
                ? "border-red-900/50 bg-red-950/20 text-red-300"
                : "border-[#304234] bg-[#131b15] text-[#b9e6c9]"
            }`}
          >
            <span>{message}</span>
            <button
              type="button"
              onClick={() => setMessage("")}
              aria-label="Dismiss message"
              className="text-lg opacity-70 hover:opacity-100"
            >
              Ã—
            </button>
          </div>
        )}

        {/* Summary */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["Principal Invested", summary.principalInvested],
            ["Principal Returned", summary.principalReturned],
            ["Principal Outstanding", summary.principalOutstanding],
            ["Total Investment Income", summary.income],
          ].map(([label, value]) => (
            <div className={cardClass} key={String(label)}>
              <p className="text-xs text-[#939d94]">{label}</p>
              <p className="mt-3 text-xl font-semibold tabular-nums">
                {money(Number(value))}
              </p>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[
            ["Rental Income", summary.rental],
            ["Interest Income", summary.interest],
            ["Investment Sale Profit", summary.saleProfit],
          ].map(([label, value]) => (
            <div className={cardClass} key={String(label)}>
              <p className="text-xs text-[#939d94]">{label}</p>
              <p className="mt-2 text-lg font-semibold tabular-nums">
                {money(Number(value))}
              </p>
            </div>
          ))}
        </section>

        {/* Create Investment */}
        <section className={cardClass}>
          <div className="mb-5">
            <h2 className="text-base font-semibold">Add Investment</h2>
            <p className="mt-1 text-xs text-[#788279]">
              Record the original capital invested. Income and principal
              returns are recorded separately.
            </p>
          </div>

          <form
            onSubmit={handleCreateInvestment}
            className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
          >
            <label className={labelClass}>
              Investment name *
              <input
                className={inputClass}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. ABC Ltd shares"
                required
              />
            </label>

            <label className={labelClass}>
              Investment category *
              <select
                className={inputClass}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                {categories.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>

            <label className={labelClass}>
              Principal amount (â‚¹) *
              <input
                className={inputClass}
                type="number"
                min="0"
                step="0.01"
                value={principal}
                onChange={(event) => setPrincipal(event.target.value)}
                placeholder="0.00"
                required
              />
            </label>

            <label className={labelClass}>
              Investment date *
              <input
                className={inputClass}
                type="date"
                value={investmentDate}
                onChange={(event) =>
                  setInvestmentDate(event.target.value)
                }
                required
              />
            </label>

            <label className={labelClass}>
              Payment method *
              <select
                className={inputClass}
                value={investmentPayment}
                onChange={(event) =>
                  setInvestmentPayment(
                    event.target.value as PaymentMethod
                  )
                }
              >
                {paymentMethods.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>

            <label className={labelClass}>
              Notes
              <input
                className={inputClass}
                value={investmentNotes}
                onChange={(event) =>
                  setInvestmentNotes(event.target.value)
                }
                placeholder="Optional details"
              />
            </label>

            <div className="md:col-span-2 xl:col-span-3">
              <button
                className={buttonClass}
                type="submit"
                disabled={saving}
              >
                {saving ? "Saving..." : "Save Investment"}
              </button>
            </div>
          </form>
        </section>

        {/* Investment Register */}
        <section className={cardClass}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">
                Investment Register
              </h2>
              <p className="mt-1 text-xs text-[#788279]">
                Select an investment to view its details and record
                transactions.
              </p>
            </div>
            <span className="text-xs text-[#8e988f]">
              {investments.length} investment(s)
            </span>
          </div>

          {loading ? (
            <p className="py-8 text-center text-sm text-[#879188]">
              Loading investments...
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-[#7e887f]">
                  <tr className="border-b border-[#252b26]">
                    {[
                      "Investment",
                      "Category",
                      "Date",
                      "Principal",
                      "Returned",
                      "Outstanding",
                      "Income / Profit",
                    ].map((heading) => (
                      <th
                        key={heading}
                        className="whitespace-nowrap px-3 py-3 font-medium"
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {investments.map((investment) => (
                    <tr
                      key={investment.id}
                      onClick={() => setSelectedId(investment.id)}
                      className={`cursor-pointer border-b border-[#252b26] hover:bg-[#171d18] ${
                        selectedId === investment.id
                          ? "bg-[#17251b]"
                          : ""
                      }`}
                    >
                      <td className="whitespace-nowrap px-3 py-4 font-medium text-[#8bd4a8]">
                        {investment.name}
                      </td>
                      <td className="whitespace-nowrap px-3 py-4">
                        {investment.category}
                      </td>
                      <td className="whitespace-nowrap px-3 py-4">
                        {investment.date}
                      </td>
                      <td className="whitespace-nowrap px-3 py-4">
                        {money(investment.principal)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-4 text-[#70d59a]">
                        {money(investment.principal_returned)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-4 text-[#e5c46c]">
                        {money(investment.active_principal)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-4 text-[#70d59a]">
                        {money(investment.total_profit)}
                      </td>
                    </tr>
                  ))}

                  {investments.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-10 text-center text-sm text-[#788279]"
                      >
                        No investments recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Selected Investment */}
        {selectedInvestment && (
          <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <div className={cardClass}>
              <h2 className="text-base font-semibold">
                Record Income / Principal Return
              </h2>
              <p className="mt-1 text-xs text-[#788279]">
                {selectedInvestment.name} Â· {selectedInvestment.category}
              </p>

              <form
                onSubmit={handleAddEntry}
                className="mt-5 space-y-4"
              >
                <label className={labelClass}>
                  Transaction type *
                  <select
                    className={inputClass}
                    value={entryType}
                    onChange={(event) =>
                      setEntryType(event.target.value as EntryType)
                    }
                  >
                    {entryTypes.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>

                {entryType === "Principal Returned" && (
                  <div className="rounded-lg border border-[#384536] bg-[#151c16] px-3 py-3 text-xs">
                    <p className="text-[#939d94]">
                      Remaining principal
                    </p>
                    <p className="mt-1 text-base font-semibold text-[#e5c46c]">
                      {money(selectedInvestment.active_principal)}
                    </p>
                  </div>
                )}

                <label className={labelClass}>
                  Transaction date *
                  <input
                    className={inputClass}
                    type="date"
                    value={entryDate}
                    onChange={(event) =>
                      setEntryDate(event.target.value)
                    }
                    required
                  />
                </label>

                <label className={labelClass}>
                  Due date (optional)
                  <input
                    className={inputClass}
                    type="date"
                    value={entryDueDate}
                    onChange={(event) =>
                      setEntryDueDate(event.target.value)
                    }
                  />
                </label>

                <label className={labelClass}>
                  Amount (â‚¹) *
                  <input
                    className={inputClass}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={entryAmount}
                    onChange={(event) =>
                      setEntryAmount(event.target.value)
                    }
                    placeholder="0.00"
                    required
                  />
                </label>

                <label className={labelClass}>
                  Payment method *
                  <select
                    className={inputClass}
                    value={entryPayment}
                    onChange={(event) =>
                      setEntryPayment(
                        event.target.value as PaymentMethod
                      )
                    }
                  >
                    {paymentMethods.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>

                <label className={labelClass}>
                  Notes
                  <input
                    className={inputClass}
                    value={entryNotes}
                    onChange={(event) =>
                      setEntryNotes(event.target.value)
                    }
                    placeholder="Optional details"
                  />
                </label>

                <button
                  className={buttonClass}
                  type="submit"
                  disabled={saving}
                >
                  {saving ? "Saving..." : "Save Transaction"}
                </button>
              </form>
            </div>

            {/* Investment Breakdown */}
            <div className={cardClass}>
              <h2 className="text-base font-semibold">
                Investment Breakdown
              </h2>

              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-[#939d94]">Principal invested</dt>
                  <dd>{money(selectedInvestment.principal)}</dd>
                </div>

                <div className="flex justify-between gap-4">
                  <dt className="text-[#939d94]">Principal returned</dt>
                  <dd className="text-[#70d59a]">
                    {money(selectedInvestment.principal_returned)}
                  </dd>
                </div>

                <div className="flex justify-between gap-4">
                  <dt className="text-[#939d94]">Principal outstanding</dt>
                  <dd className="text-[#e5c46c]">
                    {money(selectedInvestment.active_principal)}
                  </dd>
                </div>

                <div className="flex justify-between gap-4">
                  <dt className="text-[#939d94]">Total income / profit</dt>
                  <dd className="text-[#70d59a]">
                    {money(selectedInvestment.total_profit)}
                  </dd>
                </div>
              </dl>

              <h3 className="mt-7 text-sm font-semibold">
                Transaction History
              </h3>

              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[#7e887f]">
                    <tr className="border-b border-[#252b26]">
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Amount</th>
                      <th className="py-2 pr-3">Method</th>
                      <th className="py-2">Notes</th>
                    </tr>
                  </thead>

                  <tbody>
                    {(selectedInvestment.entries ?? []).map((entry) => (
                      <tr
                        key={entry.id}
                        className="border-b border-[#252b26]"
                      >
                        <td className="whitespace-nowrap py-3 pr-3">
                          {entry.date}
                          {entry.due_date && (
                            <span className="block text-[#879188]">
                              Due: {entry.due_date}
                            </span>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-3">
                          {entry.entry_type}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-3">
                          {money(entry.amount)}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-3">
                          {entry.payment_method}
                        </td>
                        <td className="py-3">
                          {entry.notes || "â€”"}
                        </td>
                      </tr>
                    ))}

                    {(selectedInvestment.entries ?? []).length === 0 && (
                      <tr>
                        <td
                          colSpan={5}
                          className="py-6 text-center text-[#788279]"
                        >
                          No transactions recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        <p className="text-xs text-[#687169]">
          Principal returns are kept separate from investment income.
          All investment records and transactions are stored through
          the BizFlow backend.
        </p>
      </main>
    </AppLayout>
  );
}
