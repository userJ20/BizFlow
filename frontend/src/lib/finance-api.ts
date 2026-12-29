
export type FinanceAccount = {
  id: string;
  name: string;
  kind: "cash" | "bank";
};

export type CreateFinanceAccountPayload = {
  name: string;
  kind: "cash" | "bank";
  opening_balance: number;
};

export type FinanceAccountBookEntry = {
  date: string;
  party: string;
  source: string;
  amount: number | string;
  balance: number | string;
  reference: string;
};

export type FinanceAccountBook = {
  account: string;
  opening: number | string;
  closing: number | string;
  entries: FinanceAccountBookEntry[];
};

async function financeRequest<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api/finance${path}`, {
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
        : `Finance request failed (${response.status}).`,
    );
  }

  return response.json() as Promise<T>;
}

export function getFinanceAccounts(): Promise<FinanceAccount[]> {
  return financeRequest<FinanceAccount[]>("/accounts");
}

export function createFinanceAccount(
  payload: CreateFinanceAccountPayload,
): Promise<{ id: string }> {
  return financeRequest<{ id: string }>("/accounts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getFinanceAccountBook(
  accountId: string,
): Promise<FinanceAccountBook> {
  return financeRequest<FinanceAccountBook>(
    `/accounts/${encodeURIComponent(accountId)}/book`,
  );
}
