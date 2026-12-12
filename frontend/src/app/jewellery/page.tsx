"use client";

import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";

type PurchaseType = "Diamond" | "Gold" | "Labour";
type PaymentStatus = "Pending" | "Partially Paid" | "Paid";
type Purchase = {
  id: number;
  type: PurchaseType;
  date: string;
  dueDate?: string;
  supplier: string;
  pieces?: number;
  carats?: number;
  diamondQuality?: string;
  goldWeight?: number;
  goldQuality?: string;
  weight?: number;
  quality?: string;
  rate: number;
  total: number;
  labourParty?: string;
};
type Product = {
  id: number;
  name: string;
  description: string;
  date: string;
  diamondPurchaseId: number | null;
  diamondCarats: number;
  goldPurchaseId: number | null;
  goldWeight: number;
  labourPurchaseId: number | null;
  labourWeight: number;
  additionalCharges: number;
  diamondCost: number;
  goldCost: number;
  labourCost: number;
  totalCost: number;
  sold: boolean;
};
type Sale = {
  id: number;
  productId: number;
  customer: string;
  sellingPrice: number;
  saleDate: string;
  dueDate?: string;
  paymentStatus: PaymentStatus;
};
type StoredData = { purchases: Purchase[]; products: Product[]; sales: Sale[] };

const STORAGE_KEY = "bizflow.jewellery.v1";
const inputClass = "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";
const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const buttonClass = "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#318c5b] disabled:cursor-not-allowed disabled:opacity-50";
const mutedLabel = "block text-xs text-[#aab3aa]";
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0);
const numberValue = (value: string) => Number(value || 0);

