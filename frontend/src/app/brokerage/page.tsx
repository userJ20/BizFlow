
"use client";

import { useCallback, useEffect, useState } from "react";
import AppLayout from "@/components/AppLayout";
import PaymentTermsField from "@/components/PaymentTermsField";
import { api, ApiError } from "@/lib/api";

type BrokerageObligation = {
  id: string;
  party_name: string;
  amount: string | number;
  outstanding: string | number;
  status: string;
  due_date: string | null;
};

const money = (v: number | string) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(v) || 0);

const cardClass =
  "rounded-xl border border-[#252b26] bg-[#111512] p-4 sm:p-5";

const inputClass =
  "mt-2 w-full min-w-0 rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";

const buttonClass =
  "w-full rounded-lg bg-[#26774b] px-4 py-3 text-sm font-medium text-white hover:bg-[#318c5b] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto";

export default function BrokeragePage() {
  const [deals, setDeals] = useState<BrokerageObligation[]>([]);

  const [buyer, setBuyer] = useState("");
  const [seller, setSeller] = useState("");
  const [dealValue, setDealValue] = useState("");

  const [mode, setMode] = useState<"percent" | "fixed">("percent");
  const [rateValue, setRateValue] = useState("1");
  const [payer, setPayer] = useState<"buyer" | "seller">("buyer");

  const [dealDate, setDealDate] = useState("");
  const [termsDays, setTermsDays] = useState("0");
  const [termsMode, setTermsMode] = useState<"days" | "specific">("days");
  const [specificDueDate, setSpecificDueDate] = useState("");

  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const loadDeals = useCallback(async () => {
    try {
      const rows = await api.get<BrokerageObligation[]>(
        "/api/finance/obligations?source=brokerage"
      );
      setDeals(rows);
    } catch (err) {
      setMessage(
        err instanceof ApiError
          ? err.message
          : "Failed to load brokerage deals."
      );
    }
  }, []);

  useEffect(() => {
    const today = new Date();
    const localDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");

    setDealDate(localDate);
    void loadDeals();
  }, [loadDeals]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage("");

    if (termsMode === "days") {
      const days = Number(termsDays);

      if (!Number.isInteger(days) || days < 0) {
        setMessage("Please enter valid payment terms in days.");
        return;
      }
    }

    if (termsMode === "specific" && !specificDueDate) {
      setMessage("Please select a specific due date.");
      return;
    }

    if (
      termsMode === "specific" &&
      specificDueDate &&
      dealDate &&
      specificDueDate < dealDate
    ) {
      setMessage("Due date cannot be before the deal date.");
      return;
    }

    setSaving(true);

    try {
      await api.post("/api/finance/brokerage", {
        buyer: buyer.trim(),
        seller: seller.trim(),
        deal_value: dealValue,
        percent: mode === "percent" ? rateValue : null,
        fixed: mode === "fixed" ? rateValue : null,
        payer,
        deal_date: dealDate,
        terms_days: termsMode === "days" ? Number(termsDays) : 0,
        due_date:
          termsMode === "specific" ? specificDueDate : null,
      });

      setBuyer("");
      setSeller("");
      setDealValue("");
      setTermsDays("0");
      setTermsMode("days");
      setSpecificDueDate("");

      setMessage("Brokerage receivable saved successfully.");
      await loadDeals();
    } catch (err) {
      setMessage(
        err instanceof ApiError
          ? err.message
          : "Could not save brokerage deal."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppLayout>
      <main className="mx-auto max-w-[1500px] space-y-5 p-4 sm:space-y-6 sm:p-7">
        <header>
          <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">
            BUSINESS / BROKERAGE
          </p>

          <h1 className="mt-2 text-2xl font-semibold text-[#f0f2ee]">
            Brokerage
          </h1>

          <p className="mt-1 text-sm text-[#879188]">
            Record brokerage deals and track receivables.
          </p>
        </header>

        {message && (
          <div
            role="status"
            className="rounded-lg border border-[#304234] bg-[#131b15] px-4 py-3 text-sm text-[#b9e6c9]"
          >
            {message}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-6">
          <form onSubmit={handleSubmit} className={`${cardClass} space-y-4`}>
            <h2 className="text-base font-semibold text-[#f0f2ee]">
              New Brokerage Deal
            </h2>

            <div>
              <label className="text-sm text-[#aab4ac]">Buyer</label>
              <input
                className={inputClass}
                value={buyer}
                onChange={(e) => setBuyer(e.target.value)}
                placeholder="Enter buyer name"
                required
              />
            </div>

            <div>
              <label className="text-sm text-[#aab4ac]">Seller</label>
              <input
                className={inputClass}
                value={seller}
                onChange={(e) => setSeller(e.target.value)}
                placeholder="Enter seller name"
                required
              />
            </div>

            <div>
              <label className="text-sm text-[#aab4ac]">
                Deal Value (INR)
              </label>
              <input
                className={inputClass}
                type="number"
                step="0.01"
                min="0.01"
                value={dealValue}
                onChange={(e) => setDealValue(e.target.value)}
                placeholder="Enter deal value"
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-sm text-[#aab4ac]">
                  Brokerage Type
                </label>
                <select
                  className={inputClass}
                  value={mode}
                  onChange={(e) =>
                    setMode(e.target.value as "percent" | "fixed")
                  }
                >
                  <option value="percent">Percentage (%)</option>
                  <option value="fixed">Fixed (INR)</option>
                </select>
              </div>

              <div>
                <label className="text-sm text-[#aab4ac]">
                  {mode === "percent" ? "Brokerage Rate (%)" : "Brokerage Amount (INR)"}
                </label>
                <input
                  className={inputClass}
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={mode === "percent" ? "100" : undefined}
                  value={rateValue}
                  onChange={(e) => setRateValue(e.target.value)}
                  placeholder="Enter rate"
                  required
                />
              </div>
            </div>

            <div>
              <label className="text-sm text-[#aab4ac]">
                Brokerage Paid By
              </label>
              <select
                className={inputClass}
                value={payer}
                onChange={(e) =>
                  setPayer(e.target.value as "buyer" | "seller")
                }
              >
                <option value="buyer">Buyer</option>
                <option value="seller">Seller</option>
              </select>
            </div>

            <div>
              <label className="text-sm text-[#aab4ac]">Deal Date</label>
              <input
                className={inputClass}
                type="date"
                value={dealDate}
                onChange={(e) => setDealDate(e.target.value)}
                required
              />
            </div>

            <PaymentTermsField
              dealDate={dealDate}
              termsDays={termsDays}
              onTermsDaysChange={setTermsDays}
              specificDate={specificDueDate}
              onSpecificDateChange={setSpecificDueDate}
              mode={termsMode}
              onModeChange={setTermsMode}
            />

            <button
              type="submit"
              className={buttonClass}
              disabled={saving}
            >
              {saving ? "Saving..." : "Create Brokerage Receivable"}
            </button>
          </form>

          <section className={cardClass}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-[#f0f2ee]">
                Brokerage Receivables
              </h2>

              <button
                type="button"
                onClick={() => void loadDeals()}
                className="text-xs text-[#64c990] hover:text-white"
              >
                Refresh
              </button>
            </div>

            <div className="mt-4 space-y-2">
              {deals.length === 0 ? (
                <p className="text-sm text-[#879188]">
                  No brokerage receivables recorded yet.
                </p>
              ) : (
                deals.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-col gap-3 rounded-lg border border-[#252b26] bg-[#0d100e] p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="break-words font-medium text-[#f0f2ee]">
                        {d.party_name}
                      </p>

                      <p className="mt-1 text-xs text-[#879188]">
                        Status: {d.status}
                        {d.due_date ? ` · Due: ${d.due_date}` : ""}
                      </p>
                    </div>

                    <div className="text-left sm:text-right">
                      <p className="font-medium text-[#64c990]">
                        {money(d.amount)}
                      </p>

                      <p className="text-xs text-[#879188]">
                        Outstanding: {money(d.outstanding)}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </main>
    </AppLayout>
  );
}
