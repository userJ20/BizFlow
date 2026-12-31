"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
import PartySelect from "@/components/PartySelect";
import PaymentTermsField from "@/components/PaymentTermsField";
import { api, ApiError } from "@/lib/api";
import { downloadObjectsCsv } from "@/lib/csv";

type BrokerageDeal = {
  id: string;
  deal_date: string;
  due_date: string | null;
  buyer_name: string;
  seller_name: string;
  currency: "INR" | "USD";
  exchange_rate: string | null;
  total_carats: string;
  rate_per_carat: string;
  gross_amount: string;
  discount_amount: string;
  final_amount: string;
  inr_final_amount: string;
  brokerage_percent: string;
  brokerage_amount: string;
  inr_brokerage_amount: string;
  brokerage_payer: "seller" | "buyer";
  is_collaboration: boolean;
  collaborator_name: string | null;
  collaborator_share: string | null;
  primary_broker_share: string;
  status: "under_negotiation" | "confirmed" | "cancelled";
  negotiation_notes: string | null;
  buyer_customer_id: string | null;
  seller_supplier_id: string | null;
  payment_terms_days: number | null;
  discount_type: "percent" | "fixed";
  discount_value: string;
  collaborator_contact: string | null;
  collaborator_split_type: "percent" | "fixed" | null;
  collaborator_split_value: string | null;
  collaboration_notes: string | null;
};

const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-4 sm:p-5";
const inputClass =
  "mt-1.5 w-full min-w-0 rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2 text-sm text-white outline-none focus:border-[#389966]";
const buttonClass =
  "w-full rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#318c5b] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto";

const DISCOUNT_PRESETS = ["1", "2", "3", "5", "7.5", "10"];

const fmtMoney = (v: number | string, currency: "INR" | "USD" = "INR") =>
  new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(v) || 0);

