export type CsvValue = string | number | boolean | null | undefined;

export function csvCell(value: CsvValue): string {
  const text = String(value ?? "");
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function serializeCsv(headers: string[], rows: CsvValue[][]): string {
  return [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

export function downloadCsv(filename: string, headers: string[], rows: CsvValue[][]): void {
  const csv = serializeCsv(headers, rows);
  const anchor = document.createElement("a");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function downloadObjectsCsv(filename: string, records: Record<string, unknown>[]): void {
  const headers = Array.from(new Set(records.flatMap((record) => Object.keys(record))));
  downloadCsv(filename, headers, records.map((record) => headers.map((header) => {
    const value = record[header];
    return value !== null && typeof value === "object" ? JSON.stringify(value) : value as CsvValue;
  })));
}
