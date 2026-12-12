export type LinkedDueDate = {
  id: string;
  title: string;
  party: string;
  dueDate: string;
  source: string;
  href: string;
  detail: string;
};

type AnyRecord = Record<string, unknown>;

const readJson = (key: string): unknown => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const record = (value: unknown): AnyRecord | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as AnyRecord)
    : null;

const records = (value: unknown): AnyRecord[] =>
  Array.isArray(value) ? value.map(record).filter((item): item is AnyRecord => !!item) : [];

const text = (value: unknown, fallback = "") =>
  typeof value === "string" || typeof value === "number" ? String(value) : fallback;

const validDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

const makeReminder = (
  id: string,
  title: string,
  party: string,
  dueDate: unknown,
  source: string,
  href: string,
  detail: string,
): LinkedDueDate | null =>
  validDate(dueDate)
    ? { id, title, party, dueDate, source, href, detail }
    : null;

export function getLinkedDueDates(): LinkedDueDate[] {
  const reminders: LinkedDueDate[] = [];

  // Customer ledger entries: transaction date is deliberately not used as a due date.
  const customers = record(readJson("bizflow.customers.v1"));
  for (const customer of records(customers?.customers)) {
    for (const entry of records(customer.entries)) {
      const kind = text(entry.kind, "manual");
      if (kind === "payment") continue;
      const item = makeReminder(
        `customer-${text(customer.id)}-${text(entry.id)}`,
        text(entry.description, "Customer ledger item"),
        text(customer.name, "Customer"),
        entry.dueDate,
        "Customers",
        "/customers",
        text(entry.reference),
      );
      if (item) reminders.push(item);
    }
  }

  // Supplier ledger entries: payment records are not outstanding due items.
  const suppliers = record(readJson("bizflow.suppliers.v1"));
  for (const supplier of records(suppliers?.suppliers)) {
    for (const entry of records(supplier.entries)) {
      const kind = text(entry.kind, "manual");
      if (kind === "payment") continue;
      const item = makeReminder(
        `supplier-${text(supplier.id)}-${text(entry.id)}`,
        text(entry.description, "Supplier ledger item"),
        text(supplier.name, "Supplier"),
        entry.dueDate,
        "Suppliers",
        "/suppliers",
        text(entry.reference),
      );
      if (item) reminders.push(item);
    }
  }

  // Trading without own stock: purchase and sale can have independent due dates.
  const trading = record(readJson("bizflow.trading.v1"));
  for (const deal of records(trading?.directDeals)) {
    const purchase = record(deal.purchase);
    if (purchase && text(purchase.status).toLowerCase() !== "paid") {
      const item = makeReminder(
        `trading-purchase-${text(deal.id)}`,
        `Trading purchase · ${text(deal.dealRef, "Deal")}`,
        text(deal.supplier, "Supplier"),
        purchase.dueDate,
        "Trading",
        "/trading",
        `${text(purchase.status, "Pending")} · ${text(purchase.terms)}`,
      );
      if (item) reminders.push(item);
    }
    const sale = record(deal.sale);
    if (sale && text(sale.status).toLowerCase() !== "paid") {
      const item = makeReminder(
        `trading-sale-${text(deal.id)}`,
        `Trading sale · ${text(deal.dealRef, "Deal")}`,
        text(deal.customer, "Customer"),
        sale.dueDate,
        "Trading",
        "/trading",
        `${text(sale.status, "Pending")} · ${text(sale.terms)}`,
      );
      if (item) reminders.push(item);
    }
  }

  // Brokerage due date is one deal-level date. Completed/cancelled deals are excluded.
  const brokerage = record(readJson("bizflow.brokerage.v1"));
  for (const deal of records(brokerage?.deals)) {
    const dealStatus = text(deal.dealStatus).toLowerCase();
    const buyerStatus = text(deal.buyerPaymentStatus).toLowerCase();
    const sellerStatus = text(deal.sellerPaymentStatus).toLowerCase();
    if (dealStatus === "cancelled" || (buyerStatus === "paid" && sellerStatus === "paid")) continue;
    const item = makeReminder(
      `brokerage-${text(deal.id)}`,
      `Brokerage deal · ${text(deal.reference, "Deal")}`,
      `${text(deal.buyer, "Buyer")} / ${text(deal.seller, "Seller")}`,
      deal.dueDate,
      "Brokerage",
      "/brokerage",
      `${text(deal.buyerPaymentStatus, "Pending")} buyer · ${text(deal.sellerPaymentStatus, "Pending")} seller`,
    );
    if (item) reminders.push(item);
  }

  // Jewellery purchases and sales have independent optional due dates.
  const jewellery = record(readJson("bizflow.jewellery.v1"));
  for (const purchase of records(jewellery?.purchases)) {
    const item = makeReminder(
      `jewellery-purchase-${text(purchase.id)}`,
      `${text(purchase.type, "Material")} purchase`,
      text(purchase.supplier, "Supplier"),
      purchase.dueDate,
      "Jewellery",
      "/jewellery",
      "Material purchase",
    );
    if (item) reminders.push(item);
  }
  for (const sale of records(jewellery?.sales)) {
    if (text(sale.paymentStatus).toLowerCase() === "paid") continue;
    const item = makeReminder(
      `jewellery-sale-${text(sale.id)}`,
      "Jewellery sale",
      text(sale.customer, "Customer"),
      sale.dueDate,
      "Jewellery",
      "/jewellery",
      `${text(sale.paymentStatus, "Pending")} payment`,
    );
    if (item) reminders.push(item);
  }

  // Other Profits: due dates belong to investment entries, not the investment date.
  const investments = records(readJson("bizflow.other-profits.v2"));
  for (const investment of investments) {
    for (const entry of records(investment.entries)) {
      const item = makeReminder(
        `other-profit-${text(investment.id)}-${text(entry.id)}`,
        text(entry.type, "Investment entry"),
        text(investment.name, "Investment"),
        entry.dueDate,
        "Other Profits",
        "/other-profits",
        text(entry.notes),
      );
      if (item) reminders.push(item);
    }
  }

  return reminders.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
