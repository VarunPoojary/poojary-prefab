"use client";

import { useMemo, useState } from "react";
import { ErrorList } from "@/components/crm/ui";
import { BillPicker } from "@/components/expenses/bits";
import { useToast } from "@/components/Providers";
import { Button, NumberField, Select, TextArea, TextField } from "@/components/ui/fields";
import { Modal } from "@/components/ui/overlays";
import { useClients } from "@/lib/crm/hooks";
import type { PhotoRef } from "@/lib/files/types";
import { inventoryRepo } from "@/lib/inventory";
import { useInventoryMutation } from "@/lib/inventory/hooks";
import { STORE, TXN_KIND, TXN_LABELS, balances, placeFromKey, placeKey, projectUsage, storeQty } from "@/lib/inventory/rules";
import type { InventoryData, InventoryItem, InventoryTxn, ItemInput, ItemKind, Place, TxnLine, TxnType } from "@/lib/inventory/types";
import { todayIso } from "@/lib/projects/rules";
import { useList } from "@/lib/settings/hooks";
import { VendorPicker, type PickedVendor } from "@/components/vendors/bits";
import { issuesOf, LineEditor, type Labels } from "./bits";

/* ---------- item ---------- */

function ItemFields({ value, onChange }: { value: ItemInput; onChange: (v: ItemInput) => void }) {
  const categories = useList("inventoryCategories");
  const units = useList("inventoryUnits");
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <TextField label="Name" required value={value.name} onChange={(name) => onChange({ ...value, name })} placeholder={value.kind === "permanent" ? "e.g. Drilling machine" : "e.g. PUF panel"} className="sm:col-span-2" />
      <TextField label="Size / model (optional)" value={value.spec} onChange={(spec) => onChange({ ...value, spec })} placeholder={value.kind === "permanent" ? "e.g. Bosch GSB 13 RE" : "e.g. 50 mm, 1 m wide"} className="sm:col-span-2" />
      <Select label="Category" value={value.category} onChange={(category) => onChange({ ...value, category })} options={[{ value: "", label: "Choose…" }, ...categories.items.map((c) => ({ value: c.value, label: c.label }))]} />
      <Select label="Unit" value={value.unit} onChange={(unit) => onChange({ ...value, unit })} options={[{ value: "", label: "Choose…" }, ...units.items.map((c) => ({ value: c.value, label: c.label }))]} />
      {value.kind === "variable" ? (
        <NumberField label="Minimum stock (optional)" hint="Warn when the store has less than this." value={value.minStock} onChange={(minStock) => onChange({ ...value, minStock })} className="sm:col-span-2" />
      ) : null}
    </div>
  );
}

const blankItem = (kind: ItemKind): ItemInput => ({ kind, name: "", category: kind === "permanent" ? "tools" : "", unit: "nos", spec: "", minStock: null });

