"use client";

import AppLayout from "@/components/AppLayout";
import LinkedDueDates from "@/components/LinkedDueDates";


const transactions = [
  { id: "TRX-2041", party: "Shah Diamonds", type: "Stock Purchase", date: "11 Dec 2026", amount: "₹4,85,000", status: "Completed" },
  { id: "TRX-2040", party: "Mehta Jewellers", type: "Diamond Sale", date: "11 Dec 2026", amount: "₹2,40,000", status: "Pending" },
  { id: "TRX-2039", party: "Patel Exports", type: "Brokerage", date: "10 Dec 2026", amount: "₹32,500", status: "Completed" },
  { id: "TRX-2038", party: "Royal Gems", type: "Direct Trading", date: "09 Dec 2026", amount: "₹1,75,000", status: "Overdue" },
];

function MetricCard({
  label,
  value,
  change,
  icon,
}: {
  label: string;
  value: string;
  change: string;
  icon: string;
}) {
  return (
    <div className="rounded-xl border border-[#252b26] bg-[#111512] p-5 transition hover:border-[#3b4b3e]">
      <div className="flex items-center justify-between">
        <p className="text-[12px] text-[#939d94]">{label}</p>
        <span className="text-lg text-[#68c991]">{icon}</span>
      </div>
      <h3 className="mt-4 text-[25px] font-semibold tracking-tight">{value}</h3>
      <p className="mt-2 text-[11px] text-[#6cc791]">{change}</p>
    </div>
  );
}

