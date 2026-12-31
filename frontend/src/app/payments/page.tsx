
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import AppLayout from "@/components/AppLayout";
import { api, ApiError } from "@/lib/api";
import { downloadCsv } from "@/lib/csv";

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
  currency?: string;
  exchange_rate?: string | number | null;
  foreign_amount?: string | number | null;
};

type Account = {
  id: string;
  name: string;
  kind: "cash" | "bank";
};

type PaymentHistory = {
  id: string;
  paid_on: string;
  party_name: string;
  direction: string;
  amount: string | number;
  method: string;
  reference: string;
  currency?: "INR" | "USD";
  exchange_rate?: string | number | null;
  foreign_amount?: string | number | null;
};

type Filter = "all" | "receivable" | "payable";
type BrokerageStatusFilter = "all" | "pending" | "partial" | "paid";
type Tab = "Payments" | "Brokerage" | "History";

const money = (value: number | string) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const inputClass =
  "w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";
const buttonClass =
  "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#318c5b] disabled:opacity-50";

const today = () => new Date().toLocaleDateString("en-CA");

export default function PaymentsPage() {
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [payments, setPayments] = useState<PaymentHistory[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [brokerageStatusFilter, setBrokerageStatusFilter] =
    useState<BrokerageStatusFilter>("all");
  const [tab, setTab] = useState<Tab>("Payments");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const [selectedObId, setSelectedObId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [method, setMethod] = useState("bank");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState("");
  const [newDueDate, setNewDueDate] = useState("");
  const [paymentCurrency, setPaymentCurrency] = useState<"INR" | "USD">("INR");
  const [paymentRate, setPaymentRate] = useState("");
  const [historySearch, setHistorySearch] = useState("");

  useEffect(() => {
    setPaidOn(today());
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);

    try {
      const [obs, accs, pays] = await Promise.all([
        api.get<Obligation[]>("/api/finance/obligations"),
        api.get<Account[]>("/api/finance/accounts"),
        api.get<PaymentHistory[]>("/api/finance/payments"),
      ]);

      setObligations(obs);
      setAccounts(accs);
      setPayments(pays);

      if (accs.length > 0 && !accs.some((a) => a.id === accountId)) {
        setAccountId(accs[0].id);
      }
    } catch (err) {
      setMessage(
        err instanceof ApiError ? err.message : "Failed to load payments."
      );
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openObligations = useMemo(
    () =>
      obligations.filter(
        (ob) =>
          Number(ob.outstanding) > 0 &&
          (filter === "all" || ob.direction === filter)
      ),
    [obligations, filter]
  );

  const brokerageObligations = useMemo(
    () =>
      obligations.filter(
        (ob) =>
          ob.source === "brokerage" &&
          (brokerageStatusFilter === "all" ||
            ob.status === brokerageStatusFilter)
      ),
    [obligations, brokerageStatusFilter]
  );

  async function handlePay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedObId || !accountId) {
      setMessage("Select an obligation and account.");
      return;
    }

    const selected = obligations.find((ob) => ob.id === selectedObId);
    const value = Number(paymentAmount);

    if (!selected || !Number.isFinite(value) || value <= 0) {
      setMessage("Enter a valid payment amount.");
      return;
    }

    if (paymentCurrency === "USD" && (!paymentRate || Number(paymentRate) <= 0)) {
      setMessage("Enter the exchange rate for this USD payment.");
      return;
    }
    const inrValue = paymentCurrency === "USD" ? value * Number(paymentRate) : value;
    if (inrValue > Number(selected.outstanding)) {
      setMessage("Payment cannot exceed the outstanding amount.");
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      await api.post(
        `/api/finance/obligations/${selectedObId}/payments`,
        {
          id: crypto.randomUUID(),
          account_id: accountId,
          amount: paymentAmount,
          paid_on: paidOn,
          method,
          reference: reference.trim(),
          notes: "",
          currency: paymentCurrency,
          exchange_rate: paymentCurrency === "USD" ? paymentRate : null,
          ...(newDueDate ? { new_due_date: newDueDate } : {}),
        }
      );

      setSelectedObId("");
      setPaymentAmount("");
      setReference("");
      setPaymentRate("");
      setNewDueDate("");
      setMessage("Payment recorded successfully.");
      await loadAll();
    } catch (err) {
      setMessage(
        err instanceof ApiError ? err.message : "Payment could not be recorded."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateObligation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());

    setBusy(true);
    setMessage("");

    try {
      await api.post("/api/finance/obligations", {
        party_name: String(values.party_name),
        amount: Number(values.amount),
        due_date: values.due_date || null,
        source: "manual",
        direction: String(values.direction),
      });

      form.reset();
      setMessage("Obligation created successfully.");
      await loadAll();
    } catch (err) {
      setMessage(
        err instanceof ApiError ? err.message : "Could not create obligation."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());

    setBusy(true);
    setMessage("");

    try {
      await api.post("/api/finance/accounts", {
        name: String(values.name),
        kind: String(values.kind),
      });

      form.reset();
      setMessage("Account created successfully.");
      await loadAll();
    } catch (err) {
      setMessage(
        err instanceof ApiError ? err.message : "Could not create account."
      );
    } finally {
      setBusy(false);
    }
  }

  function exportHistory() {
    const rows = payments.filter((p) => `${p.party_name} ${p.reference} ${p.method}`.toLowerCase().includes(historySearch.toLowerCase()));
    downloadCsv(`bizflow-payment-history-${new Date().toISOString().slice(0, 10)}.csv`, ["Payment ID", "Date", "Party", "Direction", "Method", "Amount INR", "Currency", "Foreign Amount", "Exchange Rate", "Reference"], rows.map((p) => [p.id, p.paid_on, p.party_name, p.direction, p.method, p.amount, p.currency || "INR", p.foreign_amount || "", p.exchange_rate || "", p.reference]));
  }

  function exportPayments() {
    const rows = obligations.filter((o) => filter === "all" || o.direction === filter);
    downloadCsv(`bizflow-payments-${new Date().toISOString().slice(0, 10)}.csv`, ["Obligation ID", "Party", "Direction", "Source", "Currency", "Amount", "Paid", "Outstanding", "Status", "Due Date"], rows.map((o) => [o.id, o.party_name, o.direction, o.source, o.currency || "INR", o.amount, o.paid, o.outstanding, o.status, o.due_date]));
  }

  return (
    <AppLayout>
      <main className="page-shell text-[#eef2ee]">
        <header>
          <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">
            FINANCIALS / PAYMENTS
          </p>
          <h1 className="mt-2 text-2xl font-semibold text-[#f0f2ee]">
            Payments &amp; Receipts
          </h1>
          <p className="mt-1 text-sm text-[#879188]">
            Manage receivables, payables, brokerage and payment records.
          </p>
        </header>

        <nav className="flex flex-wrap gap-2">
          {(["Payments", "Brokerage", "History"] as const).map((item) => (
            <button
              key={item}
              onClick={() => {
                setTab(item);
                setMessage("");
              }}
              className={`rounded-lg border px-4 py-2 text-sm ${
                tab === item
                  ? "border-[#347c50] bg-[#173322] text-[#b8e7c7]"
                  : "border-[#303831] bg-[#111512] text-[#aab3aa]"
              }`}
            >
              {item}
            </button>
          ))}
        </nav>

        {message && (
          <div
            role="status"
            className="rounded-lg border border-[#304234] bg-[#131b15] px-4 py-3 text-sm text-[#b9e6c9]"
          >
            {message}
          </div>
        )}

        {loading ? (
          <div className={cardClass}>
            <p className="text-sm text-[#879188]">Loading financial records...</p>
          </div>
        ) : (
          <>
            {tab === "Payments" && (
              <>
                <div className="flex flex-wrap gap-2">
                  {(["all", "receivable", "payable"] as const).map((item) => (
                    <button
                      key={item}
                      onClick={() => setFilter(item)}
                      className={`rounded-lg px-4 py-2 text-xs font-medium capitalize ${
                        filter === item
                          ? "bg-[#26774b] text-white"
                          : "border border-[#303831] text-[#aab3aa]"
                      }`}
                    >
                      {item === "all" ? "All" : `${item}s`}
                    </button>
                  ))}
                </div>
                <div className="flex justify-end"><button type="button" className={buttonClass} onClick={exportPayments}>Export Payments CSV</button></div>

                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <section className={cardClass}>
                    <h2 className="text-base font-semibold">
                      Open Obligations
                    </h2>

                    <div className="mt-4 space-y-2">
                      {openObligations.length === 0 ? (
                        <p className="text-sm text-[#879188]">
                          No open obligations.
                        </p>
                      ) : (
                        openObligations.map((ob) => (
                          <div
                            key={ob.id}
                            className="flex items-center justify-between gap-3 rounded-lg border border-[#252b26] bg-[#0d100e] p-3"
                          >
                            <div>
                              <p className="text-sm font-medium">
                                {ob.party_name} Â·{" "}
                                <span className="capitalize">{ob.direction}</span>
                              </p>
                              <p className="mt-1 text-xs text-[#879188]">
                                {ob.source} Â· Outstanding:{" "}
                                {money(ob.outstanding)}
                              </p>
                              <p className="mt-1 text-xs text-[#78857c]">
                                Due: {ob.due_date || "Not set"} Â· {ob.status}
                              </p>
                            </div>

                            <button
                              className="rounded-lg border border-[#303831] px-3 py-1.5 text-xs text-[#83d6a2] hover:bg-[#171d18]"
                              onClick={() => {
                                setSelectedObId(ob.id);
                                setPaymentAmount(String(ob.outstanding));
                              }}
                            >
                              Pay
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </section>

                  <section className={cardClass}>
                    <h2 className="text-base font-semibold">Record Payment</h2>

                    <form onSubmit={handlePay} className="mt-4 space-y-3">
                      <select
                        className={inputClass}
                        value={selectedObId}
                        onChange={(event) => {
                          const id = event.target.value;
                          setSelectedObId(id);
                          const selected = obligations.find((ob) => ob.id === id);
                          setPaymentAmount(
                            selected ? String(selected.outstanding) : ""
                          );
                        }}
                        required
                      >
                        <option value="">Select obligation...</option>
                        {openObligations.map((ob) => (
                          <option key={ob.id} value={ob.id}>
                            {ob.party_name} ({ob.direction}) -{" "}
                            {money(ob.outstanding)}
                          </option>
                        ))}
                      </select>

                      <select
                        className={inputClass}
                        value={accountId}
                        onChange={(event) => setAccountId(event.target.value)}
                        required
                      >
                        <option value="">Select cash/bank account...</option>
                        {accounts.map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name} ({account.kind})
                          </option>
                        ))}
                      </select>

                      <input
                        className={inputClass}
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={paymentAmount}
                        onChange={(event) =>
                          setPaymentAmount(event.target.value)
                        }
                        placeholder="Payment amount"
                        required
                      />
                      <select className={inputClass} value={paymentCurrency} onChange={(event) => setPaymentCurrency(event.target.value as "INR" | "USD")}>
                        <option value="INR">Payment currency: INR</option>
                        <option value="USD">Payment currency: USD</option>
                      </select>
                      {paymentCurrency === "USD" && (
                        <input className={inputClass} type="number" min="0.0001" step="0.0001" value={paymentRate} onChange={(event) => setPaymentRate(event.target.value)} placeholder="USD → INR exchange rate" required />
                      )}

                      <input
                        className={inputClass}
                        type="date"
                        value={paidOn}
                        onChange={(event) => setPaidOn(event.target.value)}
                        required
                      />

                      <select
                        className={inputClass}
                        value={method}
                        onChange={(event) => setMethod(event.target.value)}
                        required
                      >
                        <option value="cash">Cash</option>
                        <option value="bank">Bank transfer</option>
                        <option value="upi">UPI</option>
                        <option value="cheque">Cheque</option>
                      </select>

                      <input
                        className={inputClass}
                        value={reference}
                        onChange={(event) => setReference(event.target.value)}
                        placeholder="Reference (optional)"
                      />

                      <label className="block text-xs text-[#879188]">
                        Revised due date (optional)
                        <input
                          className={`${inputClass} mt-2`}
                          type="date"
                          value={newDueDate}
                          onChange={(event) =>
                            setNewDueDate(event.target.value)
                          }
                        />
                      </label>

                      <button
                        type="submit"
                        disabled={busy || !accounts.length}
                        className={buttonClass}
                      >
                        {busy ? "Processing..." : "Submit Payment"}
                      </button>

                      {!accounts.length && (
                        <p className="text-xs text-amber-300">
                          Create a cash or bank account before recording payments.
                        </p>
                      )}
                    </form>
                  </section>
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                  <section className={cardClass}>
                    <h2 className="text-base font-semibold">
                      Add Receivable / Payable
                    </h2>

                    <form
                      onSubmit={handleCreateObligation}
                      className="mt-4 space-y-3"
                    >
                      <input
                        className={inputClass}
                        name="party_name"
                        placeholder="Party name"
                        required
                      />

                      <select
                        className={inputClass}
                        name="direction"
                        defaultValue="receivable"
                      >
                        <option value="receivable">Receivable</option>
                        <option value="payable">Payable</option>
                      </select>

                      <input
                        className={inputClass}
                        name="amount"
                        type="number"
                        min="0.01"
                        step="0.01"
                        placeholder="Amount"
                        required
                      />

                      <label className="block text-xs text-[#879188]">
                        Due date
                        <input
                          className={`${inputClass} mt-2`}
                          name="due_date"
                          type="date"
                        />
                      </label>

                      <button disabled={busy} className={buttonClass}>
                        Create Obligation
                      </button>
                    </form>
                  </section>

                  <section className={cardClass}>
                    <h2 className="text-base font-semibold">
                      Add Cash / Bank Account
                    </h2>

                    <form
                      onSubmit={handleCreateAccount}
                      className="mt-4 space-y-3"
                    >
                      <input
                        className={inputClass}
                        name="name"
                        placeholder="Account name"
                        required
                      />

                      <select
                        className={inputClass}
                        name="kind"
                        defaultValue="bank"
                      >
                        <option value="cash">Cash</option>
                        <option value="bank">Bank</option>
                      </select>

                      <button disabled={busy} className={buttonClass}>
                        Create Account
                      </button>

                      <div className="border-t border-[#252b26] pt-3">
                        <p className="mb-2 text-xs text-[#879188]">
                          Existing accounts
                        </p>
                        {accounts.length === 0 ? (
                          <p className="text-sm text-[#879188]">
                            No accounts available.
                          </p>
                        ) : (
                          accounts.map((account) => (
                            <p
                              key={account.id}
                              className="py-1 text-sm text-[#c5cec7]"
                            >
                              {account.name} Â· {account.kind}
                            </p>
                          ))
                        )}
                      </div>
                    </form>
                  </section>
                </div>
              </>
            )}

            {tab === "Brokerage" && (
              <section className={cardClass}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-lg font-semibold">Brokerage Obligations</h2>
                    <p className="mt-1 text-sm text-[#879188]">
                      View brokerage amounts, payments and outstanding balances.
                    </p>
                  </div>

                  <select
                    className={`${inputClass} sm:max-w-[220px]`}
                    value={brokerageStatusFilter}
                    onChange={(event) =>
                      setBrokerageStatusFilter(
                        event.target.value as BrokerageStatusFilter
                      )
                    }
                    aria-label="Filter brokerage by payment status"
                  >
                    <option value="all">All</option>
                    <option value="pending">Pending</option>
                    <option value="partial">Partially Paid</option>
                    <option value="paid">Paid</option>
                  </select>
                </div>

                <div className="mt-5 space-y-3">
                  {brokerageObligations.length === 0 ? (
                    <p className="rounded-lg border border-[#252b26] bg-[#0d100e] p-4 text-sm text-[#879188]">
                      No brokerage records found for this filter.
                    </p>
                  ) : (
                    brokerageObligations.map((ob) => (
                      <div
                        key={ob.id}
                        className="rounded-lg border border-[#252b26] bg-[#0d100e] p-4"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <p className="font-medium text-[#f0f2ee]">
                              {ob.party_name}
                            </p>
                            <p className="mt-1 text-xs text-[#879188]">
                              Due: {ob.due_date || "Not set"}
                            </p>
                          </div>

                          <span
                            className={`w-fit rounded-full px-3 py-1 text-xs font-medium capitalize ${
                              ob.status === "paid"
                                ? "bg-[#173322] text-[#83d6a2]"
                                : ob.status === "partial"
                                  ? "bg-[#332b17] text-amber-200"
                                  : "bg-[#292d30] text-[#c4ccc6]"
                            }`}
                          >
                            {ob.status === "partial"
                              ? "Partially Paid"
                              : ob.status}
                          </span>
                        </div>

                        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div>
                            <p className="text-xs text-[#879188]">Total brokerage</p>
                            <p className="mt-1 text-sm font-semibold text-[#f0f2ee]">
                              {money(ob.amount)}
                              {ob.currency === "USD" && ob.foreign_amount && (
                                <span className="ml-1.5 text-xs font-normal text-neutral-400">
                                  (${Number(ob.foreign_amount).toFixed(2)} @ ₹{ob.exchange_rate})
                                </span>
                              )}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-[#879188]">Amount paid</p>
                            <p className="mt-1 text-sm font-semibold text-[#64c990]">
                              {money(ob.paid)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-[#879188]">Outstanding</p>
                            <p className="mt-1 text-sm font-semibold text-amber-200">
                              {money(ob.outstanding)}
                            </p>
                          </div>
                        </div>

                        {Number(ob.outstanding) > 0 && (
                          <div className="mt-4 flex justify-end">
                            <button
                              type="button"
                              className="rounded-lg border border-[#303831] px-3 py-2 text-xs font-medium text-[#83d6a2] hover:bg-[#171d18]"
                              onClick={() => {
                                setSelectedObId(ob.id);
                                setPaymentAmount(String(ob.outstanding));
                                setTab("Payments");
                                setMessage("Brokerage selected. Complete the payment details below.");
                              }}
                            >
                              Record Payment
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}

            {tab === "History" && (
              <section className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Payment History</h2><div className="flex gap-2"><input className={inputClass} value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} placeholder="Search party/reference" /><button type="button" className={buttonClass} onClick={exportHistory}>Export CSV</button></div></div>

                <div className="mt-4 space-y-2">
                  {payments.length === 0 ? (
                    <p className="text-sm text-[#879188]">
                      No payments recorded yet.
                    </p>
                  ) : (
                    payments.filter((payment) => `${payment.party_name} ${payment.reference} ${payment.method}`.toLowerCase().includes(historySearch.toLowerCase())).map((payment) => (
                      <div
                        key={payment.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#252b26] bg-[#0d100e] p-3 text-sm"
                      >
                        <div>
                          <p className="font-medium text-[#f0f2ee]">
                            {payment.party_name}
                          </p>
                          <p className="mt-1 text-xs text-[#879188]">
                            {payment.paid_on} Â· {payment.method}
                            {payment.reference
                              ? ` Â· ${payment.reference}`
                              : ""}
                          </p>
                        </div>

                        <span
                          className={
                            payment.direction === "receivable"
                              ? "text-[#64c990]"
                              : "text-amber-300"
                          }
                        >
                          {payment.direction === "receivable" ? "+" : "-"}
                          {money(payment.amount)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </AppLayout>
  );
}
