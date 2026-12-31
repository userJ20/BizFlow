
"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api } from "@/lib/api";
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
  raised_on?: string;
  due_date?: string | null;
};

type DatePreset =
  | "all"
  | "today"
  | "week"
  | "month"
  | "quarter"
  | "year"
  | "custom";

function toIsoDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getPresetRange(preset: DatePreset): { start: string; end: string } | null {
  if (preset === "all" || preset === "custom") return null;
  const now = new Date();
  const end = toIsoDate(now);
  if (preset === "today") return { start: end, end };
  if (preset === "week") {
    const start = new Date(now);
    start.setDate(now.getDate() - now.getDay());
    return { start: toIsoDate(start), end };
  }
  if (preset === "month") {
    return { start: toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)), end };
  }
  if (preset === "quarter") {
    const qMonth = Math.floor(now.getMonth() / 3) * 3;
    return { start: toIsoDate(new Date(now.getFullYear(), qMonth, 1)), end };
  }
  return { start: toIsoDate(new Date(now.getFullYear(), 0, 1)), end };
}

type ReportTab = "Overview" | "Receivables & Payables" | "Activity Register";

const money = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);

const amount = (value: string | number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const cardClass =
  "rounded-xl border border-[#252b26] bg-[#111512] p-5";

const muted = "text-sm text-[#879188]";

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className={cardClass}>
      <p className={muted}>{label}</p>
      <p className="mt-2 text-2xl font-semibold text-[#f0f2ee]">
        {value}
      </p>
      {detail && (
        <p className="mt-2 text-xs text-[#78857c]">{detail}</p>
      )}
    </div>
  );
}