export default function JewelleryPage() {
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<"purchases" | "production" | "sales">("purchases");
  const [purchaseType, setPurchaseType] = useState<PurchaseType>("Diamond");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [purchaseDueDate, setPurchaseDueDate] = useState("");
  const [supplier, setSupplier] = useState("");
  const [pieces, setPieces] = useState("");
  const [carats, setCarats] = useState("");
  const [diamondQuality, setDiamondQuality] = useState("");
  const [goldWeight, setGoldWeight] = useState("");
  const [goldQuality, setGoldQuality] = useState("");
  const [goldRate, setGoldRate] = useState("");
  const [labourParty, setLabourParty] = useState("");
  const [labourWeight, setLabourWeight] = useState("");
  const [labourQuality, setLabourQuality] = useState("");
  const [labourRate, setLabourRate] = useState("");
  const [productName, setProductName] = useState("");
  const [productDescription, setProductDescription] = useState("");
  const [productionDate, setProductionDate] = useState("");
  const [diamondPurchaseId, setDiamondPurchaseId] = useState("");
  const [diamondUsed, setDiamondUsed] = useState("");
  const [goldPurchaseId, setGoldPurchaseId] = useState("");
  const [goldUsed, setGoldUsed] = useState("");
  const [labourPurchaseId, setLabourPurchaseId] = useState("");
  const [labourUsed, setLabourUsed] = useState("");
  const [additionalCharges, setAdditionalCharges] = useState("");
  const [saleProductId, setSaleProductId] = useState("");
  const [customer, setCustomer] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [saleDate, setSaleDate] = useState("");
  const [saleDueDate, setSaleDueDate] = useState("");
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("Pending");

  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    setPurchaseDate(today);
    setProductionDate(today);
    setSaleDate(today);
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<StoredData>;
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        if (Array.isArray(parsed.products)) setProducts(parsed.products);
        if (Array.isArray(parsed.sales)) setSales(parsed.sales);
      }
    } catch {
      setMessage("Could not load jewellery records from this browser.");
    } finally {
      setStorageReady(true);
    }
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ purchases, products, sales }));
    } catch {
      setMessage("Could not save jewellery records. Browser storage may be unavailable or full.");
    }
  }, [purchases, products, sales, storageReady]);

  const diamondPurchases = purchases.filter((item) => item.type === "Diamond");
  const goldPurchases = purchases.filter((item) => item.type === "Gold");
  const labourPurchases = purchases.filter((item) => item.type === "Labour");
  const availableProducts = products.filter((product) => !product.sold);
  const selectedDiamond = diamondPurchases.find((item) => item.id === Number(diamondPurchaseId));
  const selectedGold = goldPurchases.find((item) => item.id === Number(goldPurchaseId));
  const selectedLabour = labourPurchases.find((item) => item.id === Number(labourPurchaseId));
  const diamondCostPreview = selectedDiamond && selectedDiamond.carats ? numberValue(diamondUsed) * selectedDiamond.total / selectedDiamond.carats : 0;
  const goldCostPreview = selectedGold && selectedGold.goldWeight ? numberValue(goldUsed) * selectedGold.total / selectedGold.goldWeight : 0;
  const labourCostPreview = selectedLabour && selectedLabour.weight ? numberValue(labourUsed) * selectedLabour.total / selectedLabour.weight : 0;
  const totalCostPreview = diamondCostPreview + goldCostPreview + labourCostPreview + numberValue(additionalCharges);
  const selectedSaleProduct = products.find((product) => product.id === Number(saleProductId));
  const summary = useMemo(() => ({
    purchaseValue: purchases.reduce((sum, item) => sum + item.total, 0),
    productionCost: products.reduce((sum, item) => sum + item.totalCost, 0),
    salesValue: sales.reduce((sum, item) => sum + item.sellingPrice, 0),
    profit: sales.reduce((sum, sale) => sum + sale.sellingPrice - (products.find((product) => product.id === sale.productId)?.totalCost ?? 0), 0),
  }), [purchases, products, sales]);

  function addPurchase(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supplier.trim() || !purchaseDate) { setMessage("Enter the supplier and purchase date."); return; }
    let purchase: Purchase;
    if (purchaseType === "Diamond") {
      const count = numberValue(pieces); const weight = numberValue(carats); const rate = numberValue(goldRate);
      if (!Number.isInteger(count) || count <= 0 || weight <= 0 || rate <= 0 || !diamondQuality.trim()) { setMessage("Enter valid diamond pieces, carats, quality and rate."); return; }
      purchase = { id: Date.now(), type: "Diamond", date: purchaseDate, ...(purchaseDueDate ? { dueDate: purchaseDueDate } : {}), supplier: supplier.trim(), pieces: count, carats: weight, diamondQuality: diamondQuality.trim(), rate, total: weight * rate };
    } else if (purchaseType === "Gold") {
      const weight = numberValue(goldWeight); const rate = numberValue(goldRate);
      if (weight <= 0 || rate <= 0 || !goldQuality.trim()) { setMessage("Enter valid gold weight, quality and rate."); return; }
      purchase = { id: Date.now(), type: "Gold", date: purchaseDate, ...(purchaseDueDate ? { dueDate: purchaseDueDate } : {}), supplier: supplier.trim(), goldWeight: weight, goldQuality: goldQuality.trim(), rate, total: weight * rate };
    } else {
      const weight = numberValue(labourWeight); const rate = numberValue(labourRate);
      if (weight <= 0 || rate <= 0 || !labourParty.trim() || !labourQuality.trim()) { setMessage("Enter labour party, weight, quality and charges per weight unit."); return; }
      purchase = { id: Date.now(), type: "Labour", date: purchaseDate, ...(purchaseDueDate ? { dueDate: purchaseDueDate } : {}), supplier: supplier.trim(), labourParty: labourParty.trim(), weight, quality: labourQuality.trim(), rate, total: weight * rate };
    }
    setPurchases((current) => [purchase, ...current]);
    setSupplier(""); setPieces(""); setCarats(""); setDiamondQuality(""); setGoldWeight(""); setGoldQuality(""); setGoldRate(""); setLabourParty(""); setLabourWeight(""); setLabourQuality(""); setLabourRate("");
    setMessage(`${purchaseType} purchase recorded.`);
  }

  function createProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const dUsed = numberValue(diamondUsed); const gUsed = numberValue(goldUsed); const lUsed = numberValue(labourUsed); const extras = numberValue(additionalCharges);
    if (!productName.trim() || !productionDate || extras < 0) { setMessage("Enter a product name, production date and valid additional charges."); return; }
    if (diamondPurchaseId && (!selectedDiamond || dUsed <= 0 || dUsed + products.reduce((t, p) => t + (p.diamondPurchaseId === selectedDiamond.id ? p.diamondCarats : 0), 0) > (selectedDiamond.carats ?? 0) + 1e-9)) { setMessage("Check the selected diamond purchase and carats used."); return; }
    if (goldPurchaseId && (!selectedGold || gUsed <= 0 || gUsed + products.reduce((t, p) => t + (p.goldPurchaseId === selectedGold.id ? p.goldWeight : 0), 0) > (selectedGold.goldWeight ?? 0) + 1e-9)) { setMessage("Check the selected gold purchase and weight used."); return; }
    if (labourPurchaseId && (!selectedLabour || lUsed <= 0 || lUsed + products.reduce((t, p) => t + (p.labourPurchaseId === selectedLabour.id ? p.labourWeight : 0), 0) > (selectedLabour.weight ?? 0) + 1e-9)) { setMessage("Check the selected labour record and weight used."); return; }
    if (!diamondPurchaseId && !goldPurchaseId && !labourPurchaseId) { setMessage("Link at least one diamond, gold or labour purchase to this product."); return; }
    const product: Product = {
      id: Date.now(), name: productName.trim(), description: productDescription.trim(), date: productionDate,
      diamondPurchaseId: diamondPurchaseId ? Number(diamondPurchaseId) : null, diamondCarats: dUsed,
      goldPurchaseId: goldPurchaseId ? Number(goldPurchaseId) : null, goldWeight: gUsed,
      labourPurchaseId: labourPurchaseId ? Number(labourPurchaseId) : null, labourWeight: lUsed,
      additionalCharges: extras, diamondCost: diamondCostPreview, goldCost: goldCostPreview, labourCost: labourCostPreview,
      totalCost: totalCostPreview, sold: false,
    };
    setProducts((current) => [product, ...current]);
    setProductName(""); setProductDescription(""); setDiamondPurchaseId(""); setDiamondUsed(""); setGoldPurchaseId(""); setGoldUsed(""); setLabourPurchaseId(""); setLabourUsed(""); setAdditionalCharges("");
    setMessage("Jewellery product and manufacturing cost sheet created.");
  }

  function recordSale(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const price = numberValue(sellingPrice);
    if (!selectedSaleProduct || !customer.trim() || !saleDate || price <= 0) { setMessage("Select an unsold product and enter customer, sale date and valid selling price."); return; }
    const sale: Sale = { id: Date.now(), productId: selectedSaleProduct.id, customer: customer.trim(), sellingPrice: price, saleDate, dueDate: saleDueDate || undefined, paymentStatus };
    setSales((current) => [sale, ...current]);
    setProducts((current) => current.map((product) => product.id === selectedSaleProduct.id ? { ...product, sold: true } : product));
    setSaleProductId(""); setCustomer(""); setSellingPrice(""); setPaymentStatus("Pending");
    setMessage("Jewellery sale recorded and linked to its production cost.");
  }

  const tabs = [{ id: "purchases", label: "Purchases" }, { id: "production", label: "Product Costing" }, { id: "sales", label: "Sales" }] as const;

  return <AppLayout>
    <main className="mx-auto max-w-[1600px] space-y-6 p-7">
      {!storageReady && <p className="text-xs text-[#8e988f]">Loading jewellery records...</p>}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-sm text-[#8e988f]">Business / Jewellery</p><h1 className="mt-1 text-2xl font-semibold">Jewellery Management</h1><p className="mt-1 text-sm text-[#788279]">Manage material purchases, manufacturing costs and finished-product sales.</p></div>
        <span className="rounded-lg border border-[#303831] px-3 py-2 text-xs text-[#8e988f]">Phase 2 prototype</span>
      </div>
      {message && <div className="flex items-center justify-between rounded-lg border border-[#303831] bg-[#151a16] px-4 py-3 text-sm text-[#8bd4a8]"><span>{message}</span><button onClick={() => setMessage("")} aria-label="Dismiss message">×</button></div>}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[["Material Purchases", money(summary.purchaseValue)], ["Production Cost", money(summary.productionCost)], ["Jewellery Sales", money(summary.salesValue)], ["Sales Profit", money(summary.profit)]].map(([label, value]) => <div className={cardClass} key={label}><p className="text-xs text-[#939d94]">{label}</p><p className="mt-3 text-xl font-semibold tabular-nums">{value}</p></div>)}
      </section>
      <div className="flex flex-wrap gap-2 border-b border-[#252b26] pb-3">{tabs.map((item) => <button key={item.id} onClick={() => setTab(item.id)} className={`rounded-lg px-4 py-2 text-sm ${tab === item.id ? "bg-[#193b29] text-[#55d18f]" : "text-[#9ca59d] hover:bg-[#1a201b]"}`}>{item.label}</button>)}</div>

      {tab === "purchases" && <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <form onSubmit={addPurchase} className={cardClass}>
          <h2 className="text-base font-semibold">Record Material Purchase</h2>
          <label className={`${mutedLabel} mt-4`}>Purchase Type<select className={inputClass} value={purchaseType} onChange={(e) => setPurchaseType(e.target.value as PurchaseType)}><option>Diamond</option><option>Gold</option><option>Labour</option></select></label>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className={mutedLabel}>Purchase Date<input className={inputClass} type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} required /></label><label className={mutedLabel}>Due Date (optional)<input className={inputClass} type="date" value={purchaseDueDate} min={purchaseDate || undefined} onChange={(e) => setPurchaseDueDate(e.target.value)} /></label>
            <label className={mutedLabel}>Supplier<input className={inputClass} value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Supplier name" required /></label>
            {purchaseType === "Diamond" && <>
              <label className={mutedLabel}>Number of Pieces<input className={inputClass} type="number" min="1" step="1" value={pieces} onChange={(e) => setPieces(e.target.value)} required /></label>
              <label className={mutedLabel}>Carats<input className={inputClass} type="number" min="0.001" step="0.001" value={carats} onChange={(e) => setCarats(e.target.value)} required /></label>
              <label className={mutedLabel}>Quality<input className={inputClass} value={diamondQuality} onChange={(e) => setDiamondQuality(e.target.value)} placeholder="e.g. VS / VVS" required /></label>
              <label className={mutedLabel}>Rate (₹ / carat)<input className={inputClass} type="number" min="0.01" step="0.01" value={goldRate} onChange={(e) => setGoldRate(e.target.value)} required /></label>
              <div className="sm:col-span-2 rounded-lg bg-[#0d100e] p-3"><p className="text-xs text-[#8e988f]">Total diamond value</p><p className="mt-1 font-semibold">{money(numberValue(carats) * numberValue(goldRate))}</p></div>
            </>}
            {purchaseType === "Gold" && <>
              <label className={mutedLabel}>Gold Weight (grams)<input className={inputClass} type="number" min="0.001" step="0.001" value={goldWeight} onChange={(e) => setGoldWeight(e.target.value)} required /></label>
              <label className={mutedLabel}>Gold Quality<input className={inputClass} value={goldQuality} onChange={(e) => setGoldQuality(e.target.value)} placeholder="e.g. 18K / 22K" required /></label>
              <label className={mutedLabel}>Rate (₹ / gram)<input className={inputClass} type="number" min="0.01" step="0.01" value={goldRate} onChange={(e) => setGoldRate(e.target.value)} required /></label>
              <div className="rounded-lg bg-[#0d100e] p-3"><p className="text-xs text-[#8e988f]">Total gold value</p><p className="mt-1 font-semibold">{money(numberValue(goldWeight) * numberValue(goldRate))}</p></div>
            </>}
            {purchaseType === "Labour" && <>
              <label className={mutedLabel}>Labour Party<input className={inputClass} value={labourParty} onChange={(e) => setLabourParty(e.target.value)} placeholder="Labour party name" required /></label>
              <label className={mutedLabel}>Weight<input className={inputClass} type="number" min="0.001" step="0.001" value={labourWeight} onChange={(e) => setLabourWeight(e.target.value)} required /></label>
              <label className={mutedLabel}>Quality<input className={inputClass} value={labourQuality} onChange={(e) => setLabourQuality(e.target.value)} placeholder="Work / quality details" required /></label>
              <label className={mutedLabel}>Labour Charges (₹ / weight unit)<input className={inputClass} type="number" min="0.01" step="0.01" value={labourRate} onChange={(e) => setLabourRate(e.target.value)} required /></label>
              <div className="sm:col-span-2 rounded-lg bg-[#0d100e] p-3"><p className="text-xs text-[#8e988f]">Total labour amount</p><p className="mt-1 font-semibold">{money(numberValue(labourWeight) * numberValue(labourRate))}</p></div>
            </>}
          </div>
          <button className={`${buttonClass} mt-5 w-full`} type="submit">Save {purchaseType} Purchase</button>
        </form>
        <section className={cardClass}><div className="flex items-center justify-between gap-3"><div><h2 className="text-base font-semibold">Purchase Register</h2><p className="mt-1 text-xs text-[#7e887f]">Diamond, gold and labour material records.</p></div><span className="text-xs text-[#8e988f]">{purchases.length} records</span></div>
          <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="text-xs text-[#7e887f]"><tr className="border-b border-[#252b26]"><th className="px-3 py-3">Type</th><th className="px-3 py-3">Date</th><th className="px-3 py-3">Supplier / Party</th><th className="px-3 py-3">Quantity</th><th className="px-3 py-3">Total</th></tr></thead><tbody>{purchases.map((item) => <tr key={item.id} className="border-b border-[#252b26]"><td className="px-3 py-3">{item.type}</td><td className="px-3 py-3">{item.date}</td><td className="px-3 py-3">{item.type === "Labour" ? item.labourParty : item.supplier}</td><td className="px-3 py-3">{item.type === "Diamond" ? `${item.pieces} pcs · ${item.carats} ct` : item.type === "Gold" ? `${item.goldWeight} g · ${item.goldQuality}` : `${item.weight} · ${item.quality}`}</td><td className="px-3 py-3 font-medium">{money(item.total)}</td></tr>)}{purchases.length === 0 && <tr><td colSpan={5} className="py-10 text-center text-sm text-[#788279]">No purchases recorded yet.</td></tr>}</tbody></table></div>
        </section>
      </section>}

      {tab === "production" && <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <form onSubmit={createProduct} className={cardClass}><h2 className="text-base font-semibold">Create Jewellery Cost Sheet</h2><p className="mt-1 text-xs text-[#7e887f]">Link source purchases and enter the quantity consumed by this product.</p>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"><label className={mutedLabel}>Product Name<input className={inputClass} value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="e.g. Diamond ring" required /></label><label className={mutedLabel}>Production Date<input className={inputClass} type="date" value={productionDate} onChange={(e) => setProductionDate(e.target.value)} required /></label><label className={`${mutedLabel} sm:col-span-2`}>Product Details<input className={inputClass} value={productDescription} onChange={(e) => setProductDescription(e.target.value)} placeholder="Design, model or other details" /></label></div>
          <div className="mt-5 space-y-4 border-t border-[#252b26] pt-5"><h3 className="text-sm font-semibold">Diamond Cost</h3><label className={mutedLabel}>Diamond Purchase<select className={inputClass} value={diamondPurchaseId} onChange={(e) => setDiamondPurchaseId(e.target.value)}><option value="">No diamond used</option>{diamondPurchases.map((item) => <option key={item.id} value={item.id}>{item.supplier} · {item.diamondQuality} · {item.carats} ct · {money(item.total)}</option>)}</select></label>{diamondPurchaseId && <label className={mutedLabel}>Carats Used<input className={inputClass} type="number" min="0.001" step="0.001" max={selectedDiamond?.carats} value={diamondUsed} onChange={(e) => setDiamondUsed(e.target.value)} /></label>}<div className="text-sm text-[#aab3aa]">Diamond cost: <strong className="text-white">{money(diamondCostPreview)}</strong></div></div>
          <div className="mt-5 space-y-4 border-t border-[#252b26] pt-5"><h3 className="text-sm font-semibold">Gold Cost</h3><label className={mutedLabel}>Gold Purchase<select className={inputClass} value={goldPurchaseId} onChange={(e) => setGoldPurchaseId(e.target.value)}><option value="">No gold used</option>{goldPurchases.map((item) => <option key={item.id} value={item.id}>{item.supplier} · {item.goldQuality} · {item.goldWeight} g · {money(item.total)}</option>)}</select></label>{goldPurchaseId && <label className={mutedLabel}>Gold Weight Used (grams)<input className={inputClass} type="number" min="0.001" step="0.001" max={selectedGold?.goldWeight} value={goldUsed} onChange={(e) => setGoldUsed(e.target.value)} /></label>}<div className="text-sm text-[#aab3aa]">Gold cost: <strong className="text-white">{money(goldCostPreview)}</strong></div></div>
          <div className="mt-5 space-y-4 border-t border-[#252b26] pt-5"><h3 className="text-sm font-semibold">Labour Cost</h3><label className={mutedLabel}>Labour Record<select className={inputClass} value={labourPurchaseId} onChange={(e) => setLabourPurchaseId(e.target.value)}><option value="">No labour record</option>{labourPurchases.map((item) => <option key={item.id} value={item.id}>{item.labourParty} · {item.weight} · {money(item.total)}</option>)}</select></label>{labourPurchaseId && <label className={mutedLabel}>Weight Used<input className={inputClass} type="number" min="0.001" step="0.001" max={selectedLabour?.weight} value={labourUsed} onChange={(e) => setLabourUsed(e.target.value)} /></label>}<div className="text-sm text-[#aab3aa]">Labour cost: <strong className="text-white">{money(labourCostPreview)}</strong></div></div>
          <label className={`${mutedLabel} mt-5`}>Additional Charges (₹)<input className={inputClass} type="number" min="0" step="0.01" value={additionalCharges} onChange={(e) => setAdditionalCharges(e.target.value)} placeholder="Making extras, setting, etc." /></label>
          <div className="mt-5 rounded-lg border border-[#31523c] bg-[#102017] p-4"><p className="text-xs text-[#8e988f]">Total Manufacturing Cost</p><p className="mt-1 text-2xl font-semibold text-[#8bd4a8]">{money(totalCostPreview)}</p><p className="mt-2 text-xs text-[#8e988f]">Diamond + Gold + Labour + Additional charges</p></div>
          <button className={`${buttonClass} mt-5 w-full`} type="submit">Save Product Cost Sheet</button>
        </form>
        <section className={cardClass}><h2 className="text-base font-semibold">Jewellery Products</h2><p className="mt-1 text-xs text-[#7e887f]">Manufacturing costs linked to their source purchases.</p><div className="mt-4 space-y-3">{products.map((product) => <div key={product.id} className="rounded-lg border border-[#252b26] bg-[#0d100e] p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{product.name}</p><p className="mt-1 text-xs text-[#788279]">{product.date} · {product.description || "No additional details"}</p></div><span className={`rounded-md px-2 py-1 text-xs ${product.sold ? "bg-[#292d28] text-[#aab3aa]" : "bg-[#193b29] text-[#8bd4a8]"}`}>{product.sold ? "Sold" : "Available"}</span></div><div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4"><div><p className="text-[#788279]">Diamond</p><p className="mt-1">{money(product.diamondCost)}</p></div><div><p className="text-[#788279]">Gold</p><p className="mt-1">{money(product.goldCost)}</p></div><div><p className="text-[#788279]">Labour</p><p className="mt-1">{money(product.labourCost)}</p></div><div><p className="text-[#788279]">Additional</p><p className="mt-1">{money(product.additionalCharges)}</p></div></div><div className="mt-3 border-t border-[#252b26] pt-3 text-sm">Total manufacturing cost: <strong className="text-[#8bd4a8]">{money(product.totalCost)}</strong></div></div>)}{products.length === 0 && <p className="py-10 text-center text-sm text-[#788279]">No jewellery products created yet.</p>}</div></section>
      </section>}

      {tab === "sales" && <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <form onSubmit={recordSale} className={cardClass}><h2 className="text-base font-semibold">Record Jewellery Sale</h2><label className={`${mutedLabel} mt-4`}>Finished Product<select className={inputClass} value={saleProductId} onChange={(e) => setSaleProductId(e.target.value)} required><option value="">Select an available product</option>{availableProducts.map((product) => <option key={product.id} value={product.id}>{product.name} · Cost {money(product.totalCost)}</option>)}</select></label><label className={`${mutedLabel} mt-4`}>Customer<input className={inputClass} value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Customer name" required /></label><div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"><label className={mutedLabel}>Selling Price (₹)<input className={inputClass} type="number" min="0.01" step="0.01" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} required /></label><label className={mutedLabel}>Sale Date<input className={inputClass} type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} required /></label><label className={mutedLabel}>Due Date (optional)<input className={inputClass} type="date" value={saleDueDate} min={saleDate || undefined} onChange={(e) => setSaleDueDate(e.target.value)} /></label><label className={`${mutedLabel} sm:col-span-2`}>Payment Status<select className={inputClass} value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}><option>Pending</option><option>Partially Paid</option><option>Paid</option></select></label></div>{selectedSaleProduct && <div className="mt-5 rounded-lg border border-[#31523c] bg-[#102017] p-4"><div className="flex justify-between text-sm"><span className="text-[#aab3aa]">Production cost</span><strong>{money(selectedSaleProduct.totalCost)}</strong></div><div className="mt-2 flex justify-between text-sm"><span className="text-[#aab3aa]">Estimated profit</span><strong className={numberValue(sellingPrice) - selectedSaleProduct.totalCost >= 0 ? "text-[#8bd4a8]" : "text-[#e5a0a0]"}>{money(numberValue(sellingPrice) - selectedSaleProduct.totalCost)}</strong></div></div>}<button className={`${buttonClass} mt-5 w-full`} type="submit" disabled={!availableProducts.length}>Save Jewellery Sale</button></form>
        <section className={cardClass}><h2 className="text-base font-semibold">Jewellery Sales Register</h2><p className="mt-1 text-xs text-[#7e887f]">Each sale is linked to its product and manufacturing cost.</p><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="text-xs text-[#7e887f]"><tr className="border-b border-[#252b26]"><th className="px-3 py-3">Date</th><th className="px-3 py-3">Product</th><th className="px-3 py-3">Customer</th><th className="px-3 py-3">Cost</th><th className="px-3 py-3">Sale</th><th className="px-3 py-3">Profit</th><th className="px-3 py-3">Payment</th></tr></thead><tbody>{sales.map((sale) => { const product = products.find((item) => item.id === sale.productId); const cost = product?.totalCost ?? 0; return <tr key={sale.id} className="border-b border-[#252b26]"><td className="px-3 py-3">{sale.saleDate}</td><td className="px-3 py-3">{product?.name ?? "Product unavailable"}</td><td className="px-3 py-3">{sale.customer}</td><td className="px-3 py-3">{money(cost)}</td><td className="px-3 py-3">{money(sale.sellingPrice)}</td><td className={`px-3 py-3 font-medium ${sale.sellingPrice - cost >= 0 ? "text-[#8bd4a8]" : "text-[#e5a0a0]"}`}>{money(sale.sellingPrice - cost)}</td><td className="px-3 py-3">{sale.paymentStatus}</td></tr>; })}{sales.length === 0 && <tr><td colSpan={7} className="py-10 text-center text-sm text-[#788279]">No jewellery sales recorded yet.</td></tr>}</tbody></table></div></section>
      </section>}
      <p className="text-xs text-[#687169]">Jewellery purchase, costing and sale records are stored in this browser for the Phase 2 prototype. Inventory allocation, accounting entries and multi-device sync are deferred to later phases.</p>
    </main>
  </AppLayout>;
}
