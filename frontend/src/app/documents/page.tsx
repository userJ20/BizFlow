"use client";

import AppLayout from "@/components/AppLayout";
import {
  ChangeEvent,
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type DocumentCategory =
  | "Purchase invoice"
  | "Sales invoice"
  | "Diamond certificate"
  | "Jewellery document"
  | "Payment receipt"
  | "Other attachment";

type LinkedModule =
  | "Trading"
  | "Brokerage"
  | "Jewellery"
  | "Customers"
  | "Suppliers"
  | "Transactions"
  | "None";

type StoredDocument = {
  id: string;
  name: string;
  category: DocumentCategory;
  module: LinkedModule;
  reference: string;
  party: string;
  notes: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  file: Blob;
};

const DB_NAME = "bizflow.documents.db";
const DB_VERSION = 1;
const STORE_NAME = "documents";

const categories: DocumentCategory[] = [
  "Purchase invoice",
  "Sales invoice",
  "Diamond certificate",
  "Jewellery document",
  "Payment receipt",
  "Other attachment",
];

const modules: LinkedModule[] = [
  "Trading",
  "Brokerage",
  "Jewellery",
  "Customers",
  "Suppliers",
  "Transactions",
  "None",
];

const moduleRoutes: Record<Exclude<LinkedModule, "None">, string> = {
  Trading: "/trading",
  Brokerage: "/brokerage",
  Jewellery: "/jewellery",
  Customers: "/customers",
  Suppliers: "/suppliers",
  Transactions: "/transactions",
};

function openDocumentDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("This browser does not support local document storage."));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Could not open document storage."));
  });
}

async function getAllDocuments(): Promise<StoredDocument[]> {
  const database = await openDocumentDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).getAll();

    request.onsuccess = () => {
      database.close();
      resolve((request.result as StoredDocument[]).sort(
        (a, b) => b.uploadedAt.localeCompare(a.uploadedAt),
      ));
    };
    request.onerror = () => {
      database.close();
      reject(request.error ?? new Error("Could not load documents."));
    };
  });
}

async function saveDocument(document: StoredDocument): Promise<void> {
  const database = await openDocumentDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(document);

    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error("Could not save the document."));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error("Document save was cancelled."));
    };
  });
}

async function removeDocument(id: string): Promise<void> {
  const database = await openDocumentDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);

    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error("Could not delete the document."));
    };
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function fileInitial(mimeType: string, name: string): string {
  if (mimeType.includes("pdf") || name.toLowerCase().endsWith(".pdf")) return "PDF";
  if (mimeType.startsWith("image/")) return "IMG";
  if (mimeType.includes("spreadsheet") || name.toLowerCase().endsWith(".xlsx")) return "XLS";
  if (mimeType.includes("word") || name.toLowerCase().endsWith(".docx")) return "DOC";
  return "FILE";
}