/** Create a new item, or edit / archive an existing one. */
export function ItemDialog({ kind, item, onClose, onCreated }: { kind: ItemKind; item?: InventoryItem; onClose: () => void; onCreated?: (i: InventoryItem) => void }) {
  const toast = useToast();
  const [v, setV] = useState<ItemInput>(item ? { kind: item.kind, name: item.name, category: item.category, unit: item.unit, spec: item.spec, minStock: item.minStock } : blankItem(kind));
  const [issues, setIssues] = useState<string[]>([]);
  const save = useInventoryMutation((x: ItemInput) => (item ? inventoryRepo.updateItem(item.id, { name: x.name, category: x.category, unit: x.unit, spec: x.spec, minStock: x.minStock }) : inventoryRepo.createItem(x)));
  const archive = useInventoryMutation((archived: boolean) => inventoryRepo.updateItem(item!.id, { archived }));
  return (
    <Modal
      open
      onClose={onClose}
      title={item ? `Edit ${item.code}` : kind === "permanent" ? "New tool or equipment" : "New material"}
      footer={
        <>
          {item ? (
            <Button
              variant="ghost"
              onClick={() =>
                archive.mutate(!item.archived, {
                  onSuccess: () => {
                    toast(item.archived ? "Item restored" : "Item archived");
                    onClose();
                  },
                  onError: (e) => setIssues(issuesOf(e)),
                })
              }
            >
              {item.archived ? "Restore" : "Archive"}
            </Button>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={save.isPending}
            onClick={() =>
              save.mutate(v, {
                onSuccess: (i) => {
                  toast(item ? "Item saved" : `${i.name} added as ${i.code}`);
                  onCreated?.(i);
                  onClose();
                },
                onError: (e) => setIssues(issuesOf(e)),
              })
            }
          >
            {item ? "Save" : "Add item"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ItemFields value={v} onChange={setV} />
        {!item && kind === "permanent" ? <p className="text-xs text-slate-500">Then use Add units to record how many there are and where.</p> : null}
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}

/* ---------- transactions ---------- */

type Line = TxnLine & { key: string };

const TITLES: Record<TxnType, string> = {
  purchase: "Purchase",
  sale: "Sell",
  issue: "Issue to project",
  return: "Return to store",
  adjust: "Adjust store stock",
  add: "Add units",
  move: "Move tools",
  write_off: "Write off",
};

const SAVE: Record<TxnType, string> = {
  purchase: "Save purchase",
  sale: "Save sale",
  issue: "Issue",
  return: "Save return",
  adjust: "Save adjustment",
  add: "Add units",
  move: "Save move",
  write_off: "Write off",
};

export interface TxnStart {
  type: TxnType;
  itemId?: string;
  projectId?: string;
  from?: Place;
  to?: Place;
}

/**
 * One dialog for every kind of entry. The fields follow the type: a purchase asks where it goes and from whom, a sale
 * who bought it, a move from where to where and when it comes back.
 */
export function TxnDialog({ start, data, L, onClose }: { start: TxnStart; data: InventoryData; L: Labels; onClose: () => void }) {
  const toast = useToast();
  const { type } = start;
  const kind = TXN_KIND[type];
  const reasons = useList("inventoryReasons");
  const { data: clients } = useClients({ active: "active", pageSize: 500 });
  const [date, setDate] = useState(todayIso());
  const [lines, setLines] = useState<Line[]>([{ key: "l0", itemId: start.itemId ?? "", qty: 0 }]);
  const [dest, setDest] = useState<"store" | "project">(start.projectId && type === "purchase" ? "project" : "store");
  const [projectId, setProjectId] = useState(start.projectId ?? "");
  const [fromKey, setFromKey] = useState(start.from ? placeKey(start.from) : type === "move" || type === "write_off" ? "factory" : "");
  const [toKey, setToKey] = useState(start.to ? placeKey(start.to) : type === "add" ? "factory" : "");
  const [party, setParty] = useState("");
  const [vendor, setVendor] = useState<PickedVendor>({ vendorId: null, name: "" });
  const [clientId, setClientId] = useState("");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [bill, setBill] = useState<PhotoRef | null>(null);
  const [expectedReturn, setExpectedReturn] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const [newItem, setNewItem] = useState(false);
  const record = useInventoryMutation((t: Parameters<typeof inventoryRepo.record>[0]) => inventoryRepo.record(t));

  const open = data.projects.filter((p) => p.status === "active" || p.status === "on_hold");
  const b = useMemo(() => balances(data.txns), [data.txns]);
  const usage = useMemo(() => (projectId ? projectUsage(data.txns, projectId) : []), [data.txns, projectId]);
  const placeOptions = (forFrom: boolean) => {
    const sites = forFrom
      ? data.projects.filter((p) => [...b].some(([k, q]) => q > 0 && k.endsWith(`|site:${p.id}`)))
      : open;
    return [
      { value: "factory", label: "Factory" },
      { value: "office", label: "Office" },
      { value: "repair", label: "Under repair" },
      ...sites.map((p) => ({ value: `site:${p.id}`, label: `Site: ${p.code} · ${p.name}` })),
    ];
  };
  const available = (itemId: string): number | null => {
    if (type === "sale" || type === "issue") return storeQty(b, itemId);
    if (type === "adjust") return storeQty(b, itemId);
    if (type === "move" || type === "write_off") return fromKey ? (b.get(`${itemId}|${fromKey}`) ?? 0) : null;
    if (type === "return") return usage.find((u) => u.itemId === itemId)?.net ?? 0;
    return null;
  };
  const toSite = toKey.startsWith("site:");

  // Purchases and returns to the vendor name a vendor from the Vendors list.
  const vendorEntry = type === "purchase" || (type === "adjust" && reason === "returned_vendor");
  const submit = () => {
    const sale = type === "sale" && clientId ? clients?.items.find((c) => c.id === clientId) : undefined;
    const t = {
      type,
      date,
      lines: lines.filter((l) => l.itemId || l.qty).map(({ itemId, qty }) => ({ itemId, qty })),
      from: type === "move" || type === "write_off" ? (fromKey ? placeFromKey(fromKey) : null) : null,
      to:
        type === "purchase"
          ? dest === "store"
            ? STORE
            : projectId
              ? ({ kind: "site", projectId } as Place)
              : null
          : type === "add" || type === "move"
            ? toKey
              ? placeFromKey(toKey)
              : null
            : null,
      projectId: type === "issue" || type === "return" || (type === "purchase" && dest === "project") ? projectId || null : null,
      party: sale ? sale.name : vendorEntry ? vendor.name : party,
      vendorId: vendorEntry ? vendor.vendorId : null,
      clientId: sale ? sale.id : null,
      reference,
      reason,
      note,
      attachment: bill,
      expectedReturn: type === "move" && toSite ? expectedReturn || null : null,
    };
    record.mutate(t, {
      onSuccess: (x: InventoryTxn) => {
        toast(`${TXN_LABELS[type]} saved as ${x.code}`);
        onClose();
      },
      onError: (e) => setIssues(issuesOf(e)),
    });
  };

  const projectSelect = (label: string) => (
    <Select label={label} value={projectId} onChange={setProjectId} options={[{ value: "", label: "Choose project…" }, ...open.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))]} />
  );
  const reasonSelect = <Select label="Reason" value={reason} onChange={setReason} options={[{ value: "", label: "Choose…" }, ...reasons.items.map((r) => ({ value: r.value, label: r.label }))]} />;

  return (
    <>
      <Modal
        open
        wide
        onClose={onClose}
        title={TITLES[type]}
        footer={
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={record.isPending} onClick={submit}>
              {record.isPending ? "Saving…" : SAVE[type]}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField label="Date" type="date" required value={date} onChange={setDate} />
            {type === "purchase" ? (
              <div>
                <p className="mb-1.5 text-[13px] font-medium text-slate-700">Goes to</p>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-sm" role="radiogroup" aria-label="Goes to">
                  {(
                    [
                      ["store", "Into store"],
                      ["project", "Straight to a project"],
                    ] as const
                  ).map(([k, l]) => (
                    <button key={k} type="button" role="radio" aria-checked={dest === k} onClick={() => setDest(k)} className={`h-8 rounded-md font-medium ${dest === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {type === "purchase" && dest === "project" ? projectSelect("Project it was bought for") : null}
            {type === "issue" ? projectSelect("Issue to project") : null}
            {type === "return" ? projectSelect("Returned from project") : null}
            {type === "move" || type === "write_off" ? <Select label={type === "move" ? "From" : "Where they were"} value={fromKey} onChange={setFromKey} options={placeOptions(true)} /> : null}
            {type === "move" || type === "add" ? <Select label={type === "move" ? "To" : "Where they are"} value={toKey} onChange={setToKey} options={[{ value: "", label: "Choose…" }, ...placeOptions(false)]} /> : null}
            {type === "move" && toSite ? <TextField label="Expected back by (optional)" hint="Leave empty if there is no return date yet." type="date" value={expectedReturn} onChange={setExpectedReturn} /> : null}
            {type === "purchase" ? <VendorPicker label="Vendor" required value={vendor} onChange={setVendor} /> : null}
            {type === "sale" ? (
              <Select
                label="Buyer"
                value={clientId}
                onChange={setClientId}
                options={[{ value: "", label: "Other buyer (type the name)" }, ...(clients?.items ?? []).map((c) => ({ value: c.id, label: c.name }))]}
              />
            ) : null}
            {type === "sale" && !clientId ? <TextField label="Buyer name" required value={party} onChange={setParty} /> : null}
            {type === "adjust" || type === "write_off" ? reasonSelect : null}
            {type === "adjust" && reason === "returned_vendor" ? <VendorPicker label="Returned to vendor" required value={vendor} onChange={setVendor} /> : null}
            {type !== "adjust" && type !== "write_off" ? (
              <TextField
                label={type === "purchase" ? "Bill number" : type === "sale" ? "Invoice number" : "Challan / reference (optional)"}
                value={reference}
                onChange={setReference}
              />
            ) : null}
          </div>

          <LineEditor kind={kind} items={data.items} lines={lines} onChange={setLines} L={L} available={available} signed={type === "adjust"} onNewItem={type === "purchase" || type === "add" ? () => setNewItem(true) : undefined} />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {type !== "adjust" && type !== "write_off" ? (
              <TextField
                label={type === "purchase" ? "Purpose" : type === "sale" ? "Reason for the sale" : "Purpose"}
                value={reason}
                onChange={setReason}
                placeholder={type === "purchase" ? "e.g. Roofing for Nagpur, monthly stock" : type === "issue" ? "e.g. Wall cladding" : ""}
              />
            ) : null}
            {type === "purchase" || type === "sale" ? <BillPicker bill={bill} onChange={setBill} /> : null}
          </div>
          <TextArea label="Note (optional)" value={note} onChange={setNote} rows={2} />
          <ErrorList issues={issues} />
        </div>
      </Modal>
      {newItem ? (
        <ItemDialog
          kind={kind}
          onClose={() => setNewItem(false)}
          onCreated={(i) => setLines((ls) => [...ls.filter((l) => l.itemId || l.qty), { key: `n${i.id}`, itemId: i.id, qty: 0 }])}
        />
      ) : null}
    </>
  );
}

/** Admin: cancel an entry with a reason. */
export function CancelTxnDialog({ t, onClose }: { t: InventoryTxn; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const cancel = useInventoryMutation((r: string) => inventoryRepo.cancel(t.id, r));
  return (
    <Modal
      open
      onClose={onClose}
      title={`Cancel ${t.code}`}
      footer={
        <>
          <Button onClick={onClose}>Keep it</Button>
          <Button
            variant="danger"
            disabled={cancel.isPending}
            onClick={() =>
              cancel.mutate(reason, {
                onSuccess: () => {
                  toast(`${t.code} cancelled`);
                  onClose();
                },
                onError: (e) => setIssues(issuesOf(e)),
              })
            }
          >
            Cancel entry
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">The entry stays in the timeline, struck through, and stops counting in the balances.</p>
        <TextField label="Reason" required value={reason} onChange={setReason} placeholder="e.g. Entered twice" />
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}
