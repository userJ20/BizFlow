
"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { getLinkedDueDates, type LinkedDueDate } from "@/lib/reminders";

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

export default function LinkedDueDates({
  compact = false,
  limit,
}: {
  compact?: boolean;
  limit?: number;
}) {
  const [items, setItems] = useState<LinkedDueDate[]>([]);
  const [today, setToday] = useState("");

  useEffect(() => {
    setToday(localToday());
    setItems(getLinkedDueDates());
  }, []);

  const visible = useMemo(() => {
    const filtered = items.filter((item) => item.dueDate >= today);
    return typeof limit === "number" ? filtered.slice(0, limit) : filtered;
  }, [items, today, limit]);

  const overdue = useMemo(
    () => items.filter((item) => item.dueDate < today),
    [items, today],
  );

  const rows = [...overdue, ...visible];

  return (
    <section className="rounded-xl border border-[#252d27] bg-[#101511] p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-[#edf2ed]">
            Notifications
          </h2>
          <p className="mt-1 text-xs text-[#879188]">
            Important reminders collected from your business modules.
          </p>
        </div>

        <span className="rounded-full border border-[#303a32] px-2.5 py-1 text-[11px] text-[#aab4ab]">
          {items.length} total
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[#303a32] px-4 py-7 text-center text-sm text-[#879188]">
          No notifications found. Add an optional due date to a record in its
          business module.
        </p>
      ) : (
        <div className={compact ? "space-y-2" : "space-y-2.5"}>
          {rows.map((item) => {
            const isOverdue = item.dueDate < today;
            const isToday = item.dueDate === today;

            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#252d27] bg-[#0c100d] p-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-[#e5ebe5]">
                      {item.title}
                    </p>

                    <span className="rounded-full border border-[#303a32] px-2 py-0.5 text-[10px] text-[#aab4ab]">
                      {item.source}
                    </span>

                    {isOverdue && (
                      <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-[10px] text-red-300">
                        Overdue
                      </span>
                    )}

                    {isToday && (
                      <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                        Due today
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-xs text-[#879188]">
                    {item.party}
                    {item.detail ? ` · ${item.detail}` : ""}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <span className="whitespace-nowrap text-xs tabular-nums text-[#c2ccc3]">
                    {prettyDate(item.dueDate)}
                  </span>

                  <Link
                    href={item.href}
                    className="text-xs font-medium text-[#70d49a] hover:underline"
                  >
                    Open module →
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
