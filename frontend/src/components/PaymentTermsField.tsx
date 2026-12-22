
"use client";

import { useEffect, useState } from "react";

type PaymentTermsFieldProps = {
  dealDate: string;
  termsDays: string;
  onTermsDaysChange: (value: string) => void;
  specificDate: string;
  onSpecificDateChange: (value: string) => void;
  mode: "days" | "specific";
  onModeChange: (value: "days" | "specific") => void;
};

function addCalendarDays(date: string, days: number) {
  if (!date || !Number.isInteger(days) || days < 0) return "";

  const [year, month, day] = date.split("-").map(Number);
  const result = new Date(year, month - 1, day);
  result.setDate(result.getDate() + days);

  const y = result.getFullYear();
  const m = String(result.getMonth() + 1).padStart(2, "0");
  const d = String(result.getDate()).padStart(2, "0");

  return `${y}-${m}-${d}`;
}

export default function PaymentTermsField({
  dealDate,
  termsDays,
  onTermsDaysChange,
  specificDate,
  onSpecificDateChange,
  mode,
  onModeChange,
}: PaymentTermsFieldProps) {
  const [preset, setPreset] = useState("custom");

  useEffect(() => {
    if (mode !== "days") return;
    setPreset(
      ["0", "7", "15", "30", "45", "60", "90"].includes(termsDays)
        ? termsDays
        : "custom",
    );
  }, [mode, termsDays]);

  const calculatedDate =
    mode === "specific"
      ? specificDate
      : addCalendarDays(dealDate, Number(termsDays));

  return (
    <div className="space-y-3 rounded-lg border border-[#303831] bg-[#0d100e] p-3">
      <label className="block text-sm font-medium text-[#e5ebe5]">
        Payment terms
      </label>

      <select
        className="w-full rounded-lg border border-[#303831] bg-[#111512] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]"
        value={mode === "specific" ? "specific" : preset}
        onChange={(e) => {
          const value = e.target.value;

          if (value === "specific") {
            onModeChange("specific");
            return;
          }

          onModeChange("days");

          if (value !== "custom") {
            onTermsDaysChange(value);
          } else {
            onTermsDaysChange("");
          }
        }}
      >
        <option value="0">Due immediately (0 days)</option>
        <option value="7">7 days</option>
        <option value="15">15 days</option>
        <option value="30">30 days</option>
        <option value="45">45 days</option>
        <option value="60">60 days</option>
        <option value="90">90 days</option>
        <option value="custom">Custom number of days</option>
        <option value="specific">Select a specific date</option>
      </select>

      {mode === "days" && preset === "custom" && (
        <div>
          <label className="text-xs text-[#aab4ab]">
            Number of calendar days
          </label>
          <input
            type="number"
            min="0"
            step="1"
            required
            className="mt-2 w-full rounded-lg border border-[#303831] bg-[#111512] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]"
            value={termsDays}
            onChange={(e) => onTermsDaysChange(e.target.value)}
            placeholder="Enter number of days"
          />
        </div>
      )}

      {mode === "specific" && (
        <div>
          <label className="text-xs text-[#aab4ab]">
            Select due date
          </label>
          <input
            type="date"
            required
            className="mt-2 w-full rounded-lg border border-[#303831] bg-[#111512] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]"
            value={specificDate}
            onChange={(e) => onSpecificDateChange(e.target.value)}
          />
        </div>
      )}

      <p className="text-xs text-[#64c990]">
        Calculated due date:{" "}
        {calculatedDate || "Select a valid date and payment term"}
      </p>

      <p className="text-[11px] text-[#879188]">
        Calendar days are counted, including Sundays and holidays.
      </p>
    </div>
  );
}