export default function FinancialReportsPage() {
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<ReportTab>("Overview");
  const [direction, setDirection] = useState("all");
  const [source, setSource] = useState("all");
  const [search, setSearch] = useState("");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  useEffect(() => {
    let active = true;

    api
      .get<Obligation[]>("/api/finance/obligations")
      .then((data) => {
        if (active) setObligations(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (active) setError("Unable to load financial obligations.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const dateFilteredObligations = useMemo(() => {
    const range =
      datePreset === "custom"
        ? customStart || customEnd
          ? { start: customStart || "0000-01-01", end: customEnd || "9999-12-31" }
          : null
        : getPresetRange(datePreset);

    if (!range) return obligations;

    return obligations.filter((item) => {
      const d = item.raised_on || "";
      if (!d) return true;
      return d >= range.start && d <= range.end;
    });
  }, [obligations, datePreset, customStart, customEnd]);

  const totals = useMemo(() => {
    return dateFilteredObligations.reduce(
      (result, item) => {
        const outstanding = amount(item.outstanding);
        const paid = amount(item.paid);

        if (item.direction === "receivable") {
          result.receivable += outstanding;
        } else {
          result.payable += outstanding;
        }

        result.paid += paid;
        result.obligationValue += amount(item.amount);
        return result;
      },
      {
        receivable: 0,
        payable: 0,
        paid: 0,
        obligationValue: 0,
      }
    );
  }, [dateFilteredObligations]);

  const sourceSummary = useMemo(() => {
    const grouped = new Map<
      string,
      {
        receivable: number;
        payable: number;
        paid: number;
        count: number;
      }
    >();

    for (const item of dateFilteredObligations) {
      const key = item.source || "Other";
      const current = grouped.get(key) ?? {
        receivable: 0,
        payable: 0,
        paid: 0,
        count: 0,
      };

      if (item.direction === "receivable") {
        current.receivable += amount(item.outstanding);
      } else {
        current.payable += amount(item.outstanding);
      }

      current.paid += amount(item.paid);
      current.count += 1;
      grouped.set(key, current);
    }

    return Array.from(grouped.entries()).sort((a, b) =>
      a[0].localeCompare(b[0])
    );
  }, [obligations]);

  const sources = useMemo(
    () => Array.from(new Set(obligations.map((item) => item.source))),
    [obligations]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();

    return obligations.filter((item) => {
      if (direction !== "all" && item.direction !== direction) {
        return false;
      }

      if (source !== "all" && item.source !== source) {
        return false;
      }

      if (
        query &&
        !`${item.party_name} ${item.source} ${item.status}`
          .toLowerCase()
          .includes(query)
      ) {
        return false;
      }

      return true;
    });
  }, [obligations, direction, source, search]);

  function exportCsv() {
    const header = [
      "Party",
      "Source",
      "Direction",
      "Amount",
      "Paid",
      "Outstanding",
      "Status",
    ];

    const rows = filtered.map((item) => [
      item.party_name,
      item.source,
      item.direction,
      amount(item.amount),
      amount(item.paid),
      amount(item.outstanding),
      item.status,
    ]);

    downloadCsv(`bizflow-financial-obligations-${new Date().toISOString().slice(0, 10)}.csv`, header, rows);
  }

  const tabs: ReportTab[] = [
    "Overview",
    "Receivables & Payables",
    "Activity Register",
  ];

  return (
    <AppLayout>
      <main className="mx-auto max-w-[1500px] space-y-6 p-4 text-[#eef2ee] md:p-7">
        <header>
          <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">
            FINANCIALS / REPORTS
          </p>
          <h1 className="mt-2 text-2xl font-semibold">
            Financial Reports
          </h1>
          <p className="mt-1 text-sm text-[#879188]">
            Financial obligation summaries from BizFlow PostgreSQL.
          </p>
        </header>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#252b26] bg-[#111512] p-3">
          {(
            [
              ["all", "All time"],
              ["today", "Today"],
              ["week", "This week"],
              ["month", "This month"],
              ["quarter", "This quarter"],
              ["year", "This year"],
              ["custom", "Custom"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setDatePreset(key)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                datePreset === key
                  ? "border-[#347c50] bg-[#173322] text-[#b8e7c7]"
                  : "border-[#2a322c] bg-[#0e120f] text-[#9ca59d] hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
          {datePreset === "custom" && (
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              <input
                type="date"
                aria-label="Start date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-lg border border-[#2a322c] bg-[#0e120f] px-2.5 py-1.5 text-xs text-[#f0f2ee]"
              />
              <span className="text-xs text-[#858d85]">to</span>
              <input
                type="date"
                aria-label="End date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-lg border border-[#2a322c] bg-[#0e120f] px-2.5 py-1.5 text-xs text-[#f0f2ee]"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {tabs.map((item) => (
            <button
              key={item}
              onClick={() => setTab(item)}
              className={`rounded-lg border px-3 py-2 text-sm ${
                tab === item
                  ? "border-[#347c50] bg-[#173322] text-[#b8e7c7]"
                  : "border-[#2a322c] bg-[#111512] text-[#b8c2ba]"
              }`}
            >
              {item}
            </button>
          ))}
        </div>

        {loading ? (
          <div className={cardClass}>
            <p className={muted}>Loading financial reports...</p>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-900/50 bg-red-950/20 p-5 text-sm text-red-300">
            {error}
          </div>
        ) : (
          <>
            {tab === "Overview" && (
              <>
                <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <Stat
                    label="Customer receivables"
                    value={money(totals.receivable)}
                    detail="Outstanding amounts owed to the business"
                  />
                  <Stat
                    label="Supplier payables"
                    value={money(totals.payable)}
                    detail="Outstanding amounts owed by the business"
                  />
                  <Stat
                    label="Payments recorded"
                    value={money(totals.paid)}
                    detail="Paid amounts across recorded obligations"
                  />
                  <Stat
                    label="Total obligation value"
                    value={money(totals.obligationValue)}
                    detail={`${obligations.length} recorded obligations`}
                  />
                </section>

                <section className={cardClass}>
                  <h2 className="text-lg font-semibold">
                    Financial breakdown by source
                  </h2>
                  <p className={`mt-1 ${muted}`}>
                    Outstanding receivables and payables grouped by module.
                  </p>

                  {sourceSummary.length === 0 ? (
                    <p className="mt-5 text-sm text-[#879188]">
                      No financial obligations recorded yet.
                    </p>
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full min-w-[600px] text-left text-sm">
                        <thead className="border-b border-[#303831] text-xs uppercase text-[#879188]">
                          <tr>
                            <th className="px-3 py-3">Source</th>
                            <th className="px-3 py-3 text-right">Receivables</th>
                            <th className="px-3 py-3 text-right">Payables</th>
                            <th className="px-3 py-3 text-right">Payments</th>
                            <th className="px-3 py-3 text-right">Records</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#252b26]">
                          {sourceSummary.map(([name, data]) => (
                            <tr key={name}>
                              <td className="px-3 py-3 font-medium">{name}</td>
                              <td className="px-3 py-3 text-right text-[#64c990]">
                                {money(data.receivable)}
                              </td>
                              <td className="px-3 py-3 text-right text-amber-300">
                                {money(data.payable)}
                              </td>
                              <td className="px-3 py-3 text-right">
                                {money(data.paid)}
                              </td>
                              <td className="px-3 py-3 text-right">
                                {data.count}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </>
            )}

            {tab === "Receivables & Payables" && (
              <section className={cardClass}>
                <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Party obligations</h2><button type="button" onClick={exportCsv} className="rounded-lg border border-[#347c50] px-3 py-2 text-xs text-[#b8e7c7]">Export CSV</button></div>
                <p className={`mt-1 ${muted}`}>
                  Outstanding balances from the finance obligations API.
                </p>

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Stat
                    label="Receivables outstanding"
                    value={money(totals.receivable)}
                  />
                  <Stat
                    label="Payables outstanding"
                    value={money(totals.payable)}
                  />
                </div>

                <div className="mt-5 overflow-x-auto">
                  <table className="w-full min-w-[750px] text-left text-sm">
                    <thead className="border-b border-[#303831] text-xs uppercase text-[#879188]">
                      <tr>
                        <th className="px-3 py-3">Party</th>
                        <th className="px-3 py-3">Source</th>
                        <th className="px-3 py-3">Direction</th>
                        <th className="px-3 py-3 text-right">Amount</th>
                        <th className="px-3 py-3 text-right">Paid</th>
                        <th className="px-3 py-3 text-right">Outstanding</th>
                        <th className="px-3 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#252b26]">
                      {filtered.map((item) => (
                        <tr key={item.id}>
                          <td className="px-3 py-3 font-medium">
                            {item.party_name}
                          </td>
                          <td className="px-3 py-3">{item.source}</td>
                          <td className="px-3 py-3 capitalize">
                            {item.direction}
                          </td>
                          <td className="px-3 py-3 text-right">
                            {money(amount(item.amount))}
                          </td>
                          <td className="px-3 py-3 text-right">
                            {money(amount(item.paid))}
                          </td>
                          <td className="px-3 py-3 text-right font-medium">
                            {money(amount(item.outstanding))}
                          </td>
                          <td className="px-3 py-3 capitalize text-[#a9b6ac]">
                            {item.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {filtered.length === 0 && (
                    <p className="py-6 text-center text-sm text-[#879188]">
                      No matching obligations found.
                    </p>
                  )}
                </div>
              </section>
            )}

            {tab === "Activity Register" && (
              <section className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">
                      Financial obligation register
                    </h2>
                    <p className={`mt-1 ${muted}`}>
                      This register lists obligations, not individual payment transactions.
                    </p>
                  </div>
                  <button
                    onClick={exportCsv}
                    className="rounded-lg border border-[#347c50] bg-[#173322] px-4 py-2.5 text-sm font-medium text-[#b8e7c7] hover:bg-[#1d402b]"
                  >
                    Export CSV
                  </button>
                </div>

                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search party or status..."
                    className="rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2 text-sm outline-none focus:border-[#347c50]"
                  />

                  <select
                    value={direction}
                    onChange={(event) => setDirection(event.target.value)}
                    className="rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2 text-sm"
                  >
                    <option value="all">All directions</option>
                    <option value="receivable">Receivables</option>
                    <option value="payable">Payables</option>
                  </select>

                  <select
                    value={source}
                    onChange={(event) => setSource(event.target.value)}
                    className="rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2 text-sm"
                  >
                    <option value="all">All sources</option>
                    {sources.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full min-w-[700px] text-left text-sm">
                    <thead className="border-b border-[#303831] text-xs uppercase text-[#879188]">
                      <tr>
                        <th className="px-3 py-3">Party</th>
                        <th className="px-3 py-3">Source</th>
                        <th className="px-3 py-3">Direction</th>
                        <th className="px-3 py-3 text-right">Amount</th>
                        <th className="px-3 py-3 text-right">Outstanding</th>
                        <th className="px-3 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#252b26]">
                      {filtered.map((item) => (
                        <tr key={item.id}>
                          <td className="px-3 py-3">{item.party_name}</td>
                          <td className="px-3 py-3">{item.source}</td>
                          <td className="px-3 py-3 capitalize">
                            {item.direction}
                          </td>
                          <td className="px-3 py-3 text-right">
                            {money(amount(item.amount))}
                          </td>
                          <td className="px-3 py-3 text-right">
                            {money(amount(item.outstanding))}
                          </td>
                          <td className="px-3 py-3 capitalize">
                            {item.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {filtered.length === 0 && (
                    <p className="py-6 text-center text-sm text-[#879188]">
                      No matching records.
                    </p>
                  )}
                </div>

                <p className="mt-3 text-xs text-[#879188]">
                  {filtered.length} obligation record(s) shown.
                </p>
              </section>
            )}
          </>
        )}
      </main>
    </AppLayout>
  );
}
