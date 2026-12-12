
"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";

type Sale = {
  id: number;
  customer: string;
  carats: number;
  date: string;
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
        JSON.stringify({ batches, selectedId })
      );
    } catch {
      setMessage("Could not save trading data. Browser storage may be full or unavailable.");
    }
  }, [batches, selectedId, storageReady]);

  const selectedBatch = batches.find((b) => b.id === selectedId);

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
      </div>
    </AppLayout>
  );
}
