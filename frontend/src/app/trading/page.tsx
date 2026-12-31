
"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
import DirectTradingStoneEntry from "@/components/DirectTradingStoneEntry";
import { api, ApiError } from "@/lib/api";
import { downloadObjectsCsv } from "@/lib/csv";
import {
  getTradingBatches,
  createTradingBatch,
  createTradingSale,
  reconcileTradingBatch,
  updateTradingBatch,
  type TradingBatch,
} from "@/lib/trading-api";

type TradingMode = "own-stock" | "without-own-stock";

type Sale = {
  id: number;
  backendId?: string;
  customer: string;
  carats: number;
  date: string;
  sellingRate?: number | null;
  saleProfit?: number | null;
};

type DirectTradingDeal = {
  id: string;
  dealRef: string;
  supplier: string;
  customer: string;
  quality: string;
  sieve: string;
  notes: string;
  purchase: {
    pieces: number;
    carats: number;
    rate: number;
    date: string;
    terms: string;
    dueDate: string;
    status: string;
  } | null;
  sale: {
    pieces: number;
    carats: number;
    rate: number;
    date: string;
    terms: string;
    dueDate: string;
    status: string;
  } | null;
};

type DirectLegApi = {
  pieces: number;
  carats: number | string;
  rate: number | string;
  date: string;
  terms: string;
  due_date: string | null;
  status: string;
};

type DirectDealApi = {
  id: string;
  deal_ref: string;
  supplier: string;
  customer: string;
  quality: string;
  sieve: string;
  notes: string;
  purchase: DirectLegApi | null;
  sale: DirectLegApi | null;
};

function mapDirectDeal(remote: DirectDealApi): DirectTradingDeal {
  const mapLeg = (leg: DirectLegApi | null) => leg ? ({
    pieces: Number(leg.pieces),
    carats: Number(leg.carats),
    rate: Number(leg.rate),
    date: leg.date,
    terms: leg.terms ?? "",
    dueDate: leg.due_date ?? "",
    status: leg.status ?? "Pending",
  }) : null;

  return {
    id: remote.id,
    dealRef: remote.deal_ref,
    supplier: remote.supplier,
    customer: remote.customer,
    quality: remote.quality ?? "",
    sieve: remote.sieve ?? "",
    notes: remote.notes ?? "",
    purchase: mapLeg(remote.purchase),
    sale: mapLeg(remote.sale),
  };
}

type Batch = {
  id: number;
  backendId?: string;
  batchNo: string;
  supplier: string;
  originalCarats: number;
  sales: Sale[];
  physicalRemaining: number | null;
  purchaseRate?: number | null;
  desiredAdditionalProfitPerCarat?: number | null;
  revisedCostPricePerCarat?: number | null;
  suggestedSellingRate?: number | null;
  cumulativeProfit?: number | null;
  adjustedRemainingCost?: number | null;
  discrepancyStatus?: "not_reconciled" | "weight_loss" | "balanced" | "physical_excess";
};

const STORAGE_KEY = "bizflow.trading.v1";

const soldCarats = (batch: Batch) =>
  batch.sales.reduce((sum, sale) => sum + sale.carats, 0);

const availableCarats = (batch: Batch) => {
  const unsold = batch.originalCarats - soldCarats(batch);
  return batch.physicalRemaining === null
    ? unsold
    : Math.max(0, Math.min(batch.physicalRemaining, unsold));
};

const calculatedWeightLoss = (batch: Batch) =>
  batch.physicalRemaining === null
    ? 0
    : batch.originalCarats - soldCarats(batch) - batch.physicalRemaining;

 
function mapBackendBatch(remote: TradingBatch): Batch {
  return {
    id: Number.isFinite(Number(remote.id)) ? Number(remote.id) : Date.now() + Math.floor(Math.random() * 1000),
    backendId: remote.id,
    batchNo: remote.batch_no,
    supplier: remote.supplier,
    originalCarats: Number(remote.original_carats),
    physicalRemaining: remote.physical_remaining === null ? null : Number(remote.physical_remaining),
    purchaseRate: remote.purchase_rate === null ? null : Number(remote.purchase_rate),
    desiredAdditionalProfitPerCarat: remote.desired_additional_profit_per_carat === null
      ? null : Number(remote.desired_additional_profit_per_carat),
    revisedCostPricePerCarat: remote.revised_cost_price_per_carat === null
      ? null : Number(remote.revised_cost_price_per_carat),
    suggestedSellingRate: remote.suggested_selling_rate === null
      ? null : Number(remote.suggested_selling_rate),
    cumulativeProfit: remote.cumulative_profit === null ? null : Number(remote.cumulative_profit),
    adjustedRemainingCost: remote.adjusted_remaining_cost === null ? null : Number(remote.adjusted_remaining_cost),
    discrepancyStatus: remote.discrepancy_status,
    sales: remote.sales.map((sale, index) => ({
      id: index + 1,
      backendId: sale.id,
      customer: sale.customer,
      carats: Number(sale.carats),
      date: sale.date,
      sellingRate: sale.selling_rate === null ? null : Number(sale.selling_rate),
      saleProfit: sale.sale_profit === null ? null : Number(sale.sale_profit),
    })),
  };
}

