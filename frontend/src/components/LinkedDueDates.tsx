"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";

const formatInr = (value: string | number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

type Obligation = {
  id: string;
  direction: "receivable" | "payable";
  source: string;
  party_name: string;
  raised_on: string;
  amount: string;
  paid: string;
  outstanding: string;
  status: string;
  due_date: string | null;
  reminder: string | null;
};

function localToday() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function prettyDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function daysBetween(fromIso: string, toIso: string) {
  const [fy, fm, fd] = fromIso.split("-").map(Number);
  const [ty, tm, td] = toIso.split("-").map(Number);
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.max(0, Math.round((toMs - fromMs) / 86_400_000));
}

export default function LinkedDueDates({
  compact = false,
  limit,
}: {
  compact?: boolean;
  limit?: number;
}) {
  const [obligations, setObligations] = useState<Obligation[]>([]);
  const [today, setToday] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setToday(localToday());
    let active = true;
    api
      .get<Obligation[]>("/api/finance/obligations")
      .then((rows) => {
        if (active) setObligations(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (active) setObligations([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const overdue = useMemo(() => {
    if (!today) return [];
    return obligations
      .filter(
        (o) =>
          o.due_date !== null &&
          o.due_date < today &&
          Number(o.outstanding) > 0
      )
      .sort((a, b) => (a.due_date! < b.due_date! ? -1 : 1));
  }, [obligations, today]);

  const upcoming = useMemo(() => {
    if (!today) return [];
    return obligations
      .filter(
        (o) =>
          o.due_date !== null &&
          o.due_date >= today &&
          Number(o.outstanding) > 0
      )
      .sort((a, b) => (a.due_date! < b.due_date! ? -1 : 1));
  }, [obligations, today]);

  const allRows = [...overdue, ...upcoming];
  const rows = typeof limit === "number" ? allRows.slice(0, limit) : allRows;

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-[#edf2ed]">
            Notifications
          </h2>
          <p className="mt-1 text-xs text-[#879188]">
            Overdue and upcoming financial obligations.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {overdue.length > 0 && (
            <span className="rounded-full border border-[#7b433d] bg-[#281a18] px-2.5 py-1 text-[11px] font-medium text-[#f0b5aa]">
              {overdue.length} overdue
            </span>
          )}
          <span className="rounded-full border border-[#303a32] px-2.5 py-1 text-[11px] text-[#aab4ab]">
            {allRows.length} total
          </span>
        </div>
      </div>

      {loading ? (
        <p className="rounded-lg border border-dashed border-[#303a32] px-4 py-7 text-center text-sm text-[#879188]">
          Loading notifications…
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#303a32] px-4 py-7 text-center text-sm text-[#879188]">
          No overdue or upcoming obligations.
        </p>
      ) : (
        <div className="space-y-2">
          {rows.map((item) => {
            const isOverdue = item.due_date !== null && item.due_date < today;
            const daysOver =
              isOverdue && item.due_date ? daysBetween(item.due_date, today) : 0;

            return (
              <Link
                key={item.id}
                href="/payments"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3.5 py-2.5 transition hover:border-[#3b4b3e]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-[#f0f2ee]">
                      {item.party_name}
                    </span>
                    <span className="rounded border border-[#2e3830] bg-[#1a201b] px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-[#9ca59d]">
                      {item.direction}
                    </span>
                    <span className="text-[11px] text-[#858d85]">
                      {item.source}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#858d85]">
                    <span>Due: {item.due_date ? prettyDate(item.due_date) : "—"}</span>
                    {!compact && (
                      <>
                        <span>Original: {formatInr(item.amount)}</span>
                        <span>Paid: {formatInr(item.paid)}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-sm font-semibold tabular-nums text-[#f0f2ee]">
                    {formatInr(item.outstanding)}
                  </div>
                  <div
                    className={`mt-0.5 text-[11px] font-medium ${
                      isOverdue ? "text-[#f0b5aa]" : "text-[#64c990]"
                    }`}
                  >
                    {isOverdue
                      ? `${daysOver} ${daysOver === 1 ? "day" : "days"} overdue`
                      : "Upcoming"}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