export default function DocumentsPage() {
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("All categories");
  const [showUpload, setShowUpload] = useState(false);
  const [saving, setSaving] = useState(false);

  const [category, setCategory] = useState<DocumentCategory>("Purchase invoice");
  const [module, setModule] = useState<LinkedModule>("Trading");
  const [reference, setReference] = useState("");
  const [party, setParty] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function refreshDocuments() {
    try {
      setError("");
      const records = await getAllDocuments();
      setDocuments(records);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load documents in this browser.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshDocuments();
  }, []);

  const filteredDocuments = useMemo(() => {
    const query = search.trim().toLowerCase();

    return documents.filter((document) => {
      const matchesCategory =
        categoryFilter === "All categories" ||
        document.category === categoryFilter;

      const searchableText = [
        document.name,
        document.category,
        document.module,
        document.reference,
        document.party,
        document.notes,
      ]
        .join(" ")
        .toLowerCase();

      return matchesCategory && (!query || searchableText.includes(query));
    });
  }, [documents, search, categoryFilter]);

  const totalSize = documents.reduce((sum, document) => sum + document.size, 0);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setSelectedFile(event.target.files?.[0] ?? null);
    setError("");
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedFile) {
      setError("Choose a file before uploading.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const record: StoredDocument = {
        id: window.crypto.randomUUID(),
        name: selectedFile.name,
        category,
        module,
        reference: reference.trim(),
        party: party.trim(),
        notes: notes.trim(),
        mimeType: selectedFile.type || "application/octet-stream",
        size: selectedFile.size,
        uploadedAt: new Date().toISOString(),
        file: selectedFile.slice(0, selectedFile.size, selectedFile.type),
      };

      await saveDocument(record);
      await refreshDocuments();

      setSelectedFile(null);
      setReference("");
      setParty("");
      setNotes("");
      setCategory("Purchase invoice");
      setModule("Trading");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setShowUpload(false);
      setSuccess("Document added to this browser's local document store.");
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "The document could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDownload(document: StoredDocument) {
    const objectUrl = URL.createObjectURL(document.file);
    const anchor = window.document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = document.name;
    window.document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
  }

  async function handleDelete(document: StoredDocument) {
    const confirmed = window.confirm(
      `Delete "${document.name}" from this browser's local document store?`,
    );
    if (!confirmed) return;

    try {
      await removeDocument(document.id);
      await refreshDocuments();
      setSuccess("Document removed from this browser.");
      setError("");
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "The document could not be deleted.",
      );
    }
  }

  return (
    <AppLayout>
      <div className="mx-auto max-w-[1600px] p-7">
        <div className="mb-7 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-[1.5px] text-[#6eaa82]">
              MANAGEMENT / RECORDS
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">
              Document Management
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-[#879188]">
              Keep invoices, certificates, receipts and business attachments
              organised and associated with their records.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowUpload((value) => !value);
              setError("");
              setSuccess("");
            }}
            className="rounded-lg bg-[#26774b] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#318c5b]"
          >
            + Upload document
          </button>
        </div>

        <div className="mb-6 rounded-xl border border-[#5b4b27] bg-[#211c10] px-4 py-3">
          <p className="text-xs font-semibold text-[#e5c46c]">
            Development storage notice
          </p>
          <p className="mt-1 text-xs leading-5 text-[#b8aa87]">
            Files are currently stored in this browser using IndexedDB. They
            are not yet on the office laptop's primary server, are not shared
            across devices, and are not included in the server backup process.
            Server storage, owner access restrictions and backup integration
            will be connected in the later backend and infrastructure phases.
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-[#63373a] bg-[#281719] px-4 py-3 text-xs text-[#f0a0a0]">
            {error}
          </div>
        )}
        {success && (
          <div className="mb-4 rounded-lg border border-[#28563b] bg-[#12251a] px-4 py-3 text-xs text-[#8ed6a8]">
            {success}
          </div>
        )}

        {showUpload && (
          <form
            onSubmit={handleUpload}
            className="mb-6 rounded-xl border border-[#304337] bg-[#111713] p-5"
          >
            <div className="mb-5 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Add a document</h2>
                <p className="mt-1 text-xs text-[#788279]">
                  Select a file and enter its business reference details.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowUpload(false)}
                className="text-xs text-[#879188] hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              <label className="text-xs text-[#aab4ab]">
                Document category *
                <select
                  value={category}
                  onChange={(event) =>
                    setCategory(event.target.value as DocumentCategory)
                  }
                  className="mt-2 w-full rounded-lg border border-[#303a32] bg-[#0c110d] px-3 py-3 text-sm text-[#eef2ed] outline-none focus:border-[#43865b]"
                >
                  {categories.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-[#aab4ab]">
                Link to module
                <select
                  value={module}
                  onChange={(event) =>
                    setModule(event.target.value as LinkedModule)
                  }
                  className="mt-2 w-full rounded-lg border border-[#303a32] bg-[#0c110d] px-3 py-3 text-sm text-[#eef2ed] outline-none focus:border-[#43865b]"
                >
                  {modules.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-[#aab4ab]">
                Transaction / record reference
                <input
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  placeholder="e.g. TRD-2026-001"
                  className="mt-2 w-full rounded-lg border border-[#303a32] bg-[#0c110d] px-3 py-3 text-sm text-[#eef2ed] outline-none placeholder:text-[#58645b] focus:border-[#43865b]"
                />
              </label>

              <label className="text-xs text-[#aab4ab]">
                Party / business name
                <input
                  value={party}
                  onChange={(event) => setParty(event.target.value)}
                  placeholder="Customer or supplier"
                  className="mt-2 w-full rounded-lg border border-[#303a32] bg-[#0c110d] px-3 py-3 text-sm text-[#eef2ed] outline-none placeholder:text-[#58645b] focus:border-[#43865b]"
                />
              </label>

              <label className="text-xs text-[#aab4ab] md:col-span-2">
                Notes
                <input
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Optional details about this document"
                  className="mt-2 w-full rounded-lg border border-[#303a32] bg-[#0c110d] px-3 py-3 text-sm text-[#eef2ed] outline-none placeholder:text-[#58645b] focus:border-[#43865b]"
                />
              </label>

              <label className="text-xs text-[#aab4ab] md:col-span-2 xl:col-span-3">
                Choose file *
                <input
                  ref={fileInputRef}
                  type="file"
                  required
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv"
                  onChange={handleFileChange}
                  className="mt-2 block w-full rounded-lg border border-dashed border-[#3a4b3e] bg-[#0c110d] px-3 py-4 text-xs text-[#9ca79e] file:mr-3 file:rounded-md file:border-0 file:bg-[#1b3b29] file:px-3 file:py-2 file:text-xs file:font-medium file:text-[#9be0b4]"
                />
                {selectedFile && (
                  <span className="mt-2 block text-[11px] text-[#81cb9a]">
                    Selected: {selectedFile.name} · {formatFileSize(selectedFile.size)}
                  </span>
                )}
              </label>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowUpload(false)}
                className="rounded-lg border border-[#303a32] px-4 py-2.5 text-xs text-[#aab4ab] hover:bg-[#1a211b]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !selectedFile}
                className="rounded-lg bg-[#26774b] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#318c5b] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save document"}
              </button>
            </div>
          </form>
        )}

        <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-[#252b26] bg-[#111512] p-5">
            <p className="text-xs text-[#879188]">Stored documents</p>
            <p className="mt-3 text-2xl font-semibold tabular-nums">{documents.length}</p>
            <p className="mt-1 text-[11px] text-[#68756b]">In this browser</p>
          </div>
          <div className="rounded-xl border border-[#252b26] bg-[#111512] p-5">
            <p className="text-xs text-[#879188]">Storage used</p>
            <p className="mt-3 text-2xl font-semibold tabular-nums">{formatFileSize(totalSize)}</p>
            <p className="mt-1 text-[11px] text-[#68756b]">File sizes combined</p>
          </div>
          <div className="rounded-xl border border-[#252b26] bg-[#111512] p-5">
            <p className="text-xs text-[#879188]">Search results</p>
            <p className="mt-3 text-2xl font-semibold tabular-nums">{filteredDocuments.length}</p>
            <p className="mt-1 text-[11px] text-[#68756b]">Matching documents</p>
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-[#252b26] bg-[#111512]">
          <div className="flex flex-col gap-3 border-b border-[#252b26] p-5 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-sm font-semibold">Document library</h2>
              <p className="mt-1 text-xs text-[#788279]">
                Search and retrieve uploaded business files.
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name, reference, party..."
                className="min-w-0 rounded-lg border border-[#303a32] bg-[#0c110d] px-3 py-2.5 text-xs text-[#eef2ed] outline-none placeholder:text-[#58645b] focus:border-[#43865b] sm:w-64"
              />
              <select
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                className="rounded-lg border border-[#303a32] bg-[#0c110d] px-3 py-2.5 text-xs text-[#eef2ed] outline-none focus:border-[#43865b]"
              >
                <option>All categories</option>
                {categories.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </div>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-[#879188]">
              Loading document library...
            </div>
          ) : filteredDocuments.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#304337] bg-[#17231a] text-lg text-[#83d6a2]">
                ▤
              </div>
              <h3 className="mt-4 text-sm font-semibold">No documents found</h3>
              <p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-[#788279]">
                {documents.length === 0
                  ? "Upload your first invoice, certificate, receipt or attachment to start the document library."
                  : "Try another search term or category filter."}
              </p>
              {documents.length === 0 && (
                <button
                  type="button"
                  onClick={() => setShowUpload(true)}
                  className="mt-5 rounded-lg border border-[#35513e] px-4 py-2.5 text-xs font-medium text-[#8ed6a8] hover:bg-[#17231a]"
                >
                  Upload first document
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead className="bg-[#151a16] text-[#7e887f]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Document</th>
                    <th className="px-4 py-3 font-medium">Category</th>
                    <th className="px-4 py-3 font-medium">Linked record</th>
                    <th className="px-4 py-3 font-medium">Uploaded</th>
                    <th className="px-4 py-3 font-medium">File size</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDocuments.map((document) => (
                    <tr key={document.id} className="border-t border-[#252b26] hover:bg-[#171d18]">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-10 shrink-0 items-center justify-center rounded-md border border-[#344238] bg-[#17231a] text-[9px] font-bold text-[#8ed6a8]">
                            {fileInitial(document.mimeType, document.name)}
                          </div>
                          <div className="min-w-0">
                            <p className="max-w-[260px] truncate font-medium text-[#e2e8e2]" title={document.name}>
                              {document.name}
                            </p>
                            <p className="mt-1 text-[10px] text-[#68756b]">
                              {document.party || "No party specified"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 text-[#aab4ab]">{document.category}</td>
                      <td className="px-4 py-4">
                        {document.module === "None" ? (
                          <span className="text-[#68756b]">Not linked</span>
                        ) : (
                          <a
                            href={moduleRoutes[document.module]}
                            className="text-[#83c99b] hover:text-white"
                          >
                            {document.module}
                            {document.reference ? ` · ${document.reference}` : ""}
                          </a>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-[#879188]">
                        {formatDate(document.uploadedAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-[#879188]">
                        {formatFileSize(document.size)}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-3">
                          <button
                            type="button"
                            onClick={() => void handleDownload(document)}
                            className="text-[#83c99b] hover:text-white"
                          >
                            Download
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(document)}
                            className="text-[#c77e7e] hover:text-[#ffaaaa]"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <p className="mt-4 text-[10px] leading-5 text-[#626c64]">
          Document records currently use browser-local IndexedDB. Linked
          references are descriptive references, not yet enforced foreign-key
          relationships to transaction records. Server-side access control,
          central storage and backup inclusion are pending their planned phases.
        </p>
      </div>
    </AppLayout>
  );
}
