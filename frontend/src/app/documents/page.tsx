"use client";

import { useCallback, useEffect, useState } from "react";
import AppLayout from "@/components/AppLayout";
import { api, API_URL, ApiError } from "@/lib/api";

type Doc = {
  id: string;
  name: string;
  category: string;
  module: string;
  party: string;
  size_bytes: number;
  uploaded_at: string;
};

const cardClass = "rounded-xl border border-[#252b26] bg-[#111512] p-5";
const inputClass =
  "mt-2 w-full rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2.5 text-sm text-white outline-none focus:border-[#389966]";
const buttonClass =
  "rounded-lg bg-[#26774b] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#318c5b] disabled:opacity-50";

export default function DocumentsPage() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState("Purchase invoice");
  const [moduleName, setModuleName] = useState("Trading");
  const [party, setParty] = useState("");
  const [message, setMessage] = useState("");

  const loadDocs = useCallback(async () => {
    try {
      const rows = await api.get<Doc[]>("/api/documents");
      setDocs(rows);
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Failed to load documents.");
    }
  }, []);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    form.append("category", category);
    form.append("module", moduleName);
    form.append("party", party.trim());
    try {
      const res = await fetch(`${API_URL}/api/documents`, {
        method: "POST",
        body: form,
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Upload failed");
      }
      setFile(null);
      setParty("");
      setMessage("Document uploaded to server storage.");
      await loadDocs();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Upload failed.");
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.delete(`/api/documents/${id}`);
      setDocs((prev) => prev.filter((d) => d.id !== id));
      setMessage("Document deleted.");
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : "Delete failed.");
    }
  }

  return (
    <AppLayout>
      <main className="mx-auto max-w-[1500px] space-y-6 p-7">
        <header>
          <p className="text-xs font-semibold tracking-[2px] text-[#64c990]">MANAGEMENT / DOCUMENTS</p>
          <h1 className="mt-2 text-2xl font-semibold text-[#f0f2ee]">Document Management</h1>
          <p className="mt-1 text-sm text-[#879188]">Files stored on owner&apos;s laptop with PostgreSQL metadata.</p>
        </header>

        {message && (
          <div className="rounded-lg border border-[#304234] bg-[#131b15] px-4 py-3 text-sm text-[#b9e6c9]">
            {message}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form onSubmit={handleUpload} className={`${cardClass} space-y-3`}>
            <h2 className="text-base font-semibold text-[#f0f2ee]">Upload Document</h2>
            <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm text-[#aab3aa]" required />
            <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option>Purchase invoice</option>
              <option>Sales invoice</option>
              <option>Diamond certificate</option>
              <option>Jewellery document</option>
              <option>Payment receipt</option>
              <option>Other attachment</option>
            </select>
            <select className={inputClass} value={moduleName} onChange={(e) => setModuleName(e.target.value)}>
              <option>Trading</option>
              <option>Brokerage</option>
              <option>Jewellery</option>
              <option>Customers</option>
              <option>Suppliers</option>
              <option>None</option>
            </select>
            <input className={inputClass} value={party} onChange={(e) => setParty(e.target.value)} placeholder="Related Party" />
            <button type="submit" className={buttonClass}>Upload</button>
          </form>

          <section className={`${cardClass} lg:col-span-2`}>
            <h2 className="text-base font-semibold text-[#f0f2ee]">Stored Documents</h2>
            <div className="mt-4 space-y-2">
              {docs.length === 0 ? (
                <p className="text-sm text-[#879188]">No documents uploaded yet.</p>
              ) : (
                docs.map((d) => (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#252b26] bg-[#0d100e] p-3 text-sm">
                    <div>
                      <p className="font-medium text-[#f0f2ee]">{d.name}</p>
                      <p className="text-xs text-[#879188]">{d.category} · {d.module} {d.party ? `· ${d.party}` : ""}</p>
                    </div>
                    <div className="flex gap-2">
                      <a
                        href={`${API_URL}/api/documents/${d.id}/download`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-[#303831] px-3 py-1.5 text-xs text-[#83d6a2]"
                      >
                        Download
                      </a>
                      <button
                        onClick={() => void handleDelete(d.id)}
                        className="rounded-lg border border-[#303831] px-3 py-1.5 text-xs text-red-300"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </main>
    </AppLayout>
  );
}
