"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
import PartySelect from "@/components/PartySelect";
import GoldQualitySelect from "@/components/GoldQualitySelect";
import { api, ApiError } from "@/lib/api";
import { downloadObjectsCsv } from "@/lib/csv";

type PurchaseType = "Diamond" | "Gold" | "Labour";
type CostingMode = "manual" | "automatic";
type PaymentStatus = "Pending" | "Partially Paid" | "Paid";

type Purchase = {
  id: string;
  purchase_type: PurchaseType;
  date: string;
  due_date: string | null;
  supplier: string;
  pieces: number | null;
  quantity: string | number;
  quality: string;
  rate: string | number;
  total: string | number;
};

type Product = {
  id: string;
  name: string;
  description: string;
  date: string;
  costing_mode: CostingMode;
  diamond_cost: string | number;
  gold_cost: string | number;
  labour_cost: string | number;
  additional_charges: string | number;
  total_cost: string | number;
  sold: boolean;
};

type Sale = {
  id: string;
  product_id: string;
  customer: string;
  selling_price: string | number;
  sale_date: string;
  due_date: string | null;
  payment_status: PaymentStatus;
};

type ProductMaterial = {
  id: string;
  product_id: string;
  purchase_id: string;
  material_type: PurchaseType;
  quantity_used: string | number;
  rate_snapshot: string | number;
  calculated_cost: string | number;
};

type MaterialLine = {
  purchase_id: string;
  quantity_used: string;
};

const inputClass =
  "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";
const labelClass = "block text-xs text-[#aab3aa]";
const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-4 sm:p-5";
const buttonClass =
  "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#318c5b] disabled:cursor-not-allowed disabled:opacity-50";

const numberValue = (value: string | number | null | undefined) =>
  Number(value ?? 0) || 0;

const money = (value: string | number | null | undefined) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(numberValue(value));

function localDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function JewelleryPage() {
  const [tab, setTab] = useState<"purchases" | "production" | "sales">("purchases");
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [materialsByProduct, setMaterialsByProduct] = useState<ProductMaterial[]>([]);
  const [today, setToday] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Purchase form
  const [purchaseType, setPurchaseType] = useState<PurchaseType>("Diamond");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [purchaseDueDate, setPurchaseDueDate] = useState("");
  const [supplier, setSupplier] = useState("");
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [goldQuality, setGoldQuality] = useState("22K (916)");
  const [pieces, setPieces] = useState("");
  const [purchaseQuantity, setPurchaseQuantity] = useState("");
  const [quality, setQuality] = useState("");
  const [purchaseRate, setPurchaseRate] = useState("");

  // Production form
  const [productName, setProductName] = useState("");
  const [productDescription, setProductDescription] = useState("");
  const [productionDate, setProductionDate] = useState("");
  const [costingMode, setCostingMode] = useState<CostingMode>("automatic");
  const [diamondCost, setDiamondCost] = useState("");
  const [goldCost, setGoldCost] = useState("");
  const [labourCost, setLabourCost] = useState("");
  const [additionalCharges, setAdditionalCharges] = useState("");
  const [materialLines, setMaterialLines] = useState<MaterialLine[]>([
    { purchase_id: "", quantity_used: "" },
  ]);

  // Sale form
  const [saleProductId, setSaleProductId] = useState("");
  const [customer, setCustomer] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [sellingPrice, setSellingPrice] = useState("");
  const [saleDate, setSaleDate] = useState("");
  const [saleDueDate, setSaleDueDate] = useState("");
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("Pending");

  const loadAll = useCallback(async () => {
    try {
      const [purchaseRows, productRows, saleRows] = await Promise.all([
        api.get<Purchase[]>("/api/jewellery/purchases"),
        api.get<Product[]>("/api/jewellery/products"),
        api.get<Sale[]>("/api/jewellery/sales"),
      ]);

      setPurchases(purchaseRows);
      setProducts(productRows);
      setSales(saleRows);

      // Fetch saved material allocations so the UI can show remaining quantities.
      const allocationResults = await Promise.all(
        productRows.map((product) =>
          api.get<ProductMaterial[]>(
            `/api/jewellery/products/${product.id}/materials`,
          ),
        ),
      );
      setMaterialsByProduct(allocationResults.flat());
    } catch (error) {
      setMessage(
        error instanceof ApiError
          ? error.message
          : "Could not load jewellery records.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const date = localDate();
    setToday(date);
    setPurchaseDate(date);
    setProductionDate(date);
    setSaleDate(date);
    void loadAll();
  }, [loadAll]);

  const availableProducts = useMemo(
    () => products.filter((product) => !product.sold),
    [products],
  );

  const usedByPurchase = useMemo(() => {
    const totals = new Map<string, number>();
    for (const material of materialsByProduct) {
      totals.set(
        material.purchase_id,
        (totals.get(material.purchase_id) ?? 0) +
          numberValue(material.quantity_used),
      );
    }
    return totals;
  }, [materialsByProduct]);

  const remainingForPurchase = (purchase: Purchase) =>
    Math.max(
      0,
      numberValue(purchase.quantity) -
        (usedByPurchase.get(purchase.id) ?? 0),
    );

  const selectedMaterials = materialLines
    .map((line) => ({
      line,
      purchase: purchases.find((purchase) => purchase.id === line.purchase_id),
    }))
    .filter(
      (
        item,
      ): item is {
        line: MaterialLine;
        purchase: Purchase;
      } => Boolean(item.purchase),
    );

  const automaticCostPreview = selectedMaterials.reduce((total, item) => {
    return (
      total +
      numberValue(item.line.quantity_used) * numberValue(item.purchase.rate)
    );
  }, 0);

  const manualCostPreview =
    numberValue(diamondCost) +
    numberValue(goldCost) +
    numberValue(labourCost);

  const totalCostPreview =
    (costingMode === "automatic" ? automaticCostPreview : manualCostPreview) +
    numberValue(additionalCharges);

  const summary = useMemo(() => {
    const purchaseValue = purchases.reduce(
      (sum, purchase) => sum + numberValue(purchase.total),
      0,
    );
    const productionCost = products.reduce(
      (sum, product) => sum + numberValue(product.total_cost),
      0,
    );
    const salesValue = sales.reduce(
      (sum, sale) => sum + numberValue(sale.selling_price),
      0,
    );
    const productCostById = new Map(
      products.map((product) => [product.id, numberValue(product.total_cost)]),
    );
    const profit = sales.reduce(
      (sum, sale) =>
        sum +
        numberValue(sale.selling_price) -
        (productCostById.get(sale.product_id) ?? 0),
      0,
    );
    return { purchaseValue, productionCost, salesValue, profit };
  }, [purchases, products, sales]);

  function updateMaterialLine(
    index: number,
    field: keyof MaterialLine,
    value: string,
  ) {
    setMaterialLines((current) =>
      current.map((line, lineIndex) =>
        lineIndex === index ? { ...line, [field]: value } : line,
      ),
    );
  }

  function addMaterialLine() {
    setMaterialLines((current) => [
      ...current,
      { purchase_id: "", quantity_used: "" },
    ]);
  }

  function removeMaterialLine(index: number) {
    setMaterialLines((current) =>
      current.length === 1
        ? [{ purchase_id: "", quantity_used: "" }]
        : current.filter((_, lineIndex) => lineIndex !== index),
    );
  }

  async function addPurchase(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!purchaseDate || !supplier.trim()) {
      setMessage("Enter the supplier and purchase date.");
      return;
    }

    const quantity = Number(purchaseQuantity);
    const rate = Number(purchaseRate);
    const pieceCount = pieces ? Number(pieces) : undefined;

    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(rate) || rate <= 0) {
      setMessage("Enter a valid quantity and rate.");
      return;
    }
    if (purchaseType === "Diamond" && (!pieceCount || pieceCount <= 0 || !Number.isInteger(pieceCount))) {
      setMessage("Enter a valid whole number of diamond pieces.");
      return;
    }

    setSaving(true);
    try {
      await api.post("/api/jewellery/purchases", {
        purchase_type: purchaseType,
        date: purchaseDate,
        due_date: purchaseDueDate || null,
        supplier: supplier.trim(),
        pieces: purchaseType === "Diamond" ? pieceCount : null,
        quantity: purchaseQuantity,
        quality: quality.trim(),
        rate: purchaseRate,
      });

      setSupplier("");
      setPieces("");
      setPurchaseQuantity("");
      setQuality("");
      setPurchaseRate("");
      setPurchaseDueDate("");
      setMessage(`${purchaseType} purchase saved.`);
      await loadAll();
    } catch (error) {
      setMessage(
        error instanceof ApiError ? error.message : "Could not save purchase.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function createProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!productName.trim() || !productionDate) {
      setMessage("Enter the product name and production date.");
      return;
    }

    const materials = materialLines
      .filter((line) => line.purchase_id && line.quantity_used.trim())
      .map((line) => ({
        purchase_id: line.purchase_id,
        quantity_used: line.quantity_used,
      }));

    if (costingMode === "automatic") {
      if (materials.length === 0) {
        setMessage("Select at least one material purchase and enter its used quantity.");
        return;
      }
      if (new Set(materials.map((item) => item.purchase_id)).size !== materials.length) {
        setMessage("Each purchase can only be selected once. Add a different purchase instead.");
        return;
      }
      if (materials.some((item) => !Number.isFinite(Number(item.quantity_used)) || Number(item.quantity_used) <= 0)) {
        setMessage("Enter a valid quantity used for every selected purchase.");
        return;
      }
    } else if (
      [diamondCost, goldCost, labourCost, additionalCharges].some(
        (value) => value.trim() && (!Number.isFinite(Number(value)) || Number(value) < 0),
      )
    ) {
      setMessage("Manual costs and additional charges cannot be negative.");
      return;
    }

    setSaving(true);
    try {
      await api.post("/api/jewellery/products", {
        name: productName.trim(),
        description: productDescription.trim(),
        date: productionDate,
        costing_mode: costingMode,
        diamond_cost: costingMode === "manual" ? diamondCost || "0" : "0",
        gold_cost: costingMode === "manual" ? goldCost || "0" : "0",
        labour_cost: costingMode === "manual" ? labourCost || "0" : "0",
        additional_charges: additionalCharges || "0",
        materials: costingMode === "automatic" ? materials : [],
      });

      setProductName("");
      setProductDescription("");
      setDiamondCost("");
      setGoldCost("");
      setLabourCost("");
      setAdditionalCharges("");
      setMaterialLines([{ purchase_id: "", quantity_used: "" }]);
      setMessage("Jewellery product and manufacturing cost sheet saved.");
      await loadAll();
    } catch (error) {
      setMessage(
        error instanceof ApiError
          ? error.message
          : "Could not create jewellery product.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function recordSale(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saleProductId || !customer.trim() || Number(sellingPrice) <= 0 || !saleDate) {
      setMessage("Select a product and enter customer, sale date and valid selling price.");
      return;
    }

    setSaving(true);
    try {
      await api.post("/api/jewellery/sales", {
        product_id: saleProductId,
        customer: customer.trim(),
        selling_price: sellingPrice,
        sale_date: saleDate,
        due_date: saleDueDate || null,
        payment_status: paymentStatus,
      });

      setSaleProductId("");
      setCustomer("");
      setSellingPrice("");
      setSaleDueDate("");
      setPaymentStatus("Pending");
      setMessage("Jewellery sale recorded.");
      await loadAll();
    } catch (error) {
      setMessage(
        error instanceof ApiError ? error.message : "Could not record jewellery sale.",
      );
    } finally {
      setSaving(false);
    }
  }

  const selectedSaleProduct = products.find(
    (product) => product.id === saleProductId,
  );

  const exportJewellery = () => {
    const records = tab === "purchases" ? purchases : tab === "sales" ? sales : products;
    downloadObjectsCsv(`bizflow-jewellery-${tab}-${new Date().toISOString().slice(0, 10)}.csv`, records as unknown as Record<string, unknown>[]);
  };

  return (
    <AppLayout>
      <main className="page-shell">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">
              BUSINESS / JEWELLERY
            </p>
            <h1 className="mt-2 text-xl font-semibold text-[#f0f2ee] sm:text-2xl">
              Jewellery Management
            </h1>
            <p className="mt-1 text-sm text-[#879188]">
              Track material purchases, production costing and finished-product sales.
            </p>
          </div>
          <div className="flex items-center gap-3"><button type="button" onClick={exportJewellery} className="rounded-lg border border-[#347c50] px-3 py-2 text-xs text-[#b8e7c7]">Export CSV</button><span className="text-xs text-[#879188]">
            {loading ? "Loading records..." : `${purchases.length} purchases · ${products.length} products · ${sales.length} sales`}
          </span></div>
        </header>

        {message && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#304234] bg-[#131b15] px-4 py-3 text-sm text-[#b9e6c9]">
            <span>{message}</span>
            <button
              type="button"
              onClick={() => setMessage("")}
              className="text-[#aab3aa] hover:text-white"
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}

        <section className="hidden grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 md:grid">
          {[
            ["Material Purchases", money(summary.purchaseValue)],
            ["Production Cost", money(summary.productionCost)],
            ["Jewellery Sales", money(summary.salesValue)],
            ["Sales Profit", money(summary.profit)],
          ].map(([label, value]) => (
            <div className={cardClass} key={label}>
              <p className="text-xs text-[#939d94]">{label}</p>
              <p className="mt-3 text-xl font-semibold tabular-nums text-[#f0f2ee]">
                {value}
              </p>
            </div>
          ))}
        </section>

        {/* Compact section selector on mobile */}
        <div className="md:hidden">
          <label className={labelClass}>
            Jewellery section
            <select
              className={inputClass}
              value={tab}
              onChange={(event) =>
                setTab(event.target.value as "purchases" | "production" | "sales")
              }
            >
              <option value="purchases">Purchases</option>
              <option value="production">Product Costing</option>
              <option value="sales">Sales</option>
            </select>
          </label>
        </div>

        {/* Existing desktop section tabs */}
        <nav className="hidden flex-wrap gap-2 border-b border-[#252b26] pb-3 md:flex">
          {([
            ["purchases", "Purchases"],
            ["production", "Product Costing"],
            ["sales", "Sales"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`rounded-lg px-4 py-2 text-sm transition ${
                tab === value
                  ? "bg-[#193b29] text-[#55d18f]"
                  : "text-[#9ca59d] hover:bg-[#1a201b]"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {tab === "purchases" && (
          <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
            <form onSubmit={addPurchase} className={`${cardClass} space-y-4`}>
              <h2 className="text-base font-semibold text-[#f0f2ee]">
                Record Material Purchase
              </h2>
              <label className={labelClass}>
                Purchase Type
                <select
                  className={inputClass}
                  value={purchaseType}
                  onChange={(event) => setPurchaseType(event.target.value as PurchaseType)}
                >
                  <option value="Diamond">Diamond</option>
                  <option value="Gold">Gold</option>
                  <option value="Labour">Labour</option>
                </select>
              </label>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className={labelClass}>
                  Purchase Date
                  <input
                    className={inputClass}
                    type="date"
                    value={purchaseDate}
                    onChange={(event) => setPurchaseDate(event.target.value)}
                    required
                  />
                </label>
                <label className={labelClass}>
                  Due Date (optional)
                  <input
                    className={inputClass}
                    type="date"
                    value={purchaseDueDate}
                    min={purchaseDate || undefined}
                    onChange={(event) => setPurchaseDueDate(event.target.value)}
                  />
                </label>
              </div>

              <PartySelect
                kind="supplier"
                label="Supplier / Party"
                valueId={supplierId}
                valueName={supplier}
                onChange={(id, name) => {
                  setSupplierId(id);
                  setSupplier(name);
                }}
                placeholder="Supplier or karigar name"
                required
              />

              {purchaseType === "Gold" && (
                <GoldQualitySelect
                  label="Gold Quality / Purity"
                  value={goldQuality}
                  onChange={setGoldQuality}
                  required
                />
              )}

              {purchaseType === "Diamond" && (
                <label className={labelClass}>
                  Number of Pieces
                  <input
                    className={inputClass}
                    type="number"
                    min="1"
                    step="1"
                    value={pieces}
                    onChange={(event) => setPieces(event.target.value)}
                    required
                  />
                </label>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className={labelClass}>
                  {purchaseType === "Diamond" ? "Carats" : purchaseType === "Gold" ? "Weight (grams)" : "Weight / Quantity"}
                  <input
                    className={inputClass}
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={purchaseQuantity}
                    onChange={(event) => setPurchaseQuantity(event.target.value)}
                    required
                  />
                </label>
                <label className={labelClass}>
                  {purchaseType === "Diamond" ? "Rate per Carat (₹)" : purchaseType === "Gold" ? "Rate per Gram (₹)" : "Labour Rate (₹ per unit)"}
                  <input
                    className={inputClass}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={purchaseRate}
                    onChange={(event) => setPurchaseRate(event.target.value)}
                    required
                  />
                </label>
              </div>

              <label className={labelClass}>
                Quality / Details
                <input
                  className={inputClass}
                  value={quality}
                  onChange={(event) => setQuality(event.target.value)}
                  placeholder={purchaseType === "Diamond" ? "e.g. VS / VVS" : purchaseType === "Gold" ? "e.g. 18K / 22K" : "Work details"}
                />
              </label>

              <div className="rounded-lg bg-[#0d100e] p-3">
                <p className="text-xs text-[#879188]">Purchase Value</p>
                <p className="mt-1 text-lg font-semibold text-[#8bd4a8]">
                  {money(numberValue(purchaseQuantity) * numberValue(purchaseRate))}
                </p>
              </div>

              <button className={`${buttonClass} w-full`} type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save Purchase"}
              </button>
            </form>

            <section className={cardClass}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#f0f2ee]">
                    Purchase Register
                  </h2>
                  <p className="mt-1 text-xs text-[#7e887f]">
                    Material quantities and rates used for production costing.
                  </p>
                </div>
                <span className="text-xs text-[#8e988f]">{purchases.length} records</span>
              </div>
              <div className="mt-4 overflow-x-auto rounded-lg">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead className="text-xs text-[#7e887f]">
                    <tr className="border-b border-[#252b26]">
                      <th className="px-3 py-3">Type / Date</th>
                      <th className="px-3 py-3">Supplier</th>
                      <th className="px-3 py-3">Quantity</th>
                      <th className="px-3 py-3">Rate</th>
                      <th className="px-3 py-3">Remaining</th>
                      <th className="px-3 py-3">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchases.map((purchase) => (
                      <tr key={purchase.id} className="border-b border-[#252b26]">
                        <td className="px-3 py-3">
                          <p className="font-medium text-[#e8ece8]">{purchase.purchase_type}</p>
                          <p className="mt-1 text-xs text-[#788279]">{purchase.date}</p>
                        </td>
                        <td className="px-3 py-3">{purchase.supplier}</td>
                        <td className="px-3 py-3 tabular-nums">{numberValue(purchase.quantity).toFixed(3)}</td>
                        <td className="px-3 py-3 tabular-nums">{money(purchase.rate)}</td>
                        <td className="px-3 py-3 tabular-nums">{remainingForPurchase(purchase).toFixed(3)}</td>
                        <td className="px-3 py-3 font-medium">{money(purchase.total)}</td>
                      </tr>
                    ))}
                    {purchases.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-sm text-[#788279]">
                          No purchases recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </section>
        )}

        {tab === "production" && (
          <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
            <form onSubmit={createProduct} className={`${cardClass} space-y-4`}>
              <div>
                <h2 className="text-base font-semibold text-[#f0f2ee]">
                  Create Jewellery Cost Sheet
                </h2>
                <p className="mt-1 text-xs text-[#7e887f]">
                  Choose automatic purchase-linked costing or enter costs manually.
                </p>
              </div>

              <label className={labelClass}>
                Product Name
                <input
                  className={inputClass}
                  value={productName}
                  onChange={(event) => setProductName(event.target.value)}
                  placeholder="e.g. Diamond ring"
                  required
                />
              </label>
              <label className={labelClass}>
                Product Details
                <input
                  className={inputClass}
                  value={productDescription}
                  onChange={(event) => setProductDescription(event.target.value)}
                  placeholder="Design, model or other details"
                />
              </label>
              <label className={labelClass}>
                Production Date
                <input
                  className={inputClass}
                  type="date"
                  value={productionDate}
                  onChange={(event) => setProductionDate(event.target.value)}
                  required
                />
              </label>

              <div>
                <p className={labelClass}>Costing Method</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCostingMode("automatic")}
                    className={`rounded-lg border px-3 py-3 text-sm ${
                      costingMode === "automatic"
                        ? "border-[#397c55] bg-[#193b29] text-[#8bd4a8]"
                        : "border-[#303831] text-[#aab3aa]"
                    }`}
                  >
                    Automatic
                    <span className="mt-1 block text-[11px] opacity-75">Link material purchases</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCostingMode("manual")}
                    className={`rounded-lg border px-3 py-3 text-sm ${
                      costingMode === "manual"
                        ? "border-[#397c55] bg-[#193b29] text-[#8bd4a8]"
                        : "border-[#303831] text-[#aab3aa]"
                    }`}
                  >
                    Manual
                    <span className="mt-1 block text-[11px] opacity-75">Enter costs yourself</span>
                  </button>
                </div>
              </div>

              {costingMode === "automatic" ? (
                <div className="space-y-3 rounded-lg border border-[#29372d] bg-[#0d100e] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#e8ece8]">Material Usage</h3>
                      <p className="mt-1 text-xs text-[#879188]">
                        You can select multiple purchases, including multiple purchases of the same material.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={addMaterialLine}
                      className="rounded-lg border border-[#397c55] px-3 py-2 text-xs text-[#8bd4a8]"
                    >
                      + Add Material
                    </button>
                  </div>

                  {materialLines.map((line, index) => {
                    const selectedPurchase = purchases.find(
                      (purchase) => purchase.id === line.purchase_id,
                    );
                    const remaining = selectedPurchase
                      ? remainingForPurchase(selectedPurchase)
                      : 0;
                    const lineCost =
                      numberValue(line.quantity_used) *
                      numberValue(selectedPurchase?.rate);
                    return (
                      <div key={index} className="rounded-lg border border-[#252b26] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-medium text-[#aab3aa]">
                            Material {index + 1}
                          </p>
                          <button
                            type="button"
                            onClick={() => removeMaterialLine(index)}
                            className="text-xs text-[#c88f8f] hover:text-[#f0aaaa]"
                          >
                            Remove
                          </button>
                        </div>
                        <label className={`${labelClass} mt-2`}>
                          Select Purchase
                          <select
                            className={inputClass}
                            value={line.purchase_id}
                            onChange={(event) =>
                              updateMaterialLine(index, "purchase_id", event.target.value)
                            }
                          >
                            <option value="">Choose a purchase...</option>
                            {purchases.map((purchase) => {
                              const alreadySelected = materialLines.some(
                                (otherLine, otherIndex) =>
                                  otherIndex !== index &&
                                  otherLine.purchase_id === purchase.id,
                              );
                              return (
                                <option
                                  key={purchase.id}
                                  value={purchase.id}
                                  disabled={alreadySelected || remainingForPurchase(purchase) <= 0}
                                >
                                  {purchase.purchase_type} · {purchase.supplier} · {purchase.quality || "No quality"} · Remaining {remainingForPurchase(purchase).toFixed(3)} · {money(purchase.rate)}/unit
                                </option>
                              );
                            })}
                          </select>
                        </label>
                        {selectedPurchase && (
                          <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                            <div>
                              <p className="text-[#788279]">Available quantity</p>
                              <p className="mt-1 text-[#e8ece8]">{remaining.toFixed(3)}</p>
                            </div>
                            <div>
                              <p className="text-[#788279]">Purchase rate</p>
                              <p className="mt-1 text-[#e8ece8]">{money(selectedPurchase.rate)}</p>
                            </div>
                          </div>
                        )}
                        <label className={`${labelClass} mt-3`}>
                          Quantity Used
                          <input
                            className={inputClass}
                            type="number"
                            min="0.001"
                            step="0.001"
                            max={remaining}
                            value={line.quantity_used}
                            onChange={(event) =>
                              updateMaterialLine(index, "quantity_used", event.target.value)
                            }
                            placeholder="Enter quantity used"
                          />
                        </label>
                        <p className="mt-2 text-right text-xs text-[#8bd4a8]">
                          Calculated cost: {money(lineCost)}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className={labelClass}>
                    Diamond Cost (₹)
                    <input
                      className={inputClass}
                      type="number"
                      min="0"
                      step="0.01"
                      value={diamondCost}
                      onChange={(event) => setDiamondCost(event.target.value)}
                    />
                  </label>
                  <label className={labelClass}>
                    Gold Cost (₹)
                    <input
                      className={inputClass}
                      type="number"
                      min="0"
                      step="0.01"
                      value={goldCost}
                      onChange={(event) => setGoldCost(event.target.value)}
                    />
                  </label>
                  <label className={labelClass}>
                    Labour Cost (₹)
                    <input
                      className={inputClass}
                      type="number"
                      min="0"
                      step="0.01"
                      value={labourCost}
                      onChange={(event) => setLabourCost(event.target.value)}
                    />
                  </label>
                </div>
              )}

              <label className={labelClass}>
                Additional Charges (₹)
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  step="0.01"
                  value={additionalCharges}
                  onChange={(event) => setAdditionalCharges(event.target.value)}
                  placeholder="Making, setting or other charges"
                />
              </label>

              <div className="rounded-lg border border-[#31523c] bg-[#102017] p-4">
                <p className="text-xs text-[#8e988f]">Total Manufacturing Cost Preview</p>
                <p className="mt-1 text-2xl font-semibold text-[#8bd4a8]">
                  {money(totalCostPreview)}
                </p>
                <p className="mt-2 text-xs text-[#8e988f]">
                  {costingMode === "automatic"
                    ? "Purchase-linked material costs + additional charges"
                    : "Diamond + Gold + Labour + additional charges"}
                </p>
              </div>

              <button className={`${buttonClass} w-full`} type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save Product Cost Sheet"}
              </button>
            </form>

            <section className={cardClass}>
              <h2 className="text-base font-semibold text-[#f0f2ee]">Jewellery Products</h2>
              <p className="mt-1 text-xs text-[#7e887f]">
                Saved production costs and product availability.
              </p>
              <div className="mt-4 space-y-3">
                {products.map((product) => (
                  <div key={product.id} className="rounded-lg border border-[#252b26] bg-[#0d100e] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-[#e8ece8]">{product.name}</p>
                        <p className="mt-1 text-xs text-[#788279]">
                          {product.date} · {product.description || "No additional details"}
                        </p>
                      </div>
                      <span className={`rounded-md px-2 py-1 text-xs ${
                        product.sold
                          ? "bg-[#292d28] text-[#aab3aa]"
                          : "bg-[#193b29] text-[#8bd4a8]"
                      }`}>
                        {product.sold ? "Sold" : "Available"}
                      </span>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                      <div>
                        <p className="text-[#788279]">Diamond</p>
                        <p className="mt-1">{money(product.diamond_cost)}</p>
                      </div>
                      <div>
                        <p className="text-[#788279]">Gold</p>
                        <p className="mt-1">{money(product.gold_cost)}</p>
                      </div>
                      <div>
                        <p className="text-[#788279]">Labour</p>
                        <p className="mt-1">{money(product.labour_cost)}</p>
                      </div>
                      <div>
                        <p className="text-[#788279]">Additional</p>
                        <p className="mt-1">{money(product.additional_charges)}</p>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-[#252b26] pt-3 text-sm">
                      <span className="text-[#aab3aa]">
                        {product.costing_mode === "automatic" ? "Automatic costing" : "Manual costing"}
                      </span>
                      <strong className="text-[#8bd4a8]">{money(product.total_cost)}</strong>
                    </div>
                  </div>
                ))}
                {products.length === 0 && (
                  <p className="py-10 text-center text-sm text-[#788279]">
                    No jewellery products created yet.
                  </p>
                )}
              </div>
            </section>
          </section>
        )}

        {tab === "sales" && (
          <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <form onSubmit={recordSale} className={`${cardClass} space-y-4`}>
              <h2 className="text-base font-semibold text-[#f0f2ee]">Record Jewellery Sale</h2>
              <label className={labelClass}>
                Finished Product
                <select
                  className={inputClass}
                  value={saleProductId}
                  onChange={(event) => setSaleProductId(event.target.value)}
                  required
                >
                  <option value="">Select an available product</option>
                  {availableProducts.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name} · Cost {money(product.total_cost)}
                    </option>
                  ))}
                </select>
              </label>
              <PartySelect
                kind="customer"
                label="Customer"
                valueId={customerId}
                valueName={customer}
                onChange={(id, name) => {
                  setCustomerId(id);
                  setCustomer(name);
                }}
                placeholder="Customer name"
                required
              />
              <label className={labelClass}>
                Selling Price (₹)
                <input
                  className={inputClass}
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={sellingPrice}
                  onChange={(event) => setSellingPrice(event.target.value)}
                  required
                />
              </label>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className={labelClass}>
                  Sale Date
                  <input
                    className={inputClass}
                    type="date"
                    value={saleDate}
                    onChange={(event) => setSaleDate(event.target.value)}
                    required
                  />
                </label>
                <label className={labelClass}>
                  Due Date (optional)
                  <input
                    className={inputClass}
                    type="date"
                    value={saleDueDate}
                    min={saleDate || undefined}
                    onChange={(event) => setSaleDueDate(event.target.value)}
                  />
                </label>
              </div>
              <label className={labelClass}>
                Payment Status
                <select
                  className={inputClass}
                  value={paymentStatus}
                  onChange={(event) => setPaymentStatus(event.target.value as PaymentStatus)}
                >
                  <option value="Pending">Pending</option>
                  <option value="Partially Paid">Partially Paid</option>
                  <option value="Paid">Paid</option>
                </select>
              </label>

              {selectedSaleProduct && (
                <div className="rounded-lg border border-[#31523c] bg-[#102017] p-4">
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="text-[#aab3aa]">Production Cost</span>
                    <strong>{money(selectedSaleProduct.total_cost)}</strong>
                  </div>
                  <div className="mt-2 flex justify-between gap-3 text-sm">
                    <span className="text-[#aab3aa]">Estimated Profit</span>
                    <strong className={
                      Number(sellingPrice) - numberValue(selectedSaleProduct.total_cost) >= 0
                        ? "text-[#8bd4a8]"
                        : "text-[#e5a0a0]"
                    }>
                      {money(Number(sellingPrice) - numberValue(selectedSaleProduct.total_cost))}
                    </strong>
                  </div>
                </div>
              )}

              <button
                className={`${buttonClass} w-full`}
                type="submit"
                disabled={saving || availableProducts.length === 0}
              >
                {saving ? "Saving..." : "Save Jewellery Sale"}
              </button>
            </form>

            <section className={cardClass}>
              <h2 className="text-base font-semibold text-[#f0f2ee]">Jewellery Sales Register</h2>
              <p className="mt-1 text-xs text-[#7e887f]">
                Each sale is linked to its product and manufacturing cost.
              </p>
              <div className="mt-4 overflow-x-auto rounded-lg">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="text-xs text-[#7e887f]">
                    <tr className="border-b border-[#252b26]">
                      <th className="px-3 py-3">Date</th>
                      <th className="px-3 py-3">Product</th>
                      <th className="px-3 py-3">Customer</th>
                      <th className="px-3 py-3">Cost</th>
                      <th className="px-3 py-3">Sale</th>
                      <th className="px-3 py-3">Profit</th>
                      <th className="px-3 py-3">Payment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sales.map((sale) => {
                      const product = products.find((item) => item.id === sale.product_id);
                      const cost = numberValue(product?.total_cost);
                      const profit = numberValue(sale.selling_price) - cost;
                      return (
                        <tr key={sale.id} className="border-b border-[#252b26]">
                          <td className="px-3 py-3">{sale.sale_date}</td>
                          <td className="px-3 py-3">{product?.name ?? "Product unavailable"}</td>
                          <td className="px-3 py-3">{sale.customer}</td>
                          <td className="px-3 py-3">{money(cost)}</td>
                          <td className="px-3 py-3">{money(sale.selling_price)}</td>
                          <td className={`px-3 py-3 font-medium ${profit >= 0 ? "text-[#8bd4a8]" : "text-[#e5a0a0]"}`}>
                            {money(profit)}
                          </td>
                          <td className="px-3 py-3">{sale.payment_status}</td>
                        </tr>
                      );
                    })}
                    {sales.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-sm text-[#788279]">
                          No jewellery sales recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </section>
        )}
      </main>
    </AppLayout>
  );
}
