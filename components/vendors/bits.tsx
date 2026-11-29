"use client";

import { Plus, Star } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorList, SearchSelect, useDebounced } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { Button, Label, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/overlays";
import { formatPhone } from "@/lib/crm/rules";
import { useList } from "@/lib/settings/hooks";
import { vendorRepo } from "@/lib/vendors";
import { useVendorAccess, useVendorMutation, useVendorSearch } from "@/lib/vendors/hooks";
import { primaryContact } from "@/lib/vendors/rules";
import type { Vendor, VendorDuplicate } from "@/lib/vendors/types";

export const issuesOf = (e: unknown) => (e && typeof e === "object" && "issues" in e ? (e as { issues: string[] }).issues : [e instanceof Error ? e.message : String(e)]);

/** Toggle chips for picking several categories. */
export function CategoryPicker({ value, onChange, label = "Categories", required }: { value: string[]; onChange: (v: string[]) => void; label?: string; required?: boolean }) {
  const cats = useList("vendorCategories");
  return (
    <div>
      <Label required={required}>{label}</Label>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {cats.items.map((c) => {
          const on = value.includes(c.value);
          return (
            <button
              key={c.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((x) => x !== c.value) : [...value, c.value])}
              className={`h-8 rounded-full border px-3 text-xs font-medium transition-colors ${on ? "border-red-900 bg-red-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
            >
              {c.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CategoryChips({ values }: { values: string[] }) {
  const cats = useList("vendorCategories");
  if (!values.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {values.map((v) => (
        <span key={v} className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
          {cats.label(v)}
        </span>
      ))}
    </span>
  );
}

/** 1–5 stars; read-only when no onChange. */
export function Stars({ value, onChange, size = 14 }: { value: number | null; onChange?: (v: number | null) => void; size?: number }) {
  if (!onChange) {
    if (!value) return <span className="text-xs text-slate-400">Not rated</span>;
    return (
      <span className="inline-flex items-center gap-0.5" aria-label={`${value} of 5 stars`} title={`${value} of 5`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <Icon key={i} icon={Star} size={size} className={i <= value ? "fill-amber-400 text-amber-500" : "text-slate-300"} />
        ))}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((i) => (
        <button key={i} type="button" role="radio" aria-checked={value === i} aria-label={`${i} star${i === 1 ? "" : "s"}`} onClick={() => onChange(value === i ? null : i)} className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-100">
          <Icon icon={Star} size={18} className={value && i <= value ? "fill-amber-400 text-amber-500" : "text-slate-300"} />
        </button>
      ))}
      {value ? (
        <button type="button" className="ml-1 text-xs text-slate-500 hover:underline" onClick={() => onChange(null)}>
          Clear
        </button>
      ) : null}
    </span>
  );
}

const WHY: Record<VendorDuplicate["why"], string> = { gstin: "same GSTIN", phone: "same phone number", name: "similar name" };

/** "Already on the list?" warning with a link (and, in pickers, a button to use the existing vendor). */
export function DuplicateNotice({ matches, onUse }: { matches: VendorDuplicate[]; onUse?: (vendorId: string) => void }) {
  if (!matches.length) return null;
  const hard = matches.some((m) => m.hard);
  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${hard ? "border-amber-300 bg-amber-50 text-amber-950" : "border-slate-200 bg-slate-50 text-slate-700"}`} data-testid="vendor-duplicates">
      <p className="font-medium">{hard ? "This vendor may already be on the list:" : "Similar vendors on the list:"}</p>
      <ul className="mt-1 space-y-1">
        {matches.slice(0, 4).map((m) => (
          <li key={m.vendorId} className="flex flex-wrap items-center gap-x-2">
            <Link href={`/vendors/${m.vendorId}`} target="_blank" className="font-medium hover:underline">
              {m.name}
            </Link>
            <span className="text-xs text-slate-500">
              {m.code} · {WHY[m.why]}
            </span>
            {onUse ? (
              <button type="button" className="text-xs font-medium text-red-800 hover:underline" onClick={() => onUse(m.vendorId)}>
                Use this vendor
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Live duplicate check while a vendor is being entered. */
export function useVendorDuplicates(input: { name: string; gstin: string; phones: string[] }, excludeId?: string) {
  const key = JSON.stringify(input);
  const debounced = useDebounced(key, 400);
  const [matches, setMatches] = useState<VendorDuplicate[]>([]);
  useEffect(() => {
    const i = JSON.parse(debounced) as typeof input;
    if (!i.name.trim() && !i.gstin.trim() && !i.phones.some((p) => p.trim())) return;
    let alive = true;
    vendorRepo
      .checkDuplicates(i, excludeId)
      .then((m) => alive && setMatches(m))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [debounced, excludeId]);
  const empty = (() => {
    const i = JSON.parse(key) as typeof input;
    return !i.name.trim() && !i.gstin.trim() && !i.phones.some((p) => p.trim());
  })();
  return empty ? [] : matches;
}

/** "+ Add new vendor" from a purchase or expense: name, categories, phone, GSTIN, city. */
export function QuickVendorDialog({ initialName, onClose, onCreated }: { initialName: string; onClose: () => void; onCreated: (v: Vendor) => void }) {
  const toast = useToast();
  const [name, setName] = useState(initialName);
  const [categories, setCategories] = useState<string[]>([]);
  const [phone, setPhone] = useState("");
  const [gstin, setGstin] = useState("");
  const [city, setCity] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [confirmDup, setConfirmDup] = useState(false);
  const matches = useVendorDuplicates({ name, gstin, phones: [phone] });
  const create = useVendorMutation(() => vendorRepo.quickCreate({ name, categories, phone, gstin, city }));
  const hard = matches.some((m) => m.hard);
  const save = () => {
    if (hard && !confirmDup) return setConfirmDup(true);
    create.mutate(undefined, {
      onSuccess: (v) => {
        toast(`${v.name} added as ${v.code}`);
        onCreated(v);
        onClose();
      },
      onError: (e) => setIssues(issuesOf(e)),
    });
  };
  const pickExisting = async (id: string) => {
    try {
      onCreated(await vendorRepo.get(id));
      onClose();
    } catch (e) {
      setIssues(issuesOf(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Add new vendor"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={create.isPending} onClick={save}>
            {create.isPending ? "Saving…" : hard && confirmDup ? "Save anyway" : "Add vendor"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <TextField label="Vendor name" required value={name} onChange={setName} placeholder="e.g. Shree Building Materials" />
        <CategoryPicker value={categories} onChange={setCategories} required />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField label="Mobile (optional)" value={phone} onChange={setPhone} placeholder="98765 43210" />
          <TextField label="City (optional)" value={city} onChange={setCity} />
        </div>
        <TextField label="GSTIN (optional)" value={gstin} onChange={(v) => setGstin(v.toUpperCase())} placeholder="27AABCP1234F1Z5" />
        <DuplicateNotice matches={matches} onUse={(id) => void pickExisting(id)} />
        {hard && confirmDup ? <p className="text-xs text-amber-900">Press Save anyway to add it as a separate vendor.</p> : null}
        <p className="text-xs text-slate-500">Contacts, bank details, payment terms and documents can be added later on the Vendors page.</p>
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}

export interface PickedVendor {
  vendorId: string | null;
  name: string;
}

/**
 * Vendor field of a purchase / expense: search the Vendors list, or add a new vendor. With `allowFreeText` a typed
 * name can be used as a one-off payee (e.g. "Casual workers (cash)").
 */
export function VendorPicker({
  value,
  onChange,
  label = "Vendor",
  required,
  allowFreeText,
  placeholder = "Search vendors by name, phone, GSTIN or what they supply…",
}: {
  value: PickedVendor;
  onChange: (v: PickedVendor) => void;
  label?: string;
  required?: boolean;
  allowFreeText?: boolean;
  placeholder?: string;
}) {
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const q = useDebounced(query, 200);
  const { data: access } = useVendorAccess();
  const { data: results = [], isFetching } = useVendorSearch(q, !value.vendorId && !value.name);
  const cats = useList("vendorCategories");
  const FREE = "__free__";
  const ADD = "__add__";

  const selected = value.vendorId ? value.name : value.name ? `${value.name} (one-off payee, not on the Vendors list)` : "";
  const options = [
    ...results.map((v) => {
      const p = primaryContact(v);
      return {
        value: v.id,
        label: v.name,
        sub: [v.code, v.categories.map(cats.label).join(", "), v.city, p?.phone ? formatPhone(p.phone) : ""].filter(Boolean).join(" · "),
      };
    }),
    ...(allowFreeText && query.trim() ? [{ value: FREE, label: `Use “${query.trim()}” as a one-off payee`, sub: "Not added to the Vendors list" }] : []),
    ...(access?.canQuickAdd ? [{ value: ADD, label: query.trim() ? `+ Add “${query.trim()}” as a new vendor` : "+ Add new vendor", sub: "" }] : []),
  ];

  return (
    <div data-testid="vendor-picker">
      <SearchSelect
        label={label ? `${label}${required ? " *" : ""}` : undefined}
        placeholder={placeholder}
        query={query}
        onQuery={setQuery}
        loading={isFetching}
        options={options}
        emptyText="No vendor found"
        selectedLabel={selected || undefined}
        onClear={() => {
          onChange({ vendorId: null, name: "" });
          setQuery(value.vendorId ? "" : value.name);
        }}
        onSelect={(id) => {
          if (id === FREE) return onChange({ vendorId: null, name: query.trim() });
          if (id === ADD) return setAdding(query.trim());
          const v = results.find((x) => x.id === id);
          if (v) onChange({ vendorId: v.id, name: v.name });
        }}
        footer={
          access?.canView ? (
            <Link href="/vendors" target="_blank" className="flex items-center gap-1 px-1 text-xs text-slate-500 hover:text-slate-900">
              <Icon icon={Plus} size={12} />
              Open the Vendors page (new tab)
            </Link>
          ) : undefined
        }
      />
      {adding !== null ? (
        <QuickVendorDialog
          initialName={adding}
          onClose={() => setAdding(null)}
          onCreated={(v) => {
            onChange({ vendorId: v.id, name: v.name });
            setQuery("");
          }}
        />
      ) : null}
    </div>
  );
}