export default function TradingPage() {
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [activeMode, setActiveMode] = useState<TradingMode>("own-stock");
  const [directDeals, setDirectDeals] = useState<DirectTradingDeal[]>([]);
  const [selectedDirectDealId, setSelectedDirectDealId] = useState<string | null>(null);
  const [dealRef, setDealRef] = useState("");
  const [directSupplier, setDirectSupplier] = useState("");
  const [directCustomer, setDirectCustomer] = useState("");
  const [quality, setQuality] = useState("");
  const [sieve, setSieve] = useState("");
  const [dealNotes, setDealNotes] = useState("");
  const [purchasePieces, setPurchasePieces] = useState("");
  const [directPurchaseCarats, setDirectPurchaseCarats] = useState("");
  const [purchaseRate, setPurchaseRate] = useState("");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [purchaseTerms, setPurchaseTerms] = useState("");
  const [purchaseDueDate, setPurchaseDueDate] = useState("");
  const [purchaseStatus, setPurchaseStatus] = useState("Pending");
  const [purchaseHasBroker, setPurchaseHasBroker] = useState(false);
  const [purchaseBrokerName, setPurchaseBrokerName] = useState("");
  const [purchaseBrokerPercent, setPurchaseBrokerPercent] = useState("1");
  const [saleHasBroker, setSaleHasBroker] = useState(false);
  const [saleBrokerName, setSaleBrokerName] = useState("");
  const [saleBrokerPercent, setSaleBrokerPercent] = useState("1");
  const [salePieces, setSalePieces] = useState("");
  const [directSaleCarats, setDirectSaleCarats] = useState("");
  const [sellingRate, setSellingRate] = useState("");
  const [saleDate, setSaleDate] = useState("");
  const [saleTerms, setSaleTerms] = useState("");
  const [saleDueDate, setSaleDueDate] = useState("");
  const [saleStatus, setSaleStatus] = useState("Pending");

  const [batchNo, setBatchNo] = useState("");
  const [supplier, setSupplier] = useState("");
  const [purchaseCarats, setPurchaseCarats] = useState("");
  const [ownPurchaseRate, setOwnPurchaseRate] = useState("");
  const [desiredAdditionalProfit, setDesiredAdditionalProfit] = useState("");

  const [customer, setCustomer] = useState("");
  const [saleCarats, setSaleCarats] = useState("");
  const [ownSellingRate, setOwnSellingRate] = useState("");
  const [physicalCarats, setPhysicalCarats] = useState("");

  const [editPurchaseRate, setEditPurchaseRate] = useState("");
  const [editDesiredProfit, setEditDesiredProfit] = useState("");
  const [savingBatchChanges, setSavingBatchChanges] = useState(false);

  const [message, setMessage] = useState("");
  const [storageReady, setStorageReady] = useState(false);
  const [backendConnected, setBackendConnected] = useState(false);

  // Load saved trading data once when the page opens.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);

      if (saved) {
        const parsed: unknown = JSON.parse(saved);

        if (
          typeof parsed === "object" &&
          parsed !== null &&
          "batches" in parsed &&
          Array.isArray(parsed.batches)
        ) {
          const savedBatches = parsed.batches as Batch[];
          const validBatches = savedBatches.every(
            (batch) =>
              typeof batch.id === "number" &&
              typeof batch.batchNo === "string" &&
              typeof batch.supplier === "string" &&
              typeof batch.originalCarats === "number" &&
              Array.isArray(batch.sales) &&
              (batch.physicalRemaining === null ||
                typeof batch.physicalRemaining === "number")
          );

          if (validBatches) {
            setBatches(savedBatches);

            if (
              "selectedId" in parsed &&
              (typeof parsed.selectedId === "number" ||
                parsed.selectedId === null)
            ) {
              setSelectedId(parsed.selectedId);
            }
          } else {
            setMessage("Saved trading data could not be validated. Existing browser data was left untouched.");
          }
        } else {
          setMessage("Saved trading data has an unexpected format. Existing browser data was left untouched.");
        }
      }
    } catch {
      setMessage("Could not load saved trading data. Check browser storage settings.");
    } finally {
      setStorageReady(true);
    }
  }, []);

  // Load backend-owned batches and merge them with existing browser records.
  // Legacy local records are deliberately retained; they are not silently migrated.
  useEffect(() => {
    if (!storageReady) return;
    let cancelled = false;

    async function loadBackendBatches() {
      try {
        const [remoteBatches, remoteDirectDeals] = await Promise.all([
          getTradingBatches(),
          api.get<DirectDealApi[]>("/api/trading/direct-deals"),
        ]);
        if (cancelled) return;

        const mappedDirectDeals = remoteDirectDeals.map(mapDirectDeal);
        setDirectDeals(mappedDirectDeals);
        setSelectedDirectDealId((current) =>
          current && mappedDirectDeals.some((deal) => deal.id === current)
            ? current
            : mappedDirectDeals[0]?.id ?? null
        );

        setBatches((current) => {
          const mapped = remoteBatches.map((remote) => {
            const existing = current.find((batch) => batch.backendId === remote.id);
            const mappedBatch = mapBackendBatch(remote);
            return existing ? { ...mappedBatch, id: existing.id } : mappedBatch;
          });
          const localOnly = current.filter(
            (batch) => !batch.backendId && !mapped.some(
              (remote) => remote.batchNo.toLowerCase() === batch.batchNo.toLowerCase()
            )
          );
          return [...localOnly, ...mapped];
        });
        setBackendConnected(true);
      } catch (error) {
        if (!cancelled) {
          setBackendConnected(false);
          setMessage(error instanceof Error
            ? `Trading backend unavailable: ${error.message}`
            : "Trading backend unavailable. Existing browser data is still available.");
        }
      }
    }

    loadBackendBatches();
    return () => { cancelled = true; };
  }, [storageReady]);

  // Save changes only after the initial load has completed.
  useEffect(() => {
    if (!storageReady) return;

    try {
      const existingStorage = localStorage.getItem(STORAGE_KEY);
      let legacyDirectDeals: unknown = [];
      if (existingStorage) {
        try {
          const parsed = JSON.parse(existingStorage) as { directDeals?: unknown };
          legacyDirectDeals = Array.isArray(parsed.directDeals) ? parsed.directDeals : [];
        } catch {
          legacyDirectDeals = [];
        }
      }
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ batches, selectedId, directDeals: legacyDirectDeals })
      );
    } catch {
      setMessage("Could not save trading data. Browser storage may be full or unavailable.");
    }
  }, [batches, selectedId, storageReady]);

  const selectedBatch = batches.find((b) => b.id === selectedId);
  const selectedDirectDeal = directDeals.find((deal) => deal.id === selectedDirectDealId);

  // Keep the edit form in sync when the selected backend batch changes.
  useEffect(() => {
    if (!selectedBatch) {
      setEditPurchaseRate("");
      setEditDesiredProfit("");
      return;
    }

    setEditPurchaseRate(
      selectedBatch.purchaseRate == null ? "" : String(selectedBatch.purchaseRate),
    );
    setEditDesiredProfit(
      selectedBatch.desiredAdditionalProfitPerCarat == null
        ? ""
        : String(selectedBatch.desiredAdditionalProfitPerCarat),
    );
  }, [
    selectedBatch?.id,
    selectedBatch?.purchaseRate,
    selectedBatch?.desiredAdditionalProfitPerCarat,
  ]);

  async function createDirectDeal(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dealRef.trim() || !directSupplier.trim() || !directCustomer.trim()) {
      setMessage("Enter a deal reference, supplier and customer.");
      return;
    }
    if (directDeals.some((deal) => deal.dealRef.toLowerCase() === dealRef.trim().toLowerCase())) {
      setMessage("This deal reference already exists.");
      return;
    }
    try {
      const created = await api.post<DirectDealApi>("/api/trading/direct-deals", {
        deal_ref: dealRef.trim(),
        supplier: directSupplier.trim(),
        customer: directCustomer.trim(),
        quality: quality.trim(),
        sieve: sieve.trim(),
        notes: dealNotes.trim(),
      });
      const mapped = mapDirectDeal(created);
      setDirectDeals((current) => [...current, mapped]);
      setSelectedDirectDealId(mapped.id);
      setDealRef(""); setDirectSupplier(""); setDirectCustomer("");
      setQuality(""); setSieve(""); setDealNotes("");
      setMessage("Direct-trading deal saved to the BizFlow backend.");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "Could not create direct deal.");
    }
  }

  async function saveDirectPurchase(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const pieces = Number(purchasePieces), carats = Number(directPurchaseCarats), rate = Number(purchaseRate);
    if (!selectedDirectDeal || !Number.isInteger(pieces) || pieces <= 0 || !Number.isFinite(carats) || carats <= 0 || !Number.isFinite(rate) || rate <= 0 || !purchaseDate) {
      setMessage("Enter valid purchase pieces, carats, rate and date."); return;
    }
    try {
      const updated = await api.post<DirectDealApi>(
        `/api/trading/direct-deals/${selectedDirectDeal.id}/purchase`,
        {
          pieces, carats, rate, date: purchaseDate, terms: purchaseTerms,
          due_date: purchaseDueDate || null, status: purchaseStatus,
          has_broker: purchaseHasBroker,
          broker_name: purchaseHasBroker ? purchaseBrokerName.trim() : null,
          broker_percent: purchaseHasBroker ? purchaseBrokerPercent || "1" : null,
        }
      );
      const mapped = mapDirectDeal(updated);
      setDirectDeals((current) => current.map((deal) => deal.id === mapped.id ? mapped : deal));
      setMessage("Supplier purchase record saved to the backend.");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "Could not save supplier purchase.");
    }
  }

  async function saveDirectSale(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const pieces = Number(salePieces), carats = Number(directSaleCarats), rate = Number(sellingRate);
    if (!selectedDirectDeal || !Number.isInteger(pieces) || pieces <= 0 || !Number.isFinite(carats) || carats <= 0 || !Number.isFinite(rate) || rate <= 0 || !saleDate) {
      setMessage("Enter valid sale pieces, carats, rate and date."); return;
    }
    try {
      const updated = await api.post<DirectDealApi>(
        `/api/trading/direct-deals/${selectedDirectDeal.id}/sale`,
        {
          pieces, carats, rate, date: saleDate, terms: saleTerms,
          due_date: saleDueDate || null, status: saleStatus,
          has_broker: saleHasBroker,
          broker_name: saleHasBroker ? saleBrokerName.trim() : null,
          broker_percent: saleHasBroker ? saleBrokerPercent || "1" : null,
        }
      );
      const mapped = mapDirectDeal(updated);
      setDirectDeals((current) => current.map((deal) => deal.id === mapped.id ? mapped : deal));
      setMessage("Customer sale record saved to the backend.");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "Could not save customer sale.");
    }
  }

  const totals = useMemo(
    () =>
      batches.reduce(
        (result, batch) => ({
          purchased: result.purchased + batch.originalCarats,
          sold: result.sold + soldCarats(batch),
          loss: result.loss + calculatedWeightLoss(batch),
          remaining: result.remaining + availableCarats(batch),
        }),
        { purchased: 0, sold: 0, loss: 0, remaining: 0 }
      ),
    [batches]
  );

  async function createBatch(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const carats = Number(purchaseCarats);
    const rate = ownPurchaseRate.trim() === "" ? null : Number(ownPurchaseRate);
    const desiredProfit = desiredAdditionalProfit.trim() === "" ? null : Number(desiredAdditionalProfit);

    if (!batchNo.trim() || !supplier.trim() || !Number.isFinite(carats) || carats <= 0) {
      setMessage("Enter a valid batch number, supplier and carat weight.");
      return;
    }
    if ((rate !== null && (!Number.isFinite(rate) || rate <= 0)) ||
        (desiredProfit !== null && (!Number.isFinite(desiredProfit) || desiredProfit < 0))) {
      setMessage("Enter a valid purchase rate and additional profit per carat.");
      return;
    }
    if (!backendConnected) {
      setMessage("Trading backend is not connected. Reconnect the backend before creating a permanent batch.");
      return;
    }
    if (batches.some((b) => b.batchNo.toLowerCase() === batchNo.trim().toLowerCase())) {
      setMessage("This batch number already exists.");
      return;
    }

    const id = crypto.randomUUID();
    try {
      const created = await createTradingBatch({
        id,
        batch_no: batchNo.trim(),
        supplier: supplier.trim(),
        original_carats: carats,
        purchase_rate: rate,
        desired_additional_profit_per_carat: desiredProfit,
      });
      const batch = mapBackendBatch(created);
      setBatches((current) => [...current, batch]);
      setSelectedId(batch.id);
      setBatchNo("");
      setSupplier("");
      setPurchaseCarats("");
      setOwnPurchaseRate("");
      setDesiredAdditionalProfit("");
      setMessage("Purchase batch saved to the BizFlow backend.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the backend batch.");
    }
  }

  async function saveBatchChanges(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    if (!selectedBatch?.backendId) {
      setMessage("Only backend-linked batches can be edited. Older browser-only records remain unchanged.");
      return;
    }

    const nextPurchaseRate =
      editPurchaseRate.trim() === "" ? null : Number(editPurchaseRate);
    const nextDesiredProfit =
      editDesiredProfit.trim() === "" ? null : Number(editDesiredProfit);

    if (
      (nextPurchaseRate !== null &&
        (!Number.isFinite(nextPurchaseRate) || nextPurchaseRate <= 0)) ||
      (nextDesiredProfit !== null &&
        (!Number.isFinite(nextDesiredProfit) || nextDesiredProfit < 0))
    ) {
      setMessage("Enter a valid purchase rate and additional profit per carat.");
      return;
    }

    const hasSales = soldCarats(selectedBatch) > 0;
    if (
      hasSales &&
      nextPurchaseRate !== selectedBatch.purchaseRate
    ) {
      setMessage("Purchase rate cannot be changed after the first sale. Desired additional profit remains editable.");
      return;
    }

    const payload: {
      purchase_rate?: number | null;
      desired_additional_profit_per_carat?: number | null;
    } = {};

    if (nextPurchaseRate !== selectedBatch.purchaseRate) {
      payload.purchase_rate = nextPurchaseRate;
    }

    if (
      nextDesiredProfit !== selectedBatch.desiredAdditionalProfitPerCarat
    ) {
      payload.desired_additional_profit_per_carat = nextDesiredProfit;
    }

    if (Object.keys(payload).length === 0) {
      setMessage("There are no changes to save.");
      return;
    }

    setSavingBatchChanges(true);
    try {
      const updated = await updateTradingBatch(selectedBatch.backendId, payload);
      const mapped = mapBackendBatch(updated);

      setBatches((current) =>
        current.map((batch) =>
          batch.id === selectedBatch.id
            ? { ...mapped, id: selectedBatch.id }
            : batch,
        ),
      );

      setMessage("Batch pricing settings updated. Cost price and suggested selling rate have been recalculated.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not update batch pricing settings.",
      );
    } finally {
      setSavingBatchChanges(false);
    }
  }

  async function addSale(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const carats = Number(saleCarats);
    const rate = ownSellingRate.trim() === "" ? null : Number(ownSellingRate);

    if (!selectedBatch || !customer.trim() || !Number.isFinite(carats) || carats <= 0) {
      setMessage("Enter a valid customer and sale weight.");
      return;
    }
    if (rate !== null && (!Number.isFinite(rate) || rate <= 0)) {
      setMessage("Enter a valid selling rate.");
      return;
    }
    if (!selectedBatch.backendId) {
      setMessage("This is an older browser-only batch. It has been preserved, but backend sales require a backend-linked batch. Do not delete the old record.");
      return;
    }
    if (carats > availableCarats(selectedBatch) + 0.000001) {
      setMessage("Sale exceeds the available carats in this batch.");
      return;
    }
    if (selectedBatch.purchaseRate != null && rate == null) {
      setMessage("Selling rate is required because this batch has a purchase rate.");
      return;
    }

    const id = crypto.randomUUID();
    try {
      const updated = await createTradingSale(selectedBatch.backendId, {
        id,
        customer: customer.trim(),
        carats,
        selling_rate: rate,
        date: new Date().toISOString().slice(0, 10),
      });
      const mapped = mapBackendBatch(updated);
      setBatches((current) => current.map((batch) =>
        batch.id === selectedBatch.id ? { ...mapped, id: selectedBatch.id } : batch
      ));
      setCustomer("");
      setSaleCarats("");
      setOwnSellingRate("");
      setMessage("Sale saved to the backend. Batch pricing has been recalculated.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the sale.");
    }
  }

  async function reconcilePhysicalStock(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const physical = Number(physicalCarats);
    if (!selectedBatch || physicalCarats.trim() === "" || !Number.isFinite(physical) || physical < 0) {
      setMessage("Enter a valid physical remaining weight.");
      return;
    }
    if (!selectedBatch.backendId) {
      setMessage("This older batch exists only in browser storage. Its data is preserved; backend reconciliation requires a backend-linked batch.");
      return;
    }
    try {
      const updated = await reconcileTradingBatch(selectedBatch.backendId, physical);
      const mapped = mapBackendBatch(updated);
      setBatches((current) => current.map((batch) =>
        batch.id === selectedBatch.id ? { ...mapped, id: selectedBatch.id } : batch
      ));
      setPhysicalCarats("");
      const discrepancy = updated.weight_loss ?? 0;
      setMessage(discrepancy > 0
        ? `Reconciliation saved. Weight loss: ${Number(discrepancy).toFixed(3)} cts.`
        : discrepancy < 0
          ? `Reconciliation saved. Physical excess: ${Math.abs(Number(discrepancy)).toFixed(3)} cts. Please review.`
          : "Reconciliation saved. Stock is balanced.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not reconcile physical stock.");
    }
  }

  const cardClass =
    "rounded-xl border border-[#252b26] bg-[#111512] p-5";

  const inputClass =
    "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";

  const buttonClass =
    "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#318c5b] disabled:cursor-not-allowed disabled:opacity-50";

  const exportTrading = () => downloadObjectsCsv(`bizflow-trading-${new Date().toISOString().slice(0, 10)}.csv`, [...batches, ...directDeals] as unknown as Record<string, unknown>[]);

  return (
    <AppLayout>
      <div className="page-shell">
        {!storageReady && (
          <p className="mb-4 text-xs text-[#8e988f]">Loading saved trading data...</p>
        )}
        <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm text-[#8e988f]">
              Business / Trading
            </p>
            <h1 className="mt-1 text-2xl font-semibold">
              Diamond Trading
            </h1>
            <p className="mt-1 text-sm text-[#788279]">
              Manage purchase batches, customer sales and weight reconciliation.
            </p>
          </div>

          <div className="flex items-center gap-2"><button type="button" onClick={exportTrading} className="rounded-lg border border-[#347c50] px-3 py-2 text-xs text-[#b8e7c7]">Export CSV</button>{!backendConnected && <span className="rounded-lg border border-[#725c2b] px-3 py-2 text-xs text-[#d9c58d]">Backend offline</span>}</div>
        </div>

        {!backendConnected && storageReady && (
          <div className="mb-4 rounded-lg border border-[#725c2b] bg-[#211c10] px-4 py-3 text-xs text-[#d9c58d]">
            Backend is offline. Existing browser records remain available, but new Own Stock batches, sales and reconciliations require a backend connection. Older browser-only batches are not automatically migrated.
          </div>
        )}
        {message && (
          <div className="mb-5 flex items-center justify-between rounded-lg border border-[#303831] bg-[#151a16] px-4 py-3 text-sm text-[#8bd4a8]">
            {message}
            <button
              onClick={() => setMessage("")}
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}
{/* Trading Mode Selector */}
<section className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2">
  <button
    type="button"
    onClick={() => setActiveMode("own-stock")}
    className={`rounded-xl border p-5 text-left transition ${
      activeMode === "own-stock"
        ? "border-[#389966] bg-[#173c2a]"
        : "border-[#252b26] bg-[#111512] hover:bg-[#171d18]"
    }`}
  >
    <h2 className="text-base font-semibold">With Own Stock</h2>
    <p className="mt-2 text-xs text-[#aab3aa]">
      Purchase diamonds, maintain inventory and sell through multiple transactions.
    </p>
  </button>

  <button
    type="button"
    onClick={() => setActiveMode("without-own-stock")}
    className={`rounded-xl border p-5 text-left transition ${
      activeMode === "without-own-stock"
        ? "border-[#389966] bg-[#173c2a]"
        : "border-[#252b26] bg-[#111512] hover:bg-[#171d18]"
    }`}
  >
    <h2 className="text-base font-semibold">Without Own Stock</h2>
    <p className="mt-2 text-xs text-[#aab3aa]">
      Purchase from a supplier and sell directly to a customer without holding inventory.
    </p>
  </button>
</section>
{activeMode === "own-stock" ? (
  <>
    {/* Summary */}
    <section className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
          {[
            ["Total Purchased", totals.purchased],
            ["Total Sold", totals.sold],
            ["Remaining Stock", totals.remaining],
            ["Weight Loss", totals.loss],
          ].map(([label, value]) => (
            <div className={cardClass} key={label}>
              <p className="text-xs text-[#939d94]">{label}</p>
              <p className="mt-3 text-2xl font-semibold">
                {Number(value).toFixed(3)}
                <span className="text-sm text-[#8e988f]"> cts</span>
              </p>
            </div>
          ))}
        </section>

        {/* Purchase batch and selection */}
        <section className="mb-6 grid grid-cols-1 gap-5 xl:grid-cols-2">
          <form onSubmit={createBatch} className={cardClass}>
            <h2 className="text-base font-semibold">
              Create Purchase Batch
            </h2>
            <p className="mt-1 text-xs text-[#7e887f]">
              Register a new diamond purchase.
            </p>

            <label className="mt-5 block text-xs text-[#aab3aa]">
              Batch Number
              <input
                className={inputClass}
                value={batchNo}
                onChange={(e) => setBatchNo(e.target.value)}
                placeholder="e.g. BATCH-001"
              />
            </label>

            <label className="mt-4 block text-xs text-[#aab3aa]">
              Supplier
              <input
                className={inputClass}
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Supplier name"
              />
            </label>

            <label className="mt-4 block text-xs text-[#aab3aa]">
              Purchased Carats
              <input
                className={inputClass}
                type="number"
                min="0.001"
                step="0.001"
                value={purchaseCarats}
                onChange={(e) => setPurchaseCarats(e.target.value)}
                placeholder="e.g. 100.000"
              />
            </label>

            <label className="mt-4 block text-xs text-[#aab3aa]">
              Purchase Rate (₹/ct)
              <input className={inputClass} type="number" min="0.01" step="0.01"
                value={ownPurchaseRate} onChange={(e) => setOwnPurchaseRate(e.target.value)}
                placeholder="e.g. 100.00" />
            </label>

            <label className="mt-4 block text-xs text-[#aab3aa]">
              Desired Additional Profit (₹/ct)
              <input className={inputClass} type="number" min="0" step="0.01"
                value={desiredAdditionalProfit} onChange={(e) => setDesiredAdditionalProfit(e.target.value)}
                placeholder="e.g. 10.00" />
            </label>

            <button
              className={`${buttonClass} mt-5 w-full`}
              type="submit"
              disabled={!backendConnected}
            >
              Create Purchase Batch
            </button>
          </form>

          <div className={cardClass}>
            <h2 className="text-base font-semibold">
              Batch Selection
            </h2>
            <p className="mt-1 text-xs text-[#7e887f]">
              Select a purchase batch to record sales or reconcile stock.
            </p>

            <label className="mt-5 block text-xs text-[#aab3aa]">
              Select Batch
              <select
                className={inputClass}
                value={selectedId ?? ""}
                onChange={(e) =>
                  setSelectedId(
                    e.target.value ? Number(e.target.value) : null
                  )
                }
              >
                <option value="">Choose a purchase batch</option>
                {batches.map((batch) => (
                  <option key={batch.id} value={batch.id}>
                    {batch.batchNo} — {batch.supplier}
                  </option>
                ))}
              </select>
            </label>

            {selectedBatch ? (
              <>
              <div className="mt-5 grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-[#7e887f]">
                    Original weight
                  </p>
                  <p className="mt-1 text-lg font-semibold">
                    {selectedBatch.originalCarats.toFixed(3)} cts
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[#7e887f]">
                    Available weight
                  </p>
                  <p className="mt-1 text-lg font-semibold text-[#70d59a]">
                    {availableCarats(selectedBatch).toFixed(3)} cts
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[#7e887f]">
                    Total sold
                  </p>
                  <p className="mt-1 text-lg font-semibold">
                    {soldCarats(selectedBatch).toFixed(3)} cts
                  </p>
                </div>

                <div>
                  <p className="text-xs text-[#7e887f]">
                    Calculated weight loss
                  </p>
                  <p className="mt-1 text-lg font-semibold text-[#e5c46c]">
                    {calculatedWeightLoss(selectedBatch).toFixed(3)} cts
                  </p>
                </div>
              </div>
              <div className="mt-5 rounded-lg border border-[#303831] bg-[#0d100e] p-4">
                <h3 className="text-sm font-semibold">Dynamic Cost & Selling Rate</h3>
                <div className="mt-3 grid grid-cols-2 gap-4 text-sm">
                  <div><p className="text-xs text-[#7e887f]">Original purchase rate</p><p className="mt-1"> {selectedBatch.purchaseRate == null ? "Not set" : `₹${selectedBatch.purchaseRate.toFixed(2)}/ct`}</p></div>
                  <div><p className="text-xs text-[#7e887f]">Cumulative profit</p><p className="mt-1">{selectedBatch.cumulativeProfit == null ? "Unavailable" : `₹${selectedBatch.cumulativeProfit.toFixed(2)}`}</p></div>
                  <div><p className="text-xs text-[#7e887f]">Adjusted remaining cost</p><p className="mt-1">{selectedBatch.adjustedRemainingCost == null ? "Unavailable" : `₹${selectedBatch.adjustedRemainingCost.toFixed(2)}`}</p></div>
                  <div><p className="text-xs text-[#7e887f]">Revised cost price</p><p className="mt-1">{selectedBatch.revisedCostPricePerCarat == null ? "Unavailable" : `₹${selectedBatch.revisedCostPricePerCarat.toFixed(2)}/ct`}</p></div>
                  <div className="col-span-2"><p className="text-xs text-[#7e887f]">Suggested selling rate</p><p className="mt-1 text-xl font-semibold text-[#70d59a]">{selectedBatch.suggestedSellingRate == null ? "Set purchase rate and desired profit to calculate" : `₹${selectedBatch.suggestedSellingRate.toFixed(2)}/ct`}</p></div>
                </div>
              </div>

              <form
                onSubmit={saveBatchChanges}
                className="mt-5 rounded-lg border border-[#303831] bg-[#0d100e] p-4"
              >
                <h3 className="text-sm font-semibold">Edit Batch Pricing</h3>
                <p className="mt-1 text-xs text-[#7e887f]">
                  Update the target profit at any time. The original purchase rate is locked after the first sale.
                </p>

                <label className="mt-4 block text-xs text-[#aab3aa]">
                  Purchase Rate (₹/ct)
                  <input
                    className={inputClass}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={editPurchaseRate}
                    onChange={(e) => setEditPurchaseRate(e.target.value)}
                    disabled={
                      !selectedBatch.backendId ||
                      soldCarats(selectedBatch) > 0 ||
                      savingBatchChanges
                    }
                    placeholder="e.g. 100.00"
                  />
                </label>
                {soldCarats(selectedBatch) > 0 && (
                  <p className="mt-1 text-xs text-[#e5c46c]">
                    Purchase rate is locked because this batch already has sales.
                  </p>
                )}

                <label className="mt-4 block text-xs text-[#aab3aa]">
                  Desired Additional Profit (₹/ct)
                  <input
                    className={inputClass}
                    type="number"
                    min="0"
                    step="0.01"
                    value={editDesiredProfit}
                    onChange={(e) => setEditDesiredProfit(e.target.value)}
                    disabled={!selectedBatch.backendId || savingBatchChanges}
                    placeholder="e.g. 10.00"
                  />
                </label>

                <button
                  className={`${buttonClass} mt-4 w-full`}
                  type="submit"
                  disabled={!selectedBatch.backendId || !backendConnected || savingBatchChanges}
                >
                  {savingBatchChanges ? "Saving Changes..." : "Save Pricing Changes"}
                </button>
              </form>
              </>
            ) : (
              <p className="mt-6 text-sm text-[#788279]">
                Create or select a batch to get started.
              </p>
            )}
          </div>
        </section>

        {/* Sales and reconciliation */}
        <section className="mb-6 grid grid-cols-1 gap-5 xl:grid-cols-2">
          <form onSubmit={addSale} className={cardClass}>
            <h2 className="text-base font-semibold">
              Record Customer Sale
            </h2>
            <p className="mt-1 text-xs text-[#7e887f]">
              Multiple sales can be linked to the same purchase batch.
            </p>

            <label className="mt-5 block text-xs text-[#aab3aa]">
              Customer
              <input
                className={inputClass}
                value={customer}
                onChange={(e) => setCustomer(e.target.value)}
                placeholder="Customer name"
              />
            </label>

            <label className="mt-4 block text-xs text-[#aab3aa]">
              Sale Carats
              <input
                className={inputClass}
                type="number"
                min="0.001"
                step="0.001"
                max={
                  selectedBatch
                    ? availableCarats(selectedBatch)
                    : undefined
                }
                value={saleCarats}
                onChange={(e) => setSaleCarats(e.target.value)}
                placeholder="Enter carats sold"
              />
            </label>

            <label className="mt-4 block text-xs text-[#aab3aa]">
              Selling Rate (₹/ct)
              <input className={inputClass} type="number" min="0.01" step="0.01"
                value={ownSellingRate} onChange={(e) => setOwnSellingRate(e.target.value)}
                placeholder="e.g. 125.00" />
            </label>

            <button
              className={`${buttonClass} mt-5 w-full`}
              type="submit"
              disabled={!selectedBatch || !selectedBatch.backendId || !backendConnected}
            >
              Record Sale
            </button>
          </form>

          <form
            onSubmit={reconcilePhysicalStock}
            className={cardClass}
          >
            <h2 className="text-base font-semibold">
              Physical Stock Reconciliation
            </h2>
            <p className="mt-1 text-xs text-[#7e887f]">
              Enter the actual physical weight remaining. BizFlow calculates
              the weight loss automatically.
            </p>

            <label className="mt-5 block text-xs text-[#aab3aa]">
              Actual Physical Remaining (carats)
              <input
                className={inputClass}
                type="number"
                min="0"
                step="0.001"
                value={physicalCarats}
                onChange={(e) => setPhysicalCarats(e.target.value)}
                placeholder="Enter physically measured carats"
              />
            </label>

            {selectedBatch && (
              <div className="mt-5 rounded-lg border border-[#303831] bg-[#0d100e] p-4">
                <div className="flex justify-between text-xs text-[#939d94]">
                  <span>Purchased</span>
                  <span>
                    {selectedBatch.originalCarats.toFixed(3)} cts
                  </span>
                </div>

                <div className="mt-3 flex justify-between text-xs text-[#939d94]">
                  <span>Total sold</span>
                  <span>{soldCarats(selectedBatch).toFixed(3)} cts</span>
                </div>

                <div className="mt-3 flex justify-between text-xs text-[#939d94]">
                  <span>Physical remaining</span>
                  <span>
                    {physicalCarats === ""
                      ? "Not entered"
                      : `${Number(physicalCarats).toFixed(3)} cts`}
                  </span>
                </div>

                <div className="mt-4 flex justify-between border-t border-[#303831] pt-3">
                  <span className="text-sm font-medium">
                    Calculated weight loss
                  </span>
                  <span className="text-sm font-semibold text-[#e5c46c]">
                    {physicalCarats !== "" &&
                    Number.isFinite(Number(physicalCarats)) &&
                    Number(physicalCarats) >= 0
                      ? (selectedBatch.originalCarats -
                            soldCarats(selectedBatch) -
                            Number(physicalCarats)).toFixed(3)
                      : calculatedWeightLoss(selectedBatch).toFixed(3)}{" "}
                    cts
                  </span>
                </div>
              </div>
            )}

            <button
              className={`${buttonClass} mt-5 w-full`}
              type="submit"
              disabled={!selectedBatch}
            >
              Reconcile Physical Stock
            </button>
          </form>
        </section>

        {/* Purchase batches */}
        <section className={`${cardClass} mb-6`}>
          <h2 className="text-base font-semibold">Purchase Batches</h2>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-[#7e887f]">
                <tr className="border-b border-[#252b26]">
                  {[
                    "Batch",
                    "Supplier",
                    "Purchased",
                    "Sold",
                    "Weight Loss",
                    "Remaining",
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
                {batches.map((batch) => (
                  <tr
                    key={batch.id}
                    onClick={() => setSelectedId(batch.id)}
                    className={`cursor-pointer border-b border-[#252b26] hover:bg-[#171d18] ${
                      selectedId === batch.id ? "bg-[#17251b]" : ""
                    }`}
                  >
                    <td className="whitespace-nowrap px-3 py-4 font-medium text-[#8bd4a8]">
                      {batch.batchNo}
                    </td>
                    <td className="whitespace-nowrap px-3 py-4">
                      {batch.supplier}
                    </td>
                    <td className="whitespace-nowrap px-3 py-4">
                      {batch.originalCarats.toFixed(3)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-4">
                      {soldCarats(batch).toFixed(3)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-4 text-[#e5c46c]">
                      {calculatedWeightLoss(batch).toFixed(3)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-4 font-semibold text-[#70d59a]">
                      {availableCarats(batch).toFixed(3)} cts
                    </td>
                  </tr>
                ))}

                {batches.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-8 text-center text-sm text-[#788279]"
                    >
                      No purchase batches yet. Create your first batch above.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Sales history */}
        {selectedBatch && (
          <section className={cardClass}>
            <h2 className="text-base font-semibold">
              Sales History — {selectedBatch.batchNo}
            </h2>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-[#7e887f]">
                  <tr className="border-b border-[#252b26]">
                    <th className="px-3 py-3">Customer</th>
                    <th className="px-3 py-3">Date</th>
                    <th className="px-3 py-3">Carats Sold</th>
                    <th className="px-3 py-3">Selling Rate</th>
                    <th className="px-3 py-3">Sale Profit</th>
                  </tr>
                </thead>

                <tbody>
                  {selectedBatch.sales.map((sale) => (
                    <tr
                      key={sale.id}
                      className="border-b border-[#252b26]"
                    >
                      <td className="px-3 py-3">{sale.customer}</td>
                      <td className="px-3 py-3">{sale.date}</td>
                      <td className="px-3 py-3">{sale.carats.toFixed(3)} cts</td>
                      <td className="px-3 py-3">{sale.sellingRate == null ? "—" : `₹${sale.sellingRate.toFixed(2)}/ct`}</td>
                      <td className="px-3 py-3">{sale.saleProfit == null ? "—" : `₹${sale.saleProfit.toFixed(2)}`}</td>
                    </tr>
                  ))}

                  {selectedBatch.sales.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-6 text-center text-[#788279]"
                      >
                        No sales recorded for this batch.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
        </>
      ) : (
        <>
          <div className="mb-5 rounded-xl border border-[#725c2b] bg-[#211c10] px-4 py-3 text-xs text-[#d9c58d]">
            Direct trading is saved to PostgreSQL. Supplier purchases and customer sales are linked to each deal without creating owned-stock inventory.
          </div>

          <section className="mb-6 grid grid-cols-2 gap-4 xl:grid-cols-4">
            {[
              ["Deals", directDeals.length],
              ["Purchase Payables", directDeals.reduce((sum, d) => sum + (d.purchase ? d.purchase.carats * d.purchase.rate : 0), 0)],
              ["Customer Receivables", directDeals.reduce((sum, d) => sum + (d.sale ? d.sale.carats * d.sale.rate : 0), 0)],
              ["Gross Profit Preview", directDeals.reduce((sum, d) => sum + (d.sale ? d.sale.carats * d.sale.rate : 0) - (d.purchase ? d.purchase.carats * d.purchase.rate : 0), 0)],
            ].map(([label, value]) => (
              <div className={cardClass} key={label}>
                <p className="text-xs text-[#939d94]">{label}</p>
                <p className="mt-3 text-xl font-semibold">{typeof value === "number" && label !== "Deals" ? `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : value}</p>
              </div>
            ))}
          </section>

          <section className="mb-6 grid grid-cols-1 gap-5 xl:grid-cols-2">
            <form onSubmit={createDirectDeal} className={cardClass}>
              <h2 className="text-base font-semibold">Create Direct-Trading Deal</h2>
              <p className="mt-1 text-xs text-[#7e887f]">Create the shared deal first. Purchase and sale entries are added independently below.</p>
              {[
                ["Deal Reference", dealRef, setDealRef, "e.g. DT-001"],
                ["Supplier", directSupplier, setDirectSupplier, "Supplier name"],
                ["Customer", directCustomer, setDirectCustomer, "Customer name"],
                ["Diamond Quality", quality, setQuality, "e.g. VVS / VS / SI"],
                ["Size / Sieve", sieve, setSieve, "e.g. 2.00–2.99"],
              ].map(([label, value, setter, placeholder]) => (
                <label key={label as string} className="mt-4 block text-xs text-[#aab3aa]">{label as string}
                  <input className={inputClass} value={value as string} onChange={(e) => (setter as (value: string) => void)(e.target.value)} placeholder={placeholder as string} />
                </label>
              ))}
              <label className="mt-4 block text-xs text-[#aab3aa]">Notes
                <textarea className={inputClass} rows={2} value={dealNotes} onChange={(e) => setDealNotes(e.target.value)} placeholder="Deal notes or terms" />
              </label>
              <button className={`${buttonClass} mt-5 w-full`} type="submit">Create Deal</button>
            </form>

            <div className={cardClass}>
              <h2 className="text-base font-semibold">Select Direct Deal</h2>
              <label className="mt-4 block text-xs text-[#aab3aa]">Deal
                <select className={inputClass} value={selectedDirectDealId ?? ""} onChange={(e) => setSelectedDirectDealId(e.target.value || null)}>
                  <option value="">Choose a deal</option>
                  {directDeals.map((deal) => <option key={deal.id} value={deal.id}>{deal.dealRef} — {deal.supplier} → {deal.customer}</option>)}
                </select>
              </label>
              {selectedDirectDeal ? (
                <div className="mt-5 grid grid-cols-2 gap-4 text-sm">
                  <div><p className="text-xs text-[#7e887f]">Supplier</p><p className="mt-1">{selectedDirectDeal.supplier}</p></div>
                  <div><p className="text-xs text-[#7e887f]">Customer</p><p className="mt-1">{selectedDirectDeal.customer}</p></div>
                  <div><p className="text-xs text-[#7e887f]">Quality</p><p className="mt-1">{selectedDirectDeal.quality || "—"}</p></div>
                  <div><p className="text-xs text-[#7e887f]">Size / Sieve</p><p className="mt-1">{selectedDirectDeal.sieve || "—"}</p></div>
                </div>
              ) : <p className="mt-6 text-sm text-[#788279]">Create or select a deal to add its purchase and sale records.</p>}
            </div>
          </section>

          <section className="mb-6 grid grid-cols-1 gap-5 xl:grid-cols-2">
            <form onSubmit={saveDirectPurchase} className={cardClass}>
              <h2 className="text-base font-semibold">Supplier Purchase Record</h2>
              <p className="mt-1 text-xs text-[#7e887f]">Independent supplier payable record for the selected deal.</p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <label className="text-xs text-[#aab3aa]">Pieces<input className={inputClass} type="number" min="1" step="1" value={purchasePieces} onChange={(e) => setPurchasePieces(e.target.value)} /></label>
                <label className="text-xs text-[#aab3aa]">Carats<input className={inputClass} type="number" min="0.001" step="0.001" value={directPurchaseCarats} onChange={(e) => setDirectPurchaseCarats(e.target.value)} /></label>
                <label className="text-xs text-[#aab3aa]">Purchase Rate (₹/ct)<input className={inputClass} type="number" min="0.01" step="0.01" value={purchaseRate} onChange={(e) => setPurchaseRate(e.target.value)} /></label>
                <label className="text-xs text-[#aab3aa]">Purchase Date<input className={inputClass} type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} /></label>
                <label className="text-xs text-[#aab3aa]">Payment Terms<input className={inputClass} value={purchaseTerms} onChange={(e) => setPurchaseTerms(e.target.value)} placeholder="e.g. 30 days" /></label>
                <label className="text-xs text-[#aab3aa]">Due Date<input className={inputClass} type="date" value={purchaseDueDate} onChange={(e) => setPurchaseDueDate(e.target.value)} /></label>
                <label className="col-span-2 text-xs text-[#aab3aa]">Payment Status<select className={inputClass} value={purchaseStatus} onChange={(e) => setPurchaseStatus(e.target.value)}><option>Pending</option><option>Partially Paid</option><option>Paid</option><option>Overdue</option></select></label>
                <label className="col-span-2 flex items-center gap-2 text-xs text-white pt-1">
                  <input type="checkbox" checked={purchaseHasBroker} onChange={(e) => setPurchaseHasBroker(e.target.checked)} className="accent-[#26774b]" />
                  Is there a broker involved?
                </label>
                {purchaseHasBroker && (
                  <>
                    <label className="text-xs text-[#aab3aa]">Broker Name *<input className={inputClass} required value={purchaseBrokerName} onChange={(e) => setPurchaseBrokerName(e.target.value)} /></label>
                    <label className="text-xs text-[#aab3aa]">Brokerage % (default 1%)<input className={inputClass} type="number" step="0.01" min="0.01" value={purchaseBrokerPercent} onChange={(e) => setPurchaseBrokerPercent(e.target.value)} /></label>
                  </>
                )}
              </div>
              <p className="mt-4 text-sm text-[#aab3aa]">Purchase amount preview: <strong className="text-white">₹{(Number(directPurchaseCarats) * Number(purchaseRate) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</strong></p>
              <button className={`${buttonClass} mt-5 w-full`} type="submit" disabled={!selectedDirectDeal}>Save Purchase Record</button>
            </form>

            <form onSubmit={saveDirectSale} className={cardClass}>
              <h2 className="text-base font-semibold">Customer Sales Record</h2>
              <p className="mt-1 text-xs text-[#7e887f]">Independent customer receivable record for the selected deal.</p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <label className="text-xs text-[#aab3aa]">Pieces Sold<input className={inputClass} type="number" min="1" step="1" value={salePieces} onChange={(e) => setSalePieces(e.target.value)} /></label>
                <label className="text-xs text-[#aab3aa]">Carats Sold<input className={inputClass} type="number" min="0.001" step="0.001" value={directSaleCarats} onChange={(e) => setDirectSaleCarats(e.target.value)} /></label>
                <label className="text-xs text-[#aab3aa]">Selling Rate (₹/ct)<input className={inputClass} type="number" min="0.01" step="0.01" value={sellingRate} onChange={(e) => setSellingRate(e.target.value)} /></label>
                <label className="text-xs text-[#aab3aa]">Sale Date<input className={inputClass} type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} /></label>
                <label className="text-xs text-[#aab3aa]">Payment Terms<input className={inputClass} value={saleTerms} onChange={(e) => setSaleTerms(e.target.value)} placeholder="e.g. 15 days" /></label>
                <label className="text-xs text-[#aab3aa]">Due Date<input className={inputClass} type="date" value={saleDueDate} onChange={(e) => setSaleDueDate(e.target.value)} /></label>
                <label className="col-span-2 text-xs text-[#aab3aa]">Payment Status<select className={inputClass} value={saleStatus} onChange={(e) => setSaleStatus(e.target.value)}><option>Pending</option><option>Partially Paid</option><option>Paid</option><option>Overdue</option></select></label>
                <label className="col-span-2 flex items-center gap-2 text-xs text-white pt-1">
                  <input type="checkbox" checked={saleHasBroker} onChange={(e) => setSaleHasBroker(e.target.checked)} className="accent-[#26774b]" />
                  Is there a broker involved?
                </label>
                {saleHasBroker && (
                  <>
                    <label className="text-xs text-[#aab3aa]">Broker Name *<input className={inputClass} required value={saleBrokerName} onChange={(e) => setSaleBrokerName(e.target.value)} /></label>
                    <label className="text-xs text-[#aab3aa]">Brokerage % (default 1%)<input className={inputClass} type="number" step="0.01" min="0.01" value={saleBrokerPercent} onChange={(e) => setSaleBrokerPercent(e.target.value)} /></label>
                  </>
                )}
              </div>
              <p className="mt-4 text-sm text-[#aab3aa]">Sales amount preview: <strong className="text-white">₹{(Number(directSaleCarats) * Number(sellingRate) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</strong></p>
              <button className={`${buttonClass} mt-5 w-full`} type="submit" disabled={!selectedDirectDeal}>Save Sales Record</button>
            </form>
          </section>

            <DirectTradingStoneEntry />

          <section className={`${cardClass} mb-6`}>
            <h2 className="text-base font-semibold">Direct-Trading Deal Register</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-[#7e887f]"><tr className="border-b border-[#252b26]">{["Deal", "Supplier", "Customer", "Purchase (₹)", "Sale (₹)", "Profit Preview (₹)", "Purchase Status", "Sale Status"].map((heading) => <th key={heading} className="whitespace-nowrap px-3 py-3 font-medium">{heading}</th>)}</tr></thead>
                <tbody>
                  {directDeals.map((deal) => {
                    const purchaseAmount = deal.purchase ? deal.purchase.carats * deal.purchase.rate : 0;
                    const saleAmount = deal.sale ? deal.sale.carats * deal.sale.rate : 0;
                    return <tr key={deal.id} onClick={() => setSelectedDirectDealId(deal.id)} className={`cursor-pointer border-b border-[#252b26] hover:bg-[#171d18] ${selectedDirectDealId === deal.id ? "bg-[#17251b]" : ""}`}>
                      <td className="px-3 py-4 font-medium text-[#8bd4a8]">{deal.dealRef}</td><td className="px-3 py-4">{deal.supplier}</td><td className="px-3 py-4">{deal.customer}</td>
                      <td className="px-3 py-4">{deal.purchase ? purchaseAmount.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "—"}</td><td className="px-3 py-4">{deal.sale ? saleAmount.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "—"}</td>
                      <td className="px-3 py-4 text-[#70d59a]">{deal.purchase && deal.sale ? (saleAmount - purchaseAmount).toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "Pending"}</td><td className="px-3 py-4">{deal.purchase?.status ?? "Not recorded"}</td><td className="px-3 py-4">{deal.sale?.status ?? "Not recorded"}</td>
                    </tr>;
                  })}
                  {directDeals.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-sm text-[#788279]">No direct-trading deals created yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
          {selectedDirectDeal && <section className={cardClass}>
            <h2 className="text-base font-semibold">Linked Records — {selectedDirectDeal.dealRef}</h2>
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-[#303831] bg-[#0d100e] p-4"><p className="text-xs text-[#7e887f]">Supplier payable</p><p className="mt-2 text-lg font-semibold">{selectedDirectDeal.purchase ? `₹${(selectedDirectDeal.purchase.carats * selectedDirectDeal.purchase.rate).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "Purchase not recorded"}</p><p className="mt-1 text-xs text-[#aab3aa]">{selectedDirectDeal.purchase ? `${selectedDirectDeal.purchase.status} -+ Due ${selectedDirectDeal.purchase.dueDate || "not set"}` : selectedDirectDeal.supplier}</p></div>
              <div className="rounded-lg border border-[#303831] bg-[#0d100e] p-4"><p className="text-xs text-[#7e887f]">Customer receivable</p><p className="mt-2 text-lg font-semibold">{selectedDirectDeal.sale ? `₹${(selectedDirectDeal.sale.carats * selectedDirectDeal.sale.rate).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "Sale not recorded"}</p><p className="mt-1 text-xs text-[#aab3aa]">{selectedDirectDeal.sale ? `${selectedDirectDeal.sale.status} -+ Due ${selectedDirectDeal.sale.dueDate || "not set"}` : selectedDirectDeal.customer}</p></div>
            </div>
            <p className="mt-4 text-xs text-[#788279]">Purchase and sale are linked through this deal reference only. No owned-stock batch or inventory quantity is created.</p>
          </section>}
        </>
      )}
      </div>
    </AppLayout>
  );
}
