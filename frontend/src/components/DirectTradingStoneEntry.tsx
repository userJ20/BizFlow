"use client";

import { useMemo, useState } from "react";
import PartySelect from "@/components/PartySelect";
import PaymentTermsField from "@/components/PaymentTermsField";
import { api, ApiError } from "@/lib/api";

type CertifiedRow = {
  ref: string;
  size: string;
  carats: string;
  rate: string;
};

type UncertifiedRow = {
  ref: string;
  carats: string;
  rate: string;
  discountType: "percent" | "fixed";
  discountValue: string;
};

const inputClass =
  "mt-1 w-full min-w-0 rounded-lg border border-[#303831] bg-[#0d100e] px-2.5 py-2 text-xs text-white outline-none focus:border-[#389966]";

export default function DirectTradingStoneEntry() {
  const [category, setCategory] = useState<"certified" | "uncertified">("certified");
  const [uncertifiedMode, setUncertifiedMode] = useState<"detailed" | "bulk">("detailed");
  const [batchNo, setBatchNo] = useState("");
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [supplierName, setSupplierName] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");

  const [currency, setCurrency] = useState<"INR" | "USD">("INR");
  const [exchangeRate, setExchangeRate] = useState("");

  const [certRows, setCertRows] = useState<CertifiedRow[]>([
    { ref: "", size: "", carats: "", rate: "" },
  ]);

  const [uncertRows, setUncertRows] = useState<UncertifiedRow[]>([
    { ref: "", carats: "", rate: "", discountType: "percent", discountValue: "0" },
  ]);

  const [bulkCarats, setBulkCarats] = useState("");
  const [bulkBaseAmount, setBulkBaseAmount] = useState("");
  const [bulkDiscountType, setBulkDiscountType] = useState<"percent" | "fixed">("percent");
  const [bulkDiscountValue, setBulkDiscountValue] = useState("0");

  const today = new Date();
  const defaultDate = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");

  const [dealDate, setDealDate] = useState(defaultDate);
  const [termsDays, setTermsDays] = useState("0");
  const [termsMode, setTermsMode] = useState<"days" | "specific">("days");
  const [specificDate, setSpecificDate] = useState("");

  const summary = useMemo(() => {
    const fx = currency === "USD" ? Number(exchangeRate) || 0 : 1;
    if (category === "certified") {
      let pieces = 0;
      let carats = 0;
      let total = 0;
      for (const r of certRows) {
        const c = Number(r.carats) || 0;
        const rate = Number(r.rate) || 0;
        if (c > 0 || rate > 0) pieces += 1;
        carats += c;
        total += Math.round(c * rate * 100) / 100;
      }
      const inrTotal = currency === "INR" ? total : Math.round(total * fx * 100) / 100;
      return { pieces, carats, total, inrTotal };
    }

    if (uncertifiedMode === "detailed") {
      let pieces = 0;
      let carats = 0;
      let total = 0;
      for (const r of uncertRows) {
        const c = Number(r.carats) || 0;
        const rate = Number(r.rate) || 0;
        const gross = Math.round(c * rate * 100) / 100;
        const dVal = Number(r.discountValue) || 0;
        const disc =
          r.discountType === "percent"
            ? Math.round(gross * (dVal / 100) * 100) / 100
            : Math.round(dVal * 100) / 100;
        const net = Math.max(0, Math.round((gross - disc) * 100) / 100);
        if (c > 0 || rate > 0) pieces += 1;
        carats += c;
        total += net;
      }
      const inrTotal = currency === "INR" ? total : Math.round(total * fx * 100) / 100;
      return { pieces, carats, total, inrTotal };
    }

    const base = Number(bulkBaseAmount) || 0;
    const dVal = Number(bulkDiscountValue) || 0;
    const disc =
      bulkDiscountType === "percent"
        ? Math.round(base * (dVal / 100) * 100) / 100
        : Math.round(dVal * 100) / 100;
    const total = Math.max(0, Math.round((base - disc) * 100) / 100);
    const inrTotal = currency === "INR" ? total : Math.round(total * fx * 100) / 100;
    return { pieces: 1, carats: Number(bulkCarats) || 0, total, inrTotal };
  }, [
    category,
    uncertifiedMode,
    currency,
    exchangeRate,
    certRows,
    uncertRows,
    bulkCarats,
    bulkBaseAmount,
    bulkDiscountType,
    bulkDiscountValue,
  ]);

  return (
    <div className="rounded-xl border border-[#252b26] bg-[#111512] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">
            Direct Trading — Stone Valuation &amp; Category
          </h3>
          <p className="text-xs text-neutral-400">
            Select Certified or Uncertified stones, currency, and payment terms.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setCategory("certified")}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              category === "certified"
                ? "bg-[#26774b] text-white"
                : "border border-[#303831] text-neutral-300"
            }`}
          >
            Certified Stones
          </button>
          <button
            type="button"
            onClick={() => setCategory("uncertified")}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              category === "uncertified"
                ? "bg-[#26774b] text-white"
                : "border border-[#303831] text-neutral-300"
            }`}
          >
            Uncertified Stones
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="block text-xs text-neutral-400">Batch / Deal Ref *</label>
          <input
            type="text"
            className={inputClass}
            placeholder="e.g. CERT-2026-01"
            value={batchNo}
            onChange={(e) => setBatchNo(e.target.value)}
          />
        </div>
        <PartySelect
          kind="supplier"
          label="Supplier"
          valueId={supplierId}
          valueName={supplierName}
          onChange={(id, name) => {
            setSupplierId(id);
            setSupplierName(name);
          }}
        />
        <div>
          <label className="block text-xs text-neutral-400">Currency</label>
          <select
            className={inputClass}
            value={currency}
            onChange={(e) => setCurrency(e.target.value as "INR" | "USD")}
          >
            <option value="INR">INR (₹)</option>
            <option value="USD">USD ($)</option>
          </select>
        </div>
        {currency === "USD" && (
          <div>
            <label className="block text-xs text-neutral-400">
              Manual USD → INR Rate *
            </label>
            <input
              type="number"
              step="0.0001"
              min="0.0001"
              className={inputClass}
              value={exchangeRate}
              onChange={(e) => setExchangeRate(e.target.value)}
              placeholder="e.g. 84.50"
            />
          </div>
        )}
      </div>

      {category === "certified" ? (
        <div className="space-y-2">
          {certRows.map((row, idx) => (
            <div key={idx} className="grid gap-2 sm:grid-cols-5">
              <input
                className={inputClass}
                placeholder="Cert / Stone Ref *"
                value={row.ref}
                onChange={(e) =>
                  setCertRows((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, ref: e.target.value } : r))
                  )
                }
              />
              <input
                className={inputClass}
                placeholder="Size"
                value={row.size}
                onChange={(e) =>
                  setCertRows((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, size: e.target.value } : r))
                  )
                }
              />
              <input
                type="number"
                step="0.001"
                className={inputClass}
                placeholder="Carats *"
                value={row.carats}
                onChange={(e) =>
                  setCertRows((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, carats: e.target.value } : r))
                  )
                }
              />
              <input
                type="number"
                step="0.01"
                className={inputClass}
                placeholder={`Rate/ct (${currency}) *`}
                value={row.rate}
                onChange={(e) =>
                  setCertRows((prev) =>
                    prev.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r))
                  )
                }
              />
              <div className="flex items-center justify-between pt-1 text-xs text-neutral-300">
                <span>
                  {((Number(row.carats) || 0) * (Number(row.rate) || 0)).toFixed(2)} {currency}
                </span>
                {certRows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setCertRows((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-red-400 hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setCertRows((prev) => [...prev, { ref: "", size: "", carats: "", rate: "" }])
            }
            className="text-xs font-medium text-[#5bc98c] hover:underline"
          >
            + Add Certified Stone
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setUncertifiedMode("detailed")}
              className={`rounded px-2.5 py-1 text-xs ${
                uncertifiedMode === "detailed"
                  ? "bg-[#26774b] text-white"
                  : "bg-[#1a201b] text-neutral-300"
              }`}
            >
              Detailed Entry
            </button>
            <button
              type="button"
              onClick={() => setUncertifiedMode("bulk")}
              className={`rounded px-2.5 py-1 text-xs ${
                uncertifiedMode === "bulk"
                  ? "bg-[#26774b] text-white"
                  : "bg-[#1a201b] text-neutral-300"
              }`}
            >
              Bulk Entry
            </button>
          </div>

          {uncertifiedMode === "detailed" ? (
            <div className="space-y-2">
              {uncertRows.map((row, idx) => (
                <div key={idx} className="grid gap-2 sm:grid-cols-5">
                  <input
                    className={inputClass}
                    placeholder="Stone Ref (optional)"
                    value={row.ref}
                    onChange={(e) =>
                      setUncertRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, ref: e.target.value } : r))
                      )
                    }
                  />
                  <input
                    type="number"
                    step="0.001"
                    className={inputClass}
                    placeholder="Carats"
                    value={row.carats}
                    onChange={(e) =>
                      setUncertRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, carats: e.target.value } : r))
                      )
                    }
                  />
                  <input
                    type="number"
                    step="0.01"
                    className={inputClass}
                    placeholder={`Rate/ct (${currency})`}
                    value={row.rate}
                    onChange={(e) =>
                      setUncertRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, rate: e.target.value } : r))
                      )
                    }
                  />
                  <select
                    className={inputClass}
                    value={row.discountType}
                    onChange={(e) =>
                      setUncertRows((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? { ...r, discountType: e.target.value as "percent" | "fixed" }
                            : r
                        )
                      )
                    }
                  >
                    <option value="percent">Disc %</option>
                    <option value="fixed">Disc Fixed</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    className={inputClass}
                    placeholder="Discount"
                    value={row.discountValue}
                    onChange={(e) =>
                      setUncertRows((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, discountValue: e.target.value } : r
                        )
                      )
                    }
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setUncertRows((prev) => [
                    ...prev,
                    { ref: "", carats: "", rate: "", discountType: "percent", discountValue: "0" },
                  ])
                }
                className="text-xs font-medium text-[#5bc98c] hover:underline"
              >
                + Add Uncertified Stone
              </button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-4">
              <input
                type="number"
                step="0.001"
                className={inputClass}
                placeholder="Total Carats (optional)"
                value={bulkCarats}
                onChange={(e) => setBulkCarats(e.target.value)}
              />
              <input
                type="number"
                step="0.01"
                className={inputClass}
                placeholder={`Base Amount (${currency})`}
                value={bulkBaseAmount}
                onChange={(e) => setBulkBaseAmount(e.target.value)}
              />
              <select
                className={inputClass}
                value={bulkDiscountType}
                onChange={(e) => setBulkDiscountType(e.target.value as "percent" | "fixed")}
              >
                <option value="percent">Discount %</option>
                <option value="fixed">Fixed Discount</option>
              </select>
              <input
                type="number"
                step="0.01"
                className={inputClass}
                placeholder="Discount Value"
                value={bulkDiscountValue}
                onChange={(e) => setBulkDiscountValue(e.target.value)}
              />
            </div>
          )}
        </div>
      )}

      <PaymentTermsField
        dealDate={dealDate}
        termsDays={termsDays}
        onTermsDaysChange={setTermsDays}
        mode={termsMode}
        onModeChange={setTermsMode}
        specificDate={specificDate}
        onSpecificDateChange={setSpecificDate}
      />

      <div className="grid gap-3 rounded-lg border border-[#252b26] bg-[#0d100e] p-3 text-xs sm:grid-cols-4">
        <div>
          <span className="text-neutral-400">Total Pieces</span>
          <p className="mt-0.5 font-semibold text-white">{summary.pieces}</p>
        </div>
        <div>
          <span className="text-neutral-400">Total Carats</span>
          <p className="mt-0.5 font-semibold text-white">{summary.carats.toFixed(3)}</p>
        </div>
        <div>
          <span className="text-neutral-400">Total ({currency})</span>
          <p className="mt-0.5 font-semibold text-[#66d496]">
            {summary.total.toFixed(2)} {currency}
          </p>
        </div>
        {currency === "USD" && (
          <div>
            <span className="text-neutral-400">INR Equivalent</span>
            <p className="mt-0.5 font-semibold text-white">₹{summary.inrTotal.toFixed(2)}</p>
          </div>
        )}
      </div>

      {saveMsg && <p className="text-xs text-[#8be0ac]">{saveMsg}</p>}
      <button
        type="button"
        disabled={saving}
        onClick={async () => {
          setSaveMsg("");
          if (!batchNo.trim() || !supplierName.trim() || summary.carats <= 0) {
            setSaveMsg("Enter Batch Ref, Supplier, and valid carats > 0.");
            return;
          }
          setSaving(true);
          try {
            const items =
              category === "certified"
                ? certRows
                : uncertifiedMode === "detailed"
                  ? uncertRows
                  : [{ carats: bulkCarats, base: bulkBaseAmount, discountType: bulkDiscountType, discountValue: bulkDiscountValue }];
            const avgRate = summary.carats > 0 ? (summary.inrTotal / summary.carats).toFixed(2) : "0.00";
            await api.post("/api/trading/batches", {
              batch_no: batchNo.trim(),
              supplier: supplierName.trim(),
              supplier_id: supplierId,
              original_carats: summary.carats.toFixed(3),
              purchase_rate: Number(avgRate) > 0 ? avgRate : null,
              stone_category: category,
              entry_mode: category === "uncertified" ? uncertifiedMode : "detailed",
              currency,
              exchange_rate: currency === "USD" ? exchangeRate : null,
              foreign_amount: currency === "USD" ? summary.total.toFixed(2) : null,
              deal_date: dealDate || null,
              payment_terms_days: termsMode === "days" ? Number(termsDays) || 0 : null,
              due_date: termsMode === "specific" && specificDate ? specificDate : null,
              stone_items_json: JSON.stringify(items),
            });
            setSaveMsg("Stone deal persisted to PostgreSQL.");
          } catch (err) {
            setSaveMsg(err instanceof ApiError ? err.message : "Failed to save stone deal.");
          } finally {
            setSaving(false);
          }
        }}
        className="rounded-lg bg-[#26774b] px-4 py-2 text-xs font-medium text-white hover:bg-[#318c5b] disabled:opacity-50"
      >
        {saving ? "Saving..." : "Save Stone Deal to Backend"}
      </button>
    </div>
  );
}