export default function BrokeragePage() {
  const [deals, setDeals] = useState<BrokerageDeal[]>([]);
  const [buyerId, setBuyerId] = useState<string | null>(null);
  const [buyerName, setBuyerName] = useState("");
  const [sellerId, setSellerId] = useState<string | null>(null);
  const [sellerName, setSellerName] = useState("");

  const [currency, setCurrency] = useState<"INR" | "USD">("INR");
  const [exchangeRate, setExchangeRate] = useState("");
  const [totalCarats, setTotalCarats] = useState("");
  const [ratePerCarat, setRatePerCarat] = useState("");

  const [discountType, setDiscountType] = useState<"percent" | "fixed">("percent");
  const [discountValue, setDiscountValue] = useState("0");

  const [brokeragePercent, setBrokeragePercent] = useState("1");
  const [brokeragePayer, setBrokeragePayer] = useState<"seller" | "buyer">("seller");

  const [isCollaboration, setIsCollaboration] = useState(false);
  const [collaboratorName, setCollaboratorName] = useState("");
  const [collaboratorContact, setCollaboratorContact] = useState("");
  const [collabSplitType, setCollabSplitType] = useState<"percent" | "fixed">("percent");
  const [collabSplitValue, setCollabSplitValue] = useState("50");
  const [collaborationNotes, setCollaborationNotes] = useState("");

  const [dealDate, setDealDate] = useState("");
  const [termsDays, setTermsDays] = useState("0");
  const [termsMode, setTermsMode] = useState<"days" | "specific">("days");
  const [specificDueDate, setSpecificDueDate] = useState("");

  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [dealStatus, setDealStatus] = useState<BrokerageDeal["status"]>("confirmed");
  const [negotiationNotes, setNegotiationNotes] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | BrokerageDeal["status"]>("all");

  const loadDeals = useCallback(async () => {
    try {
      const suffix = statusFilter === "all" ? "" : `?status=${statusFilter}`;
      const rows = await api.get<BrokerageDeal[]>(`/api/brokerage${suffix}`);
      setDeals(rows);
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Failed to load brokerage deals.");
    }
  }, [statusFilter]);

  function loadDeal(d: BrokerageDeal) {
    setEditingId(d.id); setBuyerId(d.buyer_customer_id); setBuyerName(d.buyer_name);
    setSellerId(d.seller_supplier_id); setSellerName(d.seller_name); setCurrency(d.currency);
    setExchangeRate(d.exchange_rate || ""); setTotalCarats(d.total_carats); setRatePerCarat(d.rate_per_carat);
    setDiscountType(d.discount_type); setDiscountValue(d.discount_value); setBrokeragePercent(d.brokerage_percent);
    setBrokeragePayer(d.brokerage_payer); setIsCollaboration(d.is_collaboration); setCollaboratorName(d.collaborator_name || "");
    setCollaboratorContact(d.collaborator_contact || ""); setCollabSplitType(d.collaborator_split_type || "percent");
    setCollabSplitValue(d.collaborator_split_value || "50"); setCollaborationNotes(d.collaboration_notes || "");
    setDealDate(d.deal_date); setTermsDays(String(d.payment_terms_days || 0)); setNegotiationNotes(d.negotiation_notes || ""); setDealStatus(d.status);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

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

  const calc = useMemo(() => {
    const carats = Number(totalCarats) || 0;
    const rpc = Number(ratePerCarat) || 0;
    const fx = currency === "USD" ? Number(exchangeRate) || 0 : 1;
    const gross = Math.round(carats * rpc * 100) / 100;

    const dVal = Number(discountValue) || 0;
    const discountAmt =
      discountType === "percent"
        ? Math.round(gross * (dVal / 100) * 100) / 100
        : Math.round(dVal * 100) / 100;
    const finalAmt = Math.max(0, Math.round((gross - discountAmt) * 100) / 100);
    const inrFinal = currency === "INR" ? finalAmt : Math.round(finalAmt * fx * 100) / 100;

    const brokPct = Number(brokeragePercent) || 0;
    const brokAmt = Math.round(finalAmt * (brokPct / 100) * 100) / 100;
    const inrBrok = currency === "INR" ? brokAmt : Math.round(brokAmt * fx * 100) / 100;

    const cVal = Number(collabSplitValue) || 0;
    const collabShare = !isCollaboration
      ? 0
      : collabSplitType === "percent"
        ? Math.round(brokAmt * (cVal / 100) * 100) / 100
        : Math.round(cVal * 100) / 100;
    const primaryShare = Math.max(0, Math.round((brokAmt - collabShare) * 100) / 100);

    return {
      gross,
      discountAmt,
      finalAmt,
      inrFinal,
      brokAmt,
      inrBrok,
      collabShare,
      primaryShare,
    };
  }, [
    totalCarats,
    ratePerCarat,
    currency,
    exchangeRate,
    discountType,
    discountValue,
    brokeragePercent,
    isCollaboration,
    collabSplitType,
    collabSplitValue,
  ]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage("");
    if (currency === "USD" && (!exchangeRate || Number(exchangeRate) <= 0)) {
      setMessage("Please enter a valid manual USD-to-INR exchange rate.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        deal_date: dealDate || undefined,
        payment_terms_days: termsMode === "days" ? Number(termsDays) || 0 : null,
        due_date: termsMode === "specific" && specificDueDate ? specificDueDate : null,
        buyer_name: buyerName.trim(),
        buyer_customer_id: buyerId,
        seller_name: sellerName.trim(),
        seller_supplier_id: sellerId,
        currency,
        exchange_rate: currency === "USD" ? exchangeRate : null,
        total_carats: totalCarats,
        rate_per_carat: ratePerCarat,
        discount_type: discountType,
        discount_value: discountValue || "0",
        brokerage_percent: brokeragePercent,
        brokerage_payer: brokeragePayer,
        is_collaboration: isCollaboration,
        collaborator_name: isCollaboration ? collaboratorName.trim() : null,
        collaborator_contact: isCollaboration ? collaboratorContact.trim() || null : null,
        collaborator_split_type: isCollaboration ? collabSplitType : null,
        collaborator_split_value: isCollaboration ? collabSplitValue || "0" : null,
        collaboration_notes: isCollaboration ? collaborationNotes.trim() || null : null,
        status: dealStatus,
        negotiation_notes: negotiationNotes.trim() || null,
      };
      if (editingId) await api.put(`/api/brokerage/${editingId}`, payload);
      else await api.post("/api/brokerage", payload);
      setMessage(dealStatus === "under_negotiation" ? "Negotiation saved." : dealStatus === "cancelled" ? "Negotiation cancelled." : "Brokerage deal saved and synced to Payments.");
      setEditingId(null);
      await loadDeals();
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Failed to save brokerage deal.");
    } finally {
      setSaving(false);
    }
  }

  const exportBrokerage = () => downloadObjectsCsv(`bizflow-brokerage-${new Date().toISOString().slice(0, 10)}.csv`, deals.filter((deal) => statusFilter === "all" || deal.status === statusFilter) as unknown as Record<string, unknown>[]);

  return (
    <AppLayout>
      <div className="page-shell">
        <div>
          <div className="flex items-center justify-between gap-3"><h1 className="text-xl font-semibold text-white">Brokerage</h1><button type="button" onClick={exportBrokerage} className="rounded-lg border border-[#347c50] px-3 py-2 text-xs text-[#b8e7c7]">Export CSV</button></div>
          <p className="text-sm text-neutral-400">
            Stone valuation, discounts, INR/USD conversion, collaboration splits, and Finance sync.
          </p>
        </div>

        {message && (
          <div className="rounded-lg border border-[#2f4536] bg-[#142018] px-4 py-2.5 text-sm text-[#8be0ac]">
            {message}
          </div>
        )}

        <form onSubmit={handleSubmit} className={`${cardClass} space-y-5`}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-neutral-300">Deal Status</label>
              <select className={inputClass} value={dealStatus} onChange={(e) => setDealStatus(e.target.value as BrokerageDeal["status"])}>
                <option value="under_negotiation">Under Negotiation</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option>
              </select>
            </div>
            <PartySelect
              kind="customer"
              label="Buyer (Customer)"
              valueId={buyerId}
              valueName={buyerName}
              onChange={(id, name) => {
                setBuyerId(id);
                setBuyerName(name);
              }}
              required
            />
            <PartySelect
              kind="supplier"
              label="Seller (Supplier)"
              valueId={sellerId}
              valueName={sellerName}
              onChange={(id, name) => {
                setSellerId(id);
                setSellerName(name);
              }}
              required
            />
            <div>
              <label className="block text-xs font-medium text-neutral-300">Currency</label>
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
                <label className="block text-xs font-medium text-neutral-300">
                  Manual USD → INR Rate *
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0.0001"
                  required
                  className={inputClass}
                  value={exchangeRate}
                  onChange={(e) => setExchangeRate(e.target.value)}
                  placeholder="e.g. 84.50"
                />
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-neutral-300">Total Carats *</label>
              <input
                type="number"
                step="0.001"
                min="0.001"
                required
                className={inputClass}
                value={totalCarats}
                onChange={(e) => setTotalCarats(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-300">
                Rate per Carat ({currency}) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                className={inputClass}
                value={ratePerCarat}
                onChange={(e) => setRatePerCarat(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-300">Discount Type</label>
              <select
                className={inputClass}
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as "percent" | "fixed")}
              >
                <option value="percent">Percentage (%)</option>
                <option value="fixed">Fixed Amount ({currency})</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-300">
                Discount {discountType === "percent" ? "(%)" : `(${currency})`}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                className={inputClass}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
              />
              {discountType === "percent" && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {DISCOUNT_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setDiscountValue(p)}
                      className={`rounded px-2 py-0.5 text-[11px] ${
                        discountValue === p
                          ? "bg-[#26774b] text-white"
                          : "bg-[#1a201b] text-neutral-300 hover:bg-[#252e27]"
                      }`}
                    >
                      {p}%
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-neutral-300">Brokerage % *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                className={inputClass}
                value={brokeragePercent}
                onChange={(e) => setBrokeragePercent(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-300">Brokerage Paid By</label>
              <select
                className={inputClass}
                value={brokeragePayer}
                onChange={(e) => setBrokeragePayer(e.target.value as "seller" | "buyer")}
              >
                <option value="seller">Seller (Default)</option>
                <option value="buyer">Buyer</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <PaymentTermsField
                dealDate={dealDate}
                termsDays={termsDays}
                onTermsDaysChange={setTermsDays}
                mode={termsMode}
                onModeChange={setTermsMode}
                specificDate={specificDueDate}
                onSpecificDateChange={setSpecificDueDate}
              />
            </div>
          </div>

          <div className="rounded-lg border border-[#252b26] bg-[#0d100e] p-4 space-y-3">
            <div><label className="block text-xs font-medium text-neutral-300">Negotiation Notes</label>
              <textarea className={inputClass} value={negotiationNotes} onChange={(e) => setNegotiationNotes(e.target.value)} rows={2} /></div>
            <label className="flex items-center gap-2 text-sm font-medium text-white cursor-pointer">
              <input
                type="checkbox"
                checked={isCollaboration}
                onChange={(e) => setIsCollaboration(e.target.checked)}
                className="h-4 w-4 accent-[#26774b]"
              />
              Is this deal a collaboration?
            </label>

            {isCollaboration && (
              <div className="grid gap-4 pt-2 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-300">
                    Collaborator Name *
                  </label>
                  <input
                    type="text"
                    required
                    className={inputClass}
                    value={collaboratorName}
                    onChange={(e) => setCollaboratorName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-300">
                    Collaborator Contact
                  </label>
                  <input
                    type="text"
                    className={inputClass}
                    value={collaboratorContact}
                    onChange={(e) => setCollaboratorContact(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-300">Split Method</label>
                  <select
                    className={inputClass}
                    value={collabSplitType}
                    onChange={(e) => setCollabSplitType(e.target.value as "percent" | "fixed")}
                  >
                    <option value="percent">Percentage (%)</option>
                    <option value="fixed">Fixed Amount ({currency})</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-300">
                    Collaborator Split Value
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className={inputClass}
                    value={collabSplitValue}
                    onChange={(e) => setCollabSplitValue(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="block text-xs font-medium text-neutral-300">
                    Collaboration Notes
                  </label>
                  <input
                    type="text"
                    className={inputClass}
                    value={collaborationNotes}
                    onChange={(e) => setCollaborationNotes(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-3 rounded-lg border border-[#252b26] bg-[#0d100e] p-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <span className="text-neutral-400">Gross Amount</span>
              <p className="mt-1 text-sm font-semibold text-white">
                {fmtMoney(calc.gross, currency)}
              </p>
            </div>
            <div>
              <span className="text-neutral-400">Discount</span>
              <p className="mt-1 text-sm font-semibold text-amber-300">
                -{fmtMoney(calc.discountAmt, currency)}
              </p>
            </div>
            <div>
              <span className="text-neutral-400">Final Deal Amount</span>
              <p className="mt-1 text-sm font-semibold text-white">
                {fmtMoney(calc.finalAmt, currency)}
                {currency === "USD" && (
                  <span className="ml-1.5 text-xs text-neutral-400">
                    ({fmtMoney(calc.inrFinal, "INR")})
                  </span>
                )}
              </p>
            </div>
            <div>
              <span className="text-neutral-400">
                Total Brokerage ({brokeragePercent}% on Final)
              </span>
              <p className="mt-1 text-sm font-semibold text-[#66d496]">
                {fmtMoney(calc.brokAmt, currency)}
                {currency === "USD" && (
                  <span className="ml-1.5 text-xs text-neutral-400">
                    ({fmtMoney(calc.inrBrok, "INR")})
                  </span>
                )}
              </p>
              {isCollaboration && (
                <p className="mt-1 text-[11px] text-neutral-400">
                  Primary: {fmtMoney(calc.primaryShare, currency)} + Collab:{" "}
                  {fmtMoney(calc.collabShare, currency)}
                </p>
              )}
            </div>
          </div>

          <button type="submit" disabled={saving} className={buttonClass}>
            {saving ? "Saving..." : editingId ? "Update Brokerage Deal" : dealStatus === "under_negotiation" ? "Save Under Negotiation" : dealStatus === "cancelled" ? "Cancel Negotiation" : "Save Brokerage Deal"}
          </button>
        </form>

        <div className={cardClass}>
          <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold text-white">Recent Brokerage Deals</h2>
            <select className="rounded border border-[#303831] bg-[#0d100e] px-2 py-1 text-xs text-white" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
              <option value="all">All statuses</option><option value="under_negotiation">Under Negotiation</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option>
            </select></div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-neutral-300">
              <thead className="border-b border-[#252b26] text-neutral-400">
                <tr>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Buyer / Seller</th>
                  <th className="py-2 pr-3">Final Amount</th>
                  <th className="py-2 pr-3">Brokerage</th>
                  <th className="py-2 pr-3">Payer</th>
                  <th className="py-2">Collaboration</th>
                  <th className="py-2">Status</th><th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1e241f]">
                {deals.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 pr-3">{d.deal_date}</td>
                    <td className="py-2.5 pr-3">
                      {d.buyer_name} / {d.seller_name}
                    </td>
                    <td className="py-2.5 pr-3">
                      {fmtMoney(d.final_amount, d.currency)}
                      {d.currency === "USD" && (
                        <span className="ml-1 text-neutral-400">
                          ({fmtMoney(d.inr_final_amount, "INR")})
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-[#66d496]">
                      {fmtMoney(d.brokerage_amount, d.currency)}
                    </td>
                    <td className="py-2.5 pr-3 capitalize">{d.brokerage_payer}</td>
                    <td className="py-2.5">
                      {d.is_collaboration
                        ? `${d.collaborator_name} (${fmtMoney(d.collaborator_share || 0, d.currency)})`
                        : "—"}
                    </td>
                    <td className="py-2.5 capitalize">{d.status.replaceAll("_", " ")}</td>
                    <td className="py-2.5"><button type="button" className="text-[#66d496]" onClick={() => loadDeal(d)}>Edit</button></td>
                  </tr>
                ))}
                {deals.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-4 text-center text-neutral-500">
                      No brokerage deals recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
