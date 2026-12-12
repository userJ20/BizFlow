
"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";

type TradingMode = "own-stock" | "without-own-stock";

type Sale = {
  id: number;
  customer: string;
  carats: number;
  date: string;
};

type DirectTradingDeal = {
  id: number;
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

type Batch = {
  id: number;
  batchNo: string;
  supplier: string;
  originalCarats: number;
  sales: Sale[];
  physicalRemaining: number | null;
};

const STORAGE_KEY = "bizflow.trading.v1";

const soldCarats = (batch: Batch) =>
  batch.sales.reduce((sum, sale) => sum + sale.carats, 0);

const availableCarats = (batch: Batch) =>
  batch.physicalRemaining ??
  batch.originalCarats - soldCarats(batch);

const calculatedWeightLoss = (batch: Batch) =>
  batch.physicalRemaining === null
    ? 0
    : Math.max(
        0,
        batch.originalCarats -
          soldCarats(batch) -
          batch.physicalRemaining
      );

export default function TradingPage() {
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [activeMode, setActiveMode] = useState<TradingMode>("own-stock");
  const [directDeals, setDirectDeals] = useState<DirectTradingDeal[]>([]);
  const [selectedDirectDealId, setSelectedDirectDealId] = useState<number | null>(null);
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

  const [customer, setCustomer] = useState("");
  const [saleCarats, setSaleCarats] = useState("");
  const [physicalCarats, setPhysicalCarats] = useState("");

  const [message, setMessage] = useState("");
  const [storageReady, setStorageReady] = useState(false);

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
          if ("directDeals" in parsed && Array.isArray(parsed.directDeals)) {
            setDirectDeals(parsed.directDeals as DirectTradingDeal[]);
          }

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

  // Save changes only after the initial load has completed.
  useEffect(() => {
    if (!storageReady) return;

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ batches, selectedId, directDeals })
      );
    } catch {
      setMessage("Could not save trading data. Browser storage may be full or unavailable.");
    }
  }, [batches, selectedId, directDeals, storageReady]);

  const selectedBatch = batches.find((b) => b.id === selectedId);
  const selectedDirectDeal = directDeals.find((deal) => deal.id === selectedDirectDealId);

  function createDirectDeal(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dealRef.trim() || !directSupplier.trim() || !directCustomer.trim()) {
      setMessage("Enter a deal reference, supplier and customer.");
      return;
    }
    if (directDeals.some((deal) => deal.dealRef.toLowerCase() === dealRef.trim().toLowerCase())) {
      setMessage("This deal reference already exists.");
      return;
    }
    const deal: DirectTradingDeal = {
      id: Date.now(), dealRef: dealRef.trim(), supplier: directSupplier.trim(),
      customer: directCustomer.trim(), quality: quality.trim(), sieve: sieve.trim(),
      notes: dealNotes.trim(), purchase: null, sale: null,
    };
    setDirectDeals((current) => [...current, deal]);
    setSelectedDirectDealId(deal.id);
    setDealRef(""); setDirectSupplier(""); setDirectCustomer("");
    setQuality(""); setSieve(""); setDealNotes("");
    setMessage("Direct-trading deal created. Add its purchase and sale records separately.");
  }

  function saveDirectPurchase(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const pieces = Number(purchasePieces), carats = Number(directPurchaseCarats), rate = Number(purchaseRate);
    if (!selectedDirectDeal || !Number.isInteger(pieces) || pieces <= 0 || !Number.isFinite(carats) || carats <= 0 || !Number.isFinite(rate) || rate <= 0 || !purchaseDate) {
      setMessage("Enter valid purchase pieces, carats, rate and date."); return;
    }
    setDirectDeals((current) => current.map((deal) => deal.id === selectedDirectDeal.id ? {
      ...deal, purchase: { pieces, carats, rate, date: purchaseDate, terms: purchaseTerms, dueDate: purchaseDueDate, status: purchaseStatus }
    } : deal));
    setMessage("Supplier purchase record saved and linked to the deal.");
  }

  function saveDirectSale(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const pieces = Number(salePieces), carats = Number(directSaleCarats), rate = Number(sellingRate);
    if (!selectedDirectDeal || !Number.isInteger(pieces) || pieces <= 0 || !Number.isFinite(carats) || carats <= 0 || !Number.isFinite(rate) || rate <= 0 || !saleDate) {
      setMessage("Enter valid sale pieces, carats, rate and date."); return;
    }
    setDirectDeals((current) => current.map((deal) => deal.id === selectedDirectDeal.id ? {
      ...deal, sale: { pieces, carats, rate, date: saleDate, terms: saleTerms, dueDate: saleDueDate, status: saleStatus }
    } : deal));
    setMessage("Customer sale record saved and linked to the deal.");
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

  function createBatch(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const carats = Number(purchaseCarats);

    if (
      !batchNo.trim() ||
      !supplier.trim() ||
      !Number.isFinite(carats) ||
      carats <= 0
    ) {
      setMessage("Enter a valid batch number, supplier and carat weight.");
      return;
    }

    if (
      batches.some(
        (b) =>
          b.batchNo.toLowerCase() === batchNo.trim().toLowerCase()
      )
    ) {
      setMessage("This batch number already exists.");
      return;
    }

    const batch: Batch = {
      id: Date.now(),
      batchNo: batchNo.trim(),
      supplier: supplier.trim(),
      originalCarats: carats,
      sales: [],
      physicalRemaining: null,
    };

    setBatches((current) => [...current, batch]);
    setSelectedId(batch.id);

    setBatchNo("");
    setSupplier("");
    setPurchaseCarats("");
    setMessage("Purchase batch created.");
  }

  function addSale(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const carats = Number(saleCarats);

    if (
      !selectedBatch ||
      !customer.trim() ||
      !Number.isFinite(carats) ||
      carats <= 0
    ) {
      setMessage("Enter a valid customer and sale weight.");
      return;
    }

    if (carats > availableCarats(selectedBatch) + 0.000001) {
      setMessage("Sale exceeds the available carats in this batch.");
      return;
    }

    const sale: Sale = {
      id: Date.now(),
      customer: customer.trim(),
      carats,
      date: new Date().toLocaleDateString("en-IN"),
    };

    setBatches((current) =>
      current.map((batch) =>
        batch.id === selectedBatch.id
          ? {
              ...batch,
              sales: [...batch.sales, sale],
              physicalRemaining:
                batch.physicalRemaining === null
                  ? null
                  : batch.physicalRemaining - carats,
            }
          : batch
      )
    );

    setCustomer("");
    setSaleCarats("");
    setMessage("Sale recorded successfully.");
  }

  function reconcilePhysicalStock(
    e: React.FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const physical = Number(physicalCarats);

    if (
      !selectedBatch ||
      physicalCarats.trim() === "" ||
      !Number.isFinite(physical) ||
      physical < 0
    ) {
      setMessage("Enter a valid physical remaining weight.");
      return;
    }

    const unsold =
      selectedBatch.originalCarats - soldCarats(selectedBatch);

    if (physical > unsold + 0.000001) {
      setMessage(
        "Physical remaining weight cannot exceed the unsold weight."
      );
      return;
    }

    const loss = Math.max(0, unsold - physical);

    setBatches((current) =>
      current.map((batch) =>
        batch.id === selectedBatch.id
          ? { ...batch, physicalRemaining: physical }
          : batch
      )
    );

    setPhysicalCarats("");
    setMessage(
      `Reconciliation complete. Calculated weight loss: ${loss.toFixed(3)} cts.`
    );
  }

  const cardClass =
    "rounded-xl border border-[#252b26] bg-[#111512] p-5";

  const inputClass =
    "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";

  const buttonClass =
    "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#318c5b] disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1600px] p-7">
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

          <span className="rounded-lg border border-[#303831] px-3 py-2 text-xs text-[#8e988f]">
            Frontend prototype
          </span>
        </div>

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

            <button
              className={`${buttonClass} mt-5 w-full`}
              type="submit"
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

            <button
              className={`${buttonClass} mt-5 w-full`}
              type="submit"
              disabled={!selectedBatch}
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
                max={
                  selectedBatch
                    ? selectedBatch.originalCarats -
                      soldCarats(selectedBatch)
                    : undefined
                }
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
                      ? Math.max(
                          0,
                          selectedBatch.originalCarats -
                            soldCarats(selectedBatch) -
                            Number(physicalCarats)
                        ).toFixed(3)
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
                      <td className="px-3 py-3">
                        {sale.carats.toFixed(3)} cts
                      </td>
                    </tr>
                  ))}

                  {selectedBatch.sales.length === 0 && (
                    <tr>
                      <td
                        colSpan={3}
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
            Direct-trading prototype: purchase and sale records are linked by deal, but this mode never creates owned inventory. Entries currently remain in page memory and reset on refresh; backend persistence comes in a later phase.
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
                <select className={inputClass} value={selectedDirectDealId ?? ""} onChange={(e) => setSelectedDirectDealId(e.target.value ? Number(e.target.value) : null)}>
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
              </div>
              <p className="mt-4 text-sm text-[#aab3aa]">Sales amount preview: <strong className="text-white">₹{(Number(directSaleCarats) * Number(sellingRate) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</strong></p>
              <button className={`${buttonClass} mt-5 w-full`} type="submit" disabled={!selectedDirectDeal}>Save Sales Record</button>
            </form>
          </section>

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
              <div className="rounded-lg border border-[#303831] bg-[#0d100e] p-4"><p className="text-xs text-[#7e887f]">Supplier payable</p><p className="mt-2 text-lg font-semibold">{selectedDirectDeal.purchase ? `₹${(selectedDirectDeal.purchase.carats * selectedDirectDeal.purchase.rate).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "Purchase not recorded"}</p><p className="mt-1 text-xs text-[#aab3aa]">{selectedDirectDeal.purchase ? `${selectedDirectDeal.purchase.status} · Due ${selectedDirectDeal.purchase.dueDate || "not set"}` : selectedDirectDeal.supplier}</p></div>
              <div className="rounded-lg border border-[#303831] bg-[#0d100e] p-4"><p className="text-xs text-[#7e887f]">Customer receivable</p><p className="mt-2 text-lg font-semibold">{selectedDirectDeal.sale ? `₹${(selectedDirectDeal.sale.carats * selectedDirectDeal.sale.rate).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "Sale not recorded"}</p><p className="mt-1 text-xs text-[#aab3aa]">{selectedDirectDeal.sale ? `${selectedDirectDeal.sale.status} · Due ${selectedDirectDeal.sale.dueDate || "not set"}` : selectedDirectDeal.customer}</p></div>
            </div>
            <p className="mt-4 text-xs text-[#788279]">Purchase and sale are linked through this deal reference only. No owned-stock batch or inventory quantity is created.</p>
          </section>}
        </>
      )}
      </div>
    </AppLayout>
  );
}