export default function Home() {

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1600px] p-7">
          <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm text-[#8e988f]">Friday, 11 December 2026</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight">
                Business Overview
              </h1>
              <p className="mt-1 text-sm text-[#788279]">
                Here&apos;s what&apos;s happening with your business today.
              </p>
            </div>

            <div className="flex gap-2">
              <button className="rounded-lg border border-[#303831] px-4 py-2.5 text-xs text-[#c0c8c0] hover:bg-[#171d18]">
                Last 30 days⌄
              </button>
              <button className="rounded-lg bg-[#26774b] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#318c5b]">
                ↓ Export Report
              </button>
            </div>
          </div>

          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <MetricCard label="Total Sales" value="₹24,85,000" change="↑ 12.8% from last month" icon="↗" />
            <MetricCard label="Total Purchases" value="₹16,42,000" change="↑ 8.2% from last month" icon="↘" />
            <MetricCard label="Net Profit" value="₹8,43,000" change="↑ 16.4% from last month" icon="◈" />
            <MetricCard label="Receivables" value="₹5,28,000" change="12 outstanding accounts" icon="⇢" />
            <MetricCard label="Payables" value="₹3,16,000" change="8 pending payments" icon="⇠" />
            <MetricCard label="Available Cash" value="₹12,75,000" change="Across cash and bank" icon="▤" />
          </section>

          <section className="mt-6 grid grid-cols-1 gap-5 xl:grid-cols-3">
            <div className="rounded-xl border border-[#252b26] bg-[#111512] p-5 xl:col-span-2">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Financial Performance</h3>
                  <p className="mt-1 text-xs text-[#7e887f]">Revenue and purchases overview</p>
                </div>
                <span className="text-xs text-[#879188]">2026</span>
              </div>

              <div className="mt-7 flex h-[210px] items-end gap-3 border-b border-[#29302a] pb-2">
                {[48, 65, 54, 78, 60, 88, 72, 95, 68, 82, 75, 100].map((height, i) => (
                  <div key={i} className="flex h-full flex-1 items-end gap-1">
                    <div className="w-1/2 rounded-t-sm bg-[#328b59]" style={{ height: `${height}%` }} />
                    <div className="w-1/2 rounded-t-sm bg-[#39433b]" style={{ height: `${height * 0.65}%` }} />
                  </div>
                ))}
              </div>

              <div className="mt-3 flex justify-between text-[10px] text-[#788279]">
                {["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((month) => (
                  <span key={month}>{month}</span>
                ))}
              </div>

              <div className="mt-5 flex gap-5 text-[11px] text-[#929c93]">
                <span><span className="mr-2 inline-block h-2 w-2 rounded-sm bg-[#328b59]" />Revenue</span>
                <span><span className="mr-2 inline-block h-2 w-2 rounded-sm bg-[#39433b]" />Purchases</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#252b26] bg-[#111512] p-5">
              <h3 className="text-sm font-semibold">Business Breakdown</h3>
              <p className="mt-1 text-xs text-[#7e887f]">Revenue by business segment</p>

              <div className="mt-7 space-y-6">
                {[
                  { name: "Diamond Trading", value: "₹18,50,000", width: "85%" },
                  { name: "Brokerage", value: "₹2,15,000", width: "55%" },
                  { name: "Jewellery", value: "₹3,20,000", width: "68%" },
                  { name: "Other Profits", value: "₹1,00,000", width: "32%" },
                ].map((item) => (
                  <div key={item.name}>
                    <div className="mb-2 flex justify-between text-xs">
                      <span className="text-[#abb4ac]">{item.name}</span>
                      <span className="font-medium">{item.value}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[#252d27]">
                      <div className="h-full rounded-full bg-[#389966]" style={{ width: item.width }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="mt-6 grid grid-cols-1 gap-5 xl:grid-cols-3">
            <div className="overflow-hidden rounded-xl border border-[#252b26] bg-[#111512] xl:col-span-2">
              <div className="flex items-center justify-between border-b border-[#252b26] p-5">
                <div>
                  <h3 className="text-sm font-semibold">Recent Transactions</h3>
                  <p className="mt-1 text-xs text-[#7e887f]">Latest business activity</p>
                </div>
                <button className="text-xs text-[#65c68b]">View all →</button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#151a16] text-[#7e887f]">
                    <tr>
                      {["Transaction ID", "Party", "Type", "Date", "Amount", "Status"].map((heading) => (
                        <th key={heading} className="whitespace-nowrap px-4 py-3 font-medium">{heading}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map((transaction) => (
                      <tr key={transaction.id} className="border-t border-[#252b26] hover:bg-[#171d18]">
                        <td className="whitespace-nowrap px-4 py-4 text-[#8bd4a8]">{transaction.id}</td>
                        <td className="whitespace-nowrap px-4 py-4 font-medium">{transaction.party}</td>
                        <td className="whitespace-nowrap px-4 py-4 text-[#a1aaa2]">{transaction.type}</td>
                        <td className="whitespace-nowrap px-4 py-4 text-[#879188]">{transaction.date}</td>
                        <td className="whitespace-nowrap px-4 py-4 font-medium">{transaction.amount}</td>
                        <td className="whitespace-nowrap px-4 py-4">
                          <span className={`rounded-md px-2 py-1 text-[10px] ${
                            transaction.status === "Completed"
                              ? "bg-[#173c29] text-[#72d69b]"
                              : transaction.status === "Pending"
                                ? "bg-[#3b321b] text-[#e5c46c]"
                                : "bg-[#401f22] text-[#ef8585]"
                          }`}>
                            {transaction.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <LinkedDueDates compact limit={4} />
          </section>

          <section className="mt-6 rounded-xl border border-[#252b26] bg-[#111512] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">Inventory Overview</h3>
                <p className="mt-1 text-xs text-[#7e887f]">Diamond stock summary</p>
              </div>
              <button className="text-xs text-[#65c68b]">View inventory →</button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-5 md:grid-cols-4">
              {[
                { label: "Total Stock", value: "248.65 cts" },
                { label: "Total Pieces", value: "1,284 pcs" },
                { label: "Inventory Value", value: "₹32,45,000" },
                { label: "Weight Loss", value: "1.25 cts" },
              ].map((item) => (
                <div key={item.label}>
                  <p className="text-xs text-[#849087]">{item.label}</p>
                  <p className="mt-2 text-lg font-semibold">{item.value}</p>
                </div>
              ))}
            </div>
          </section>

          <footer className="py-7 text-center text-[10px] text-[#626c64]">
            BizFlow Business Management · All rights reserved
          </footer>
      </div>
    </AppLayout>
  );
}