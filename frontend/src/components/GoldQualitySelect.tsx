"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "@/lib/api";

export type GoldQualityOption = {
  id: string | null;
  name: string;
  is_preset: boolean;
};

type Props = {
  label?: string;
  value: string;
  onChange: (name: string) => void;
  required?: boolean;
};

const inputClass =
  "mt-1.5 w-full min-w-0 rounded-lg border border-[#303831] bg-[#0d100e] px-3 py-2 text-sm text-white outline-none focus:border-[#389966]";

export default function GoldQualitySelect({
  label = "Gold Quality / Purity",
  value,
  onChange,
  required,
}: Props) {
  const [options, setOptions] = useState<GoldQualityOption[]>([]);
  const [search, setSearch] = useState(value || "");
  const [open, setOpen] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [customName, setCustomName] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      const rows = await api.get<GoldQualityOption[]>("/api/jewellery/gold-qualities");
      setOptions(rows);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setSearch(value || "");
  }, [value]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.name.toLowerCase().includes(q));
  }, [options, search]);

  async function handleAddCustom(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    const clean = customName.trim();
    if (!clean) {
      setErr("Quality name is required");
      return;
    }
    setSaving(true);
    try {
      const created = await api.post<GoldQualityOption>("/api/jewellery/gold-qualities", {
        name: clean,
      });
      await load();
      onChange(created.name);
      setSearch(created.name);
      setCustomName("");
      setShowAdd(false);
      setOpen(false);
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : "Failed to save quality");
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
        placeholder="Search or select gold quality..."
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setSearch(e.target.value);
          setOpen(true);
          onChange(e.target.value);
        }}
      />
      {open && (
        <div className="absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-[#303831] bg-[#111512] shadow-xl">
          {filtered.map((opt) => (
            <button
              key={opt.name}
              type="button"
              onClick={() => {
                onChange(opt.name);
                setSearch(opt.name);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-[#1c231e] ${
                value === opt.name ? "bg-[#19281f] text-[#66d496]" : "text-neutral-200"
              }`}
            >
              <span>{opt.name}</span>
              {!opt.is_preset && <span className="text-[10px] text-neutral-400">Custom</span>}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setCustomName(search.trim());
              setShowAdd(true);
              setOpen(false);
            }}
            className="w-full border-t border-[#252b26] px-3 py-2 text-left text-xs font-medium text-[#5bc98c] hover:bg-[#18221b]"
          >
            + Add Custom Quality
          </button>
        </div>
      )}

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={handleAddCustom}
            className="w-full max-w-sm rounded-xl border border-[#2d362f] bg-[#111512] p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-white">Add Custom Gold Quality</h3>
            {err && <p className="text-xs text-red-400">{err}</p>}
            <div>
              <label className="block text-xs text-neutral-400">Quality / Purity *</label>
              <input
                type="text"
                required
                placeholder="e.g. 21K (875)"
                className={inputClass}
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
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
