"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";

export type PartyKind = "customer" | "supplier";

export type PartyOption = {
  id: string;
  name: string;
  phone?: string | null;
};

type Props = {
  kind: PartyKind;
  label?: string;
  valueId: string | null;
  valueName: string;
  onChange: (id: string | null, name: string) => void;
  placeholder?: string;
  required?: boolean;
};

const inputClass =
  "mt-1.5 w-full min-w-0 rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2 text-sm text-white outline-none focus:border-[#389966]";

export default function PartySelect({
  kind,
  label,
  valueId,
  valueName,
  onChange,
  placeholder,
  required,
}: Props) {
  const endpoint = kind === "customer" ? "/api/customers" : "/api/suppliers";
  const [options, setOptions] = useState<PartyOption[]>([]);
  const [search, setSearch] = useState(valueName || "");
  const [open, setOpen] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const rows = await api.get<PartyOption[]>(endpoint);
      setOptions(rows);
    } catch {
      // ignore initial load error
    }
  }, [endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setSearch(valueName || "");
  }, [valueName]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.name.toLowerCase().includes(q));
  }, [options, search]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    const clean = newName.trim();
    if (!clean) {
      setErr("Name is required");
      return;
    }
    const dup = options.find((o) => o.name.toLowerCase() === clean.toLowerCase());
    if (dup) {
      onChange(dup.id, dup.name);
      setSearch(dup.name);
      setShowAdd(false);
      setOpen(false);
      return;
    }
    setSaving(true);
    try {
      const created = await api.post<PartyOption>(endpoint, {
        name: clean,
        phone: newPhone.trim() || null,
      });
      await load();
      onChange(created.id, created.name);
      setSearch(created.name);
      setNewName("");
      setNewPhone("");
      setShowAdd(false);
      setOpen(false);
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative">
      {label && (
        <label className="block text-xs font-medium text-neutral-300">
          {label} {required ? "*" : ""}
        </label>
      )}
      <input
        type="text"
        className={inputClass}
        value={search}
        required={required}
        placeholder={placeholder || `Search ${kind}...`}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          const val = e.target.value;
          setSearch(val);
          setOpen(true);
          if (!val.trim()) {
            onChange(null, "");
          } else {
            const exact = options.find(
              (o) => o.name.toLowerCase() === val.trim().toLowerCase()
            );
            onChange(exact ? exact.id : null, val);
          }
        }}
      />
      {open && (
        <div className="absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-[#303831] bg-[#111512] shadow-xl">
          {filtered.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                onChange(opt.id, opt.name);
                setSearch(opt.name);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-[#1c231e] ${
                valueId === opt.id ? "bg-[#19281f] text-[#66d496]" : "text-neutral-200"
              }`}
            >
              <span>{opt.name}</span>
              {opt.phone && <span className="text-xs text-neutral-400">{opt.phone}</span>}
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="px-3 py-2 text-xs text-neutral-500">No matches</div>
          )}
          <button
            type="button"
            onClick={() => {
              setNewName(search.trim());
              setShowAdd(true);
              setOpen(false);
            }}
            className="w-full border-t border-[#252b26] px-3 py-2 text-left text-xs font-medium text-[#5bc98c] hover:bg-[#18221b]"
          >
            + Add New {kind === "customer" ? "Customer" : "Supplier"}
          </button>
        </div>
      )}

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-sm rounded-xl border border-[#2d362f] bg-[#111512] p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-white">
              Add New {kind === "customer" ? "Customer" : "Supplier"}
            </h3>
            {err && <p className="text-xs text-red-400">{err}</p>}
            <div>
              <label className="block text-xs text-neutral-400">Name *</label>
              <input
                type="text"
                required
                className={inputClass}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-400">Phone (optional)</label>
              <input
                type="text"
                className={inputClass}
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-lg border border-[#303831] px-3 py-1.5 text-xs text-neutral-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#26774b] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#318c5b] disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
