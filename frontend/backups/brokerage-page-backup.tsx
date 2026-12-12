"use client";
import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/AppLayout";
type PaymentStatus = "Pending" | "Partially Paid" | "Paid";
type DealStatus = "Pending" | "Completed" | "Cancelled";
type BrokerageType = "percentage" | "fixed";
type BrokerageDeal = {
    id: number;
    reference: string;
    buyer: string;
    seller: string;
    quality: string;
    sieve: string;
    pieces: number;
    carats: number;
    rate: number;
    dealValue: number;
    brokerageType: BrokerageType;
    brokerageRate: number;
    brokerageEarned: number;
    dealDate: string;
    paymentTerms: string;
    dueDate: string;
    notes: string;
    dealStatus: DealStatus;
    buyerPaymentStatus: PaymentStatus;
    sellerPaymentStatus: PaymentStatus;
    brokerageReceived: number;
};
type Receipt = {
    id: number;
    date: string;
    amount: number;
    note: string;
};
type StoredData = {
    deals: BrokerageDeal[];
    receipts: Record<number, Receipt[]>;
};
const STORAGE_KEY = "bizflow.brokerage.v1";
const money = (value: number) => new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
}).format(Number.isFinite(value) ? value : 0);
const inputClass = "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";
const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const buttonClass = "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#318c5b] disabled:cursor-not-allowed disabled:opacity-50";
const mutedLabel = "block text-xs text-[#aab3aa]";
function statusForReceipt(received: number, earned: number): PaymentStatus {
    if (received <= 0)
        return "Pending";
    if (received + 0.005 >= earned)
        return "Paid";
    return "Partially Paid";
}
export default function BrokeragePage() {
    const [deals, setDeals] = useState<BrokerageDeal[]>([]);
    const [receipts, setReceipts] = useState<Record<number, Receipt[]>>({});
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [storageReady, setStorageReady] = useState(false);
    const [message, setMessage] = useState("");
    const [reference, setReference] = useState("");
    const [buyer, setBuyer] = useState("");
    const [seller, setSeller] = useState("");
    const [quality, setQuality] = useState("");
    const [sieve, setSieve] = useState("");
    const [pieces, setPieces] = useState("");
    const [carats, setCarats] = useState("");
    const [rate, setRate] = useState("");
    const [brokerageType, setBrokerageType] = useState<BrokerageType>("percentage");
    const [brokerageRate, setBrokerageRate] = useState("1");
    const [dealDate, setDealDate] = useState("");    const [paymentTerms, setPaymentTerms] = useState("");
    const [dueDate, setDueDate] = useState("");
    const [notes, setNotes] = useState("");
    const [dealStatus, setDealStatus] = useState<DealStatus>("Pending");
    const [buyerPaymentStatus, setBuyerPaymentStatus] = useState<PaymentStatus>("Pending");
    const [sellerPaymentStatus, setSellerPaymentStatus] = useState<PaymentStatus>("Pending");
    const [receiptAmount, setReceiptAmount] = useState("");
    const [receiptNote, setReceiptNote] = useState("");
    useEffect(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved) {
                const parsed = JSON.parse(saved) as Partial<StoredData>;
                if (Array.isArray(parsed.deals)) {
                    setDeals(parsed.deals);
                    setReceipts(parsed.receipts && typeof parsed.receipts === "object"
                        ? parsed.receipts
                        : {});
                }
                useEffect(() => {
  setDealDate(new Date().toISOString().slice(0, 10));
}, []);
                else {
                    setMessage("Saved brokerage data has an unexpected format. Existing data was left untouched.");
                }
            }
        }
        catch {
            setMessage("Could not load brokerage data from this browser.");
        }
        finally {
            setStorageReady(true);
        }
    }, []);
    useEffect(() => {
        if (!storageReady)
            return;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ deals, receipts }));
        }
        catch {
            setMessage("Could not save brokerage data. Browser storage may be unavailable or full.");
        }
    }, [deals, receipts, storageReady]);
    const selectedDeal = deals.find((deal) => deal.id === selectedId) ?? null;
    const previewDealValue = Number(carats) * Number(rate);
    const previewBrokerage = brokerageType === "percentage"
        ? (previewDealValue * Number(brokerageRate)) / 100
        : Number(brokerageRate);
    const totals = useMemo(() => deals.reduce((result, deal) => ({
        dealValue: result.dealValue + deal.dealValue,
        earned: result.earned + deal.brokerageEarned,
        received: result.received + deal.brokerageReceived,
        outstanding: result.outstanding +
            Math.max(0, deal.brokerageEarned - deal.brokerageReceived),
    }), { dealValue: 0, earned: 0, received: 0, outstanding: 0 }), [deals]);
    function createDeal(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const pieceCount = Number(pieces);
        const caratWeight = Number(carats);
        const dealRate = Number(rate);
        const brokerageValue = Number(brokerageRate);
        const value = caratWeight * dealRate;
        const earned = brokerageType === "percentage"
            ? (value * brokerageValue) / 100
            : brokerageValue;
        if (!reference.trim() ||
            !buyer.trim() ||
            !seller.trim() ||
            !quality.trim() ||
            !sieve.trim() ||
            !Number.isInteger(pieceCount) ||
            pieceCount <= 0 ||
            !Number.isFinite(caratWeight) ||
            caratWeight <= 0 ||
            !Number.isFinite(dealRate) ||
            dealRate <= 0 ||
            !Number.isFinite(brokerageValue) ||
            brokerageValue <= 0 ||
            !Number.isFinite(earned) ||
            earned <= 0 ||
            !dealDate) {
            setMessage("Complete the required fields with valid positive values.");
            return;
        }
        if (deals.some((deal) => deal.reference.toLowerCase() === reference.trim().toLowerCase())) {
            setMessage("This deal reference already exists.");
            return;
        }
        const deal: BrokerageDeal = {
            id: Date.now(),
            reference: reference.trim(),
            buyer: buyer.trim(),
            seller: seller.trim(),
            quality: quality.trim(),
            sieve: sieve.trim(),
            pieces: pieceCount,
            carats: caratWeight,
            rate: dealRate,
            dealValue: value,
            brokerageType,
            brokerageRate: brokerageValue,
            brokerageEarned: earned,
            dealDate,
            paymentTerms: paymentTerms.trim(),
            dueDate,
            notes: notes.trim(),
            dealStatus,
            buyerPaymentStatus,
            sellerPaymentStatus,
            brokerageReceived: 0,
        };
        setDeals((current) => [deal, ...current]);
        setSelectedId(deal.id);
        setReference("");
        setBuyer("");
        setSeller("");
        setQuality("");
        setSieve("");
        setPieces("");
        setCarats("");
        setRate("");
        setBrokerageRate(brokerageType === "percentage" ? "1" : "");
        setPaymentTerms("");
        setDueDate("");
        setNotes("");
        setDealStatus("Pending");
        setBuyerPaymentStatus("Pending");
        setSellerPaymentStatus("Pending");
        setMessage("Brokerage deal created.");
    }
    function recordReceipt(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!selectedDeal)
            return;
        const amount = Number(receiptAmount);
        const outstanding = Math.max(0, selectedDeal.brokerageEarned - selectedDeal.brokerageReceived);
        if (receiptAmount.trim() === "" ||
            !Number.isFinite(amount) ||
            amount <= 0 ||
            amount > outstanding + 0.005) {
            setMessage(`Enter an amount greater than zero and no more than ${money(outstanding)}.`);
            return;
        }
        const receipt: Receipt = {
            id: Date.now(),
            date: new Date().toISOString().slice(0, 10),
            amount,
            note: receiptNote.trim(),
        };
        setReceipts((current) => ({
            ...current,
            [selectedDeal.id]: [...(current[selectedDeal.id] ?? []), receipt],
        }));
        setDeals((current) => current.map((deal) => deal.id === selectedDeal.id
            ? {
                ...deal,
                brokerageReceived: Math.min(deal.brokerageEarned, deal.brokerageReceived + amount),
            }
            : deal));
        setReceiptAmount("");
        setReceiptNote("");
        setMessage("Brokerage receipt recorded.");
    }
    function updateDealStatus<K extends "dealStatus" | "buyerPaymentStatus" | "sellerPaymentStatus">(field: K, value: BrokerageDeal[K]) {
        if (!selectedDeal)
            return;
        setDeals((current) => current.map((deal) => deal.id === selectedDeal.id ? { ...deal, [field]: value } : deal));
    }
    return (<AppLayout>
      <main className="mx-auto max-w-[1600px] space-y-6 p-7">
        {!storageReady && (<p className="text-xs text-[#8e988f]">Loading brokerage records...</p>)}

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-[#8e988f]">Business / Brokerage</p>
            <h1 className="mt-1 text-2xl font-semibold">Brokerage Management</h1>
            <p className="mt-1 text-sm text-[#788279]">
              Track buyer-seller deals and brokerage earnings independently.
            </p>
          </div>
          <span className="rounded-lg border border-[#303831] px-3 py-2 text-xs text-[#8e988f]">
            Frontend prototype
          </span>
        </div>

        {message && (<div className="flex items-center justify-between rounded-lg border border-[#303831] bg-[#151a16] px-4 py-3 text-sm text-[#8bd4a8]">
            <span>{message}</span>
            <button onClick={() => setMessage("")} aria-label="Dismiss message">×</button>
          </div>)}

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["Total Deal Value", money(totals.dealValue)],
            ["Brokerage Earned", money(totals.earned)],
            ["Brokerage Received", money(totals.received)],
            ["Outstanding Brokerage", money(totals.outstanding)],
        ].map(([label, value]) => (<div className={cardClass} key={label}>
              <p className="text-xs text-[#939d94]">{label}</p>
              <p className="mt-3 text-xl font-semibold tabular-nums">{value}</p>
            </div>))}
        </section>

        <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,0.85fr)]">
          <form onSubmit={createDeal} className={cardClass}>
            <h2 className="text-base font-semibold">Create Brokerage Deal</h2>
            <p className="mt-1 text-xs text-[#7e887f]">
              Enter the underlying diamond deal and the separate brokerage arrangement.
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className={mutedLabel}>
                Deal Reference *
                <input className={inputClass} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. BR-001" required/>
              </label>
              <label className={mutedLabel}>
                Deal Date *
                <input className={inputClass} type="date" value={dealDate} onChange={(e) => setDealDate(e.target.value)} required/>
              </label>
              <label className={mutedLabel}>
                Buyer *
                <input className={inputClass} value={buyer} onChange={(e) => setBuyer(e.target.value)} placeholder="Buyer name / business" required/>
              </label>
              <label className={mutedLabel}>
                Seller *
                <input className={inputClass} value={seller} onChange={(e) => setSeller(e.target.value)} placeholder="Seller name / business" required/>
              </label>
              <label className={mutedLabel}>
                Diamond Quality *
                <input className={inputClass} value={quality} onChange={(e) => setQuality(e.target.value)} placeholder="e.g. VVS / VS / SI" required/>
              </label>
              <label className={mutedLabel}>
                Size / Sieve *
                <input className={inputClass} value={sieve} onChange={(e) => setSieve(e.target.value)} placeholder="e.g. 1–2" required/>
              </label>
              <label className={mutedLabel}>
                Pieces *
                <input className={inputClass} type="number" min="1" step="1" value={pieces} onChange={(e) => setPieces(e.target.value)} required/>
              </label>
              <label className={mutedLabel}>
                Carats *
                <input className={inputClass} type="number" min="0.001" step="0.001" value={carats} onChange={(e) => setCarats(e.target.value)} required/>
              </label>
              <label className={mutedLabel}>
                Deal Rate (₹ / carat) *
                <input className={inputClass} type="number" min="0.01" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} required/>
              </label>
              <label className={mutedLabel}>
                Deal Value (calculated)
                <input className={inputClass} value={money(previewDealValue)} readOnly/>
              </label>
            </div>

            <div className="mt-6 border-t border-[#252b26] pt-5">
              <h3 className="text-sm font-semibold">Brokerage Earnings</h3>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className={mutedLabel}>
                  Brokerage Type
                  <select className={inputClass} value={brokerageType} onChange={(e) => setBrokerageType(e.target.value as BrokerageType)}>
                    <option value="percentage">Percentage of deal value</option>
                    <option value="fixed">Fixed amount</option>
                  </select>
                </label>
                <label className={mutedLabel}>
                  {brokerageType === "percentage" ? "Brokerage Percentage (%)" : "Fixed Brokerage (₹)"}
                  <input className={inputClass} type="number" min="0.001" step="0.001" value={brokerageRate} onChange={(e) => setBrokerageRate(e.target.value)} required/>
                </label>
                <label className={mutedLabel}>
                  Brokerage Earned (calculated)
                  <input className={inputClass} value={money(Number.isFinite(previewBrokerage) ? previewBrokerage : 0)} readOnly/>
                </label>
                <label className={mutedLabel}>
                  Payment Terms
                  <input className={inputClass} value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="e.g. Within 15 days"/>
                </label>
                <label className={mutedLabel}>
                  Due Date
                  <input className={inputClass} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)}/>
                </label>
                <label className={mutedLabel}>
                  Deal Completion Status
                  <select className={inputClass} value={dealStatus} onChange={(e) => setDealStatus(e.target.value as DealStatus)}>
                    <option>Pending</option>
                    <option>Completed</option>
                    <option>Cancelled</option>
                  </select>
                </label>
                <label className={mutedLabel}>
                  Buyer Payment Status
                  <select className={inputClass} value={buyerPaymentStatus} onChange={(e) => setBuyerPaymentStatus(e.target.value as PaymentStatus)}>
                    <option>Pending</option>
                    <option>Partially Paid</option>
                    <option>Paid</option>
                  </select>
                </label>
                <label className={mutedLabel}>
                  Seller Payment Status
                  <select className={inputClass} value={sellerPaymentStatus} onChange={(e) => setSellerPaymentStatus(e.target.value as PaymentStatus)}>
                    <option>Pending</option>
                    <option>Partially Paid</option>
                    <option>Paid</option>
                  </select>
                </label>
              </div>
              <label className={`${mutedLabel} mt-4`}>
                Notes
                <textarea className={inputClass} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Additional deal details..."/>
              </label>
            </div>

            <button className={`${buttonClass} mt-5 w-full`} type="submit">
              Create Brokerage Deal
            </button>
          </form>

          <div className="space-y-5">
            <section className={cardClass}>
              <h2 className="text-base font-semibold">Selected Deal</h2>
              {selectedDeal ? (<>
                  <p className="mt-1 text-xs text-[#7e887f]">{selectedDeal.reference} · {selectedDeal.buyer} ↔ {selectedDeal.seller}</p>
                  <div className="mt-4 grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-[#7e887f]">Deal value</p>
                      <p className="mt-1 font-semibold">{money(selectedDeal.dealValue)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-[#7e887f]">Brokerage earned</p>
                      <p className="mt-1 font-semibold">{money(selectedDeal.brokerageEarned)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-[#7e887f]">Received</p>
                      <p className="mt-1 font-semibold text-[#70d59a]">{money(selectedDeal.brokerageReceived)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-[#7e887f]">Outstanding</p>
                      <p className="mt-1 font-semibold text-[#e5c46c]">{money(Math.max(0, selectedDeal.brokerageEarned - selectedDeal.brokerageReceived))}</p>
                    </div>
                  </div>
                  <div className="mt-5 grid grid-cols-1 gap-3">
                    <label className={mutedLabel}>
                      Deal Completion Status
                      <select className={inputClass} value={selectedDeal.dealStatus} onChange={(e) => updateDealStatus("dealStatus", e.target.value as DealStatus)}>
                        <option>Pending</option><option>Completed</option><option>Cancelled</option>
                      </select>
                    </label>
                    <label className={mutedLabel}>
                      Buyer Payment Status
                      <select className={inputClass} value={selectedDeal.buyerPaymentStatus} onChange={(e) => updateDealStatus("buyerPaymentStatus", e.target.value as PaymentStatus)}>
                        <option>Pending</option><option>Partially Paid</option><option>Paid</option>
                      </select>
                    </label>
                    <label className={mutedLabel}>
                      Seller Payment Status
                      <select className={inputClass} value={selectedDeal.sellerPaymentStatus} onChange={(e) => updateDealStatus("sellerPaymentStatus", e.target.value as PaymentStatus)}>
                        <option>Pending</option><option>Partially Paid</option><option>Paid</option>
                      </select>
                    </label>
                  </div>
                  <form onSubmit={recordReceipt} className="mt-5 border-t border-[#252b26] pt-5">
                    <h3 className="text-sm font-semibold">Record Brokerage Receipt</h3>
                    <p className="mt-1 text-xs text-[#7e887f]">Record full or partial brokerage received from this deal.</p>
                    <label className={`${mutedLabel} mt-4`}>
                      Amount Received (₹)
                      <input className={inputClass} type="number" min="0.01" step="0.01" max={Math.max(0, selectedDeal.brokerageEarned - selectedDeal.brokerageReceived)} value={receiptAmount} onChange={(e) => setReceiptAmount(e.target.value)} placeholder="Enter amount received" required/>
                    </label>
                    <label className={`${mutedLabel} mt-3`}>
                      Receipt Note
                      <input className={inputClass} value={receiptNote} onChange={(e) => setReceiptNote(e.target.value)} placeholder="Optional reference / note"/>
                    </label>
                    <button className={`${buttonClass} mt-4 w-full`} type="submit" disabled={selectedDeal.brokerageReceived + 0.005 >= selectedDeal.brokerageEarned}>
                      Record Receipt
                    </button>
                    <p className="mt-3 text-xs text-[#8e988f]">
                      Brokerage payment status: <span className="font-medium text-[#8bd4a8]">{statusForReceipt(selectedDeal.brokerageReceived, selectedDeal.brokerageEarned)}</span>
                    </p>
                  </form>
                  <div className="mt-5 border-t border-[#252b26] pt-4">
                    <h3 className="text-sm font-semibold">Receipt History</h3>
                    {(receipts[selectedDeal.id] ?? []).length ? (<div className="mt-2 space-y-2">
                        {(receipts[selectedDeal.id] ?? []).map((receipt) => (<div key={receipt.id} className="flex items-start justify-between gap-3 rounded-lg bg-[#0d100e] p-3 text-xs">
                            <div><p>{receipt.date}</p><p className="mt-1 text-[#788279]">{receipt.note || "Brokerage receipt"}</p></div>
                            <strong className="text-[#70d59a]">{money(receipt.amount)}</strong>
                          </div>))}
                      </div>) : (<p className="mt-2 text-xs text-[#788279]">No brokerage receipts recorded.</p>)}
                  </div>
                </>) : (<p className="mt-3 text-sm text-[#788279]">Select a deal from the register to view details and record brokerage receipts.</p>)}
            </section>
          </div>
        </section>

        <section className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold">Brokerage Deal Register</h2>
              <p className="mt-1 text-xs text-[#7e887f]">Select a deal to inspect its statuses and brokerage receipts.</p>
            </div>
            <span className="text-xs text-[#8e988f]">{deals.length} deal(s)</span>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="text-xs text-[#7e887f]">
                <tr className="border-b border-[#252b26]">
                  {["Reference", "Buyer", "Seller", "Carats", "Deal Value", "Brokerage", "Received", "Outstanding", "Deal Status", "Brokerage Status"].map((heading) => (<th key={heading} className="whitespace-nowrap px-3 py-3 font-medium">{heading}</th>))}
                </tr>
              </thead>
              <tbody>
                {deals.map((deal) => (<tr key={deal.id} onClick={() => setSelectedId(deal.id)} className={`cursor-pointer border-b border-[#252b26] hover:bg-[#171d18] ${selectedId === deal.id ? "bg-[#17251b]" : ""}`}>
                    <td className="whitespace-nowrap px-3 py-4 font-medium text-[#8bd4a8]">{deal.reference}</td>
                    <td className="whitespace-nowrap px-3 py-4">{deal.buyer}</td>
                    <td className="whitespace-nowrap px-3 py-4">{deal.seller}</td>
                    <td className="whitespace-nowrap px-3 py-4">{deal.carats.toFixed(3)}</td>
                    <td className="whitespace-nowrap px-3 py-4">{money(deal.dealValue)}</td>
                    <td className="whitespace-nowrap px-3 py-4">{money(deal.brokerageEarned)}</td>
                    <td className="whitespace-nowrap px-3 py-4 text-[#70d59a]">{money(deal.brokerageReceived)}</td>
                    <td className="whitespace-nowrap px-3 py-4 text-[#e5c46c]">{money(Math.max(0, deal.brokerageEarned - deal.brokerageReceived))}</td>
                    <td className="whitespace-nowrap px-3 py-4">{deal.dealStatus}</td>
                    <td className="whitespace-nowrap px-3 py-4">{statusForReceipt(deal.brokerageReceived, deal.brokerageEarned)}</td>
                  </tr>))}
                {deals.length === 0 && (<tr><td colSpan={10} className="py-10 text-center text-sm text-[#788279]">No brokerage deals yet. Create your first deal above.</td></tr>)}
              </tbody>
            </table>
          </div>
        </section>

        <p className="text-xs text-[#687169]">
          Brokerage earnings are tracked separately from the underlying diamond deal value. These browser-stored records are a Phase 2 prototype, not the final accounting ledger.
        </p>
      </main>
    </AppLayout>);
}

