
export type TradingSale = {
  id: string;
  customer: string;
  carats: number;
  selling_rate: number | null;
  sale_profit: number | null;
  date: string;
};

export type TradingBatch = {
  id: string;
  batch_no: string;
  supplier: string;
  original_carats: number;
  purchase_rate: number | null;
  desired_additional_profit_per_carat: number | null;
  sold_carats: number;
  remaining_carats: number;
  available_carats: number;
  physical_remaining: number | null;
  weight_loss: number | null;
  discrepancy_status:
    | "not_reconciled"
    | "weight_loss"
    | "balanced"
    | "physical_excess";
  original_remaining_cost: number | null;
  cumulative_profit: number | null;
  adjusted_remaining_cost: number | null;
  revised_cost_price_per_carat: number | null;
  suggested_selling_rate: number | null;
  profit_calculation_complete: boolean;
  sales: TradingSale[];
};

export type CreateBatchPayload = {
  id: string;
  batch_no: string;
  supplier: string;
  original_carats: number;
  purchase_rate: number | null;
  desired_additional_profit_per_carat: number | null;
};

export type UpdateBatchPayload = {
  purchase_rate?: number | null;
  desired_additional_profit_per_carat?: number | null;
};

export type CreateSalePayload = {
  id: string;
  customer: string;
  carats: number;
  selling_rate: number | null;
  date: string;
};

async function tradingRequest<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api/trading${path}`, {
    ...options,
    credentials: "include",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const detail = error?.detail;

    throw new Error(
      typeof detail === "string"
        ? detail
        : `Trading request failed (${response.status}).`,
    );
  }

  return response.json() as Promise<T>;
}

export function getTradingBatches(): Promise<TradingBatch[]> {
  return tradingRequest<TradingBatch[]>("/batches");
}

export function createTradingBatch(
  payload: CreateBatchPayload,
): Promise<TradingBatch> {
  return tradingRequest<TradingBatch>("/batches", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateTradingBatch(
  batchId: string,
  payload: UpdateBatchPayload,
): Promise<TradingBatch> {
  return tradingRequest<TradingBatch>(
    `/batches/${encodeURIComponent(batchId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export function createTradingSale(
  batchId: string,
  payload: CreateSalePayload,
): Promise<TradingBatch> {
  return tradingRequest<TradingBatch>(
    `/batches/${encodeURIComponent(batchId)}/sales`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function reconcileTradingBatch(
  batchId: string,
  physicalCarats: number,
): Promise<TradingBatch> {
  return tradingRequest<TradingBatch>(
    `/batches/${encodeURIComponent(batchId)}/reconcile`,
    {
      method: "POST",
      body: JSON.stringify({
        physical_carats: physicalCarats,
      }),
    },
  );
}
