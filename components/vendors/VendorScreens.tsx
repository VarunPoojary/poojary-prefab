"use client";

import { Plus, X } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { EmptyState, ErrorList, LoadingRows, PageContainer, PageHeader } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { Button, Card, NumberField, Select, TextArea, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { INDIAN_STATES } from "@/lib/crm/config";
import { vendorRepo } from "@/lib/vendors";
import { useVendor, useVendorAccess, useVendorMutation } from "@/lib/vendors/hooks";
import type { Vendor, VendorContact, VendorContactRole, VendorInput } from "@/lib/vendors/types";
import { CategoryPicker, DuplicateNotice, Stars, issuesOf, useVendorDuplicates } from "./bits";

const ROLES: { value: VendorContactRole; label: string }[] = [
  { value: "sales", label: "Sales" },
  { value: "accounts", label: "Accounts" },
  { value: "owner", label: "Owner" },
  { value: "other", label: "Other" },
];

const newContact = (primary: boolean): VendorContact => ({ id: "", name: "", role: "sales", phone: "", email: "", primary });

const blank = (): VendorInput => ({
  name: "",
  categories: [],
  supplies: "",
  contacts: [newContact(true)],
  address: "",
  city: "",
  state: "Maharashtra",
  gstin: "",
  pan: "",
  bank: null,
  creditDays: null,
  rating: null,
  ratingNote: "",
  notes: "",
});

const toInput = (v: Vendor): VendorInput => ({
  name: v.name,
  categories: v.categories,
  supplies: v.supplies,
  contacts: v.contacts.length ? v.contacts : [newContact(true)],
  address: v.address,
  city: v.city,
  state: v.state,
  gstin: v.gstin,
  pan: v.pan,
  bank: v.bank,
  creditDays: v.creditDays,
  rating: v.rating,
  ratingNote: v.ratingNote,
  notes: v.notes,
});

export const NewVendorScreen = () => <VendorEditScreen mode="new" />;
export const EditVendorScreen = () => <VendorEditScreen mode="edit" />;

function VendorEditScreen({ mode }: { mode: "new" | "edit" }) {
  const { id } = useParams<{ id?: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data: access } = useVendorAccess();
  const { data, error, isPending } = useVendor(mode === "edit" ? id : null);
  if (access && !access.canEdit) return <PageContainer><EmptyState title="Your role doesn't include the Vendors page." /></PageContainer>;
  if (mode === "edit" && error) return <PageContainer><EmptyState title="Vendor not found." /></PageContainer>;
  if (mode === "edit" && isPending) return <PageContainer><LoadingRows /></PageContainer>;
  return (
    <PageContainer>
      <PageHeader back={mode === "edit" ? { href: `/vendors/${id}`, label: data?.name ?? "Vendor" } : { href: "/vendors", label: "Vendors" }} title={mode === "edit" ? `Edit ${data?.name}` : "New vendor"} />
      <VendorForm
        initial={mode === "edit" ? data : undefined}
        canSeeMoney={!!access?.canSeeMoney}
        onCancel={() => router.back()}
        onSaved={(v) => {
          toast(mode === "edit" ? "Vendor saved" : `${v.name} added as ${v.code}`);
          router.push(`/vendors/${v.id}`);
        }}
      />
    </PageContainer>
  );
}

/** Full add / edit form: vendor, contacts, address & tax, payment (PAN and bank only for people who pay), rating. */
export function VendorForm({ initial, canSeeMoney, onSaved, onCancel }: { initial?: Vendor; canSeeMoney: boolean; onSaved: (v: Vendor) => void; onCancel: () => void }) {
  const [f, setF] = useState<VendorInput>(() => (initial ? toInput(initial) : blank()));
  const [issues, setIssues] = useState<string[]>([]);
  const [confirmDup, setConfirmDup] = useState(false);
  const set = <K extends keyof VendorInput>(k: K, v: VendorInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const matches = useVendorDuplicates({ name: f.name, gstin: f.gstin, phones: f.contacts.map((c) => c.phone) }, initial?.id);
  const hard = matches.some((m) => m.hard);
  const save = useVendorMutation(() => (initial ? vendorRepo.update(initial.id, f) : vendorRepo.create(f)));
  const bank = f.bank ?? { accountName: "", accountNumber: "", ifsc: "", bankName: "" };
  const setBank = (k: keyof typeof bank, v: string) => set("bank", { ...bank, [k]: v });
  const setContact = (i: number, patch: Partial<VendorContact>) => set("contacts", f.contacts.map((c, j) => (j === i ? { ...c, ...patch } : patch.primary ? { ...c, primary: false } : c)));

  const submit = () => {
    if (hard && !confirmDup && !initial) return setConfirmDup(true);
    setIssues([]);
    save.mutate(undefined, { onSuccess: onSaved, onError: (e) => setIssues(issuesOf(e)) });
  };

  return (
    <div className="space-y-4">
      <Card title="Vendor">
        <div className="space-y-4">
          <TextField label="Vendor / company name" required value={f.name} onChange={(v) => set("name", v)} placeholder="e.g. Lloyd Insulations" />
          <CategoryPicker value={f.categories} onChange={(v) => set("categories", v)} required />
          <TextField label="What they supply" value={f.supplies} onChange={(v) => set("supplies", v)} placeholder="e.g. PUF panels, rock wool, flashing" hint="Searchable – helps find who sells what." />
          <DuplicateNotice matches={matches} />
        </div>
      </Card>

      <Card title="Contact persons" actions={<Button size="sm" onClick={() => set("contacts", [...f.contacts, newContact(!f.contacts.length)])}><Icon icon={Plus} size={14} />Add contact</Button>}>
        <div className="space-y-3">
          {f.contacts.map((c, i) => (
            <div key={i} className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-[1.4fr_0.9fr_1fr_1.3fr_auto]">
              <TextField label="Name" value={c.name} onChange={(v) => setContact(i, { name: v })} />
              <Select label="Role" value={c.role} onChange={(v) => setContact(i, { role: v })} options={ROLES} />
              <TextField label="Mobile" value={c.phone} onChange={(v) => setContact(i, { phone: v })} placeholder="98765 43210" />
              <TextField label="Email" value={c.email} onChange={(v) => setContact(i, { email: v })} />
              <div className="flex items-end gap-2 pb-1">
                <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-600">
                  <input type="radio" name="primary-contact" className="accent-red-700" checked={c.primary} onChange={() => setContact(i, { primary: true })} />
                  Primary
                </label>
                <button type="button" aria-label={`Remove contact ${i + 1}`} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-red-700" onClick={() => set("contacts", f.contacts.filter((_, j) => j !== i))}>
                  <Icon icon={X} size={14} />
                </button>
              </div>
            </div>
          ))}
          {!f.contacts.length ? <p className="text-sm text-slate-500">No contact persons.</p> : null}
        </div>
      </Card>

      <Card title="Address & tax">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextArea className="sm:col-span-2" label="Address" rows={2} value={f.address} onChange={(v) => set("address", v)} />
          <TextField label="City" value={f.city} onChange={(v) => set("city", v)} />
          <Select label="State" value={f.state} onChange={(v) => set("state", v)} options={[{ value: "", label: "Choose…" }, ...INDIAN_STATES.map((s) => ({ value: s, label: s }))]} />
          <TextField label="GSTIN" value={f.gstin} onChange={(v) => set("gstin", v.toUpperCase())} placeholder="27AABCP1234F1Z5" />
          {canSeeMoney ? <TextField label="PAN" value={f.pan} onChange={(v) => set("pan", v.toUpperCase())} placeholder="AABCP1234F" hint={f.gstin.length === 15 && !f.pan ? "Leave empty or copy characters 3–12 of the GSTIN." : undefined} /> : null}
        </div>
      </Card>

      <Card title="Payment" description={canSeeMoney ? "Bank details are seen only by people who pay vendors (Admin and roles with the Expenses page)." : undefined}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <NumberField label="Credit days" value={f.creditDays} onChange={(v) => set("creditDays", v === null ? null : Math.round(v))} suffix="days" hint="Bills are due this many days after the bill date (0 = immediately)." />
          <div className="hidden sm:block" />
          {canSeeMoney ? (
            <>
              <TextField label="Name on the account" value={bank.accountName} onChange={(v) => setBank("accountName", v)} />
              <TextField label="Bank" value={bank.bankName} onChange={(v) => setBank("bankName", v)} placeholder="e.g. HDFC Bank, Chakan" />
              <TextField label="Account number" value={bank.accountNumber} onChange={(v) => setBank("accountNumber", v)} />
              <TextField label="IFSC" value={bank.ifsc} onChange={(v) => setBank("ifsc", v.toUpperCase())} placeholder="HDFC0001234" />
            </>
          ) : null}
        </div>
      </Card>

      <Card title="Rating & notes">
        <div className="space-y-3">
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-slate-700">Rating</p>
            <Stars value={f.rating} onChange={(v) => set("rating", v)} />
          </div>
          <TextField label="Why this rating (optional)" value={f.ratingNote} onChange={(v) => set("ratingNote", v)} placeholder="e.g. Good quality, often late" />
          <TextArea label="Notes" rows={3} value={f.notes} onChange={(v) => set("notes", v)} />
        </div>
      </Card>

      <ErrorList issues={issues} />
      {hard && confirmDup ? <p className="text-sm text-amber-900">This vendor may already be on the list (see above). Press <b>Save anyway</b> to add it as a separate vendor.</p> : null}
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="primary" disabled={save.isPending} onClick={submit}>
          {save.isPending ? "Saving…" : hard && confirmDup && !initial ? "Save anyway" : initial ? "Save vendor" : "Add vendor"}
        </Button>
      </div>
    </div>
  );
}
