"use client";

import { ArrowRightLeft, Ban, PackageMinus, PackagePlus, Plus, ShoppingCart, SlidersHorizontal, Trash2, Truck, Undo2, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useUserName } from "@/components/crm/ui";
import { FileLink } from "@/components/files/Files";
import { Button, NumberField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { formatDate } from "@/lib/format";
import { TXN_LABELS, fmtQty, placeLabel } from "@/lib/inventory/rules";
import type { InventoryItem, InventoryTxn, ItemKind, TxnLine, TxnType } from "@/lib/inventory/types";
import { useList } from "@/lib/settings/hooks";

export const TXN_ICONS: Record<TxnType, LucideIcon> = {
  purchase: ShoppingCart,
  sale: PackageMinus,
  issue: Truck,
  return: Undo2,
  adjust: SlidersHorizontal,
  add: PackagePlus,
  move: ArrowRightLeft,
  write_off: Trash2,
};

export const issuesOf = (e: unknown): string[] => {
  const issues = (e as { issues?: unknown })?.issues;
  return Array.isArray(issues) ? (issues as string[]) : [e instanceof Error ? e.message : String(e)];
};

export type ProjectRef = { id: string; code: string; name: string; status: string };

/** Lookups every inventory screen needs: item by id, unit / category labels, project names. */
export function useInventoryLabels(items: InventoryItem[], projects: ProjectRef[]) {
  const units = useList("inventoryUnits");
  const categories = useList("inventoryCategories");
  const reasons = useList("inventoryReasons");
  return useMemo(() => {
    const byId = new Map(items.map((i) => [i.id, i]));
    const pById = new Map(projects.map((p) => [p.id, p]));
    const projectName = (id: string) => pById.get(id)?.name ?? "Unknown project";
    return {
      item: (id: string) => byId.get(id),
      unit: (i: InventoryItem | undefined) => (i ? units.label(i.unit) : ""),
      category: (v: string) => categories.label(v),
      reason: (v: string) => reasons.label(v),
      project: (id: string | null) => (id ? pById.get(id) : undefined),
      projectName,
      place: (p: InventoryTxn["from"]) => placeLabel(p, projectName),
    };
  }, [items, projects, units, categories, reasons]);
}

export type Labels = ReturnType<typeof useInventoryLabels>;

/** One line of the timeline: what happened, where, why, who. */
export function TxnRow({ t, L, canCancel, onCancel, compact }: { t: InventoryTxn; L: Labels; canCancel?: boolean; onCancel?: (t: InventoryTxn) => void; compact?: boolean }) {
  const userName = useUserName();
  const p = L.project(t.projectId);
  const route =
    t.type === "purchase"
      ? t.to?.kind === "site"
        ? `Straight to ${L.place(t.to)}`
        : "Into store"
      : t.type === "sale"
        ? "From store"
        : t.type === "issue"
          ? `Store → ${L.place(t.to)}`
          : t.type === "return"
            ? `${L.place(t.from)} → store`
            : t.type === "move"
              ? `${L.place(t.from)} → ${L.place(t.to)}`
              : t.type === "add"
                ? `At ${L.place(t.to)}`
                : t.type === "write_off"
                  ? `At ${L.place(t.from)}`
                  : "Store";
  const why = t.type === "adjust" || t.type === "write_off" ? L.reason(t.reason) : t.reason;
  return (
    <li className={`py-3 ${t.cancelled ? "opacity-60" : ""}`} data-testid="inv-txn">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
          <Icon icon={TXN_ICONS[t.type]} size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <span className={`text-sm font-medium text-slate-900 ${t.cancelled ? "line-through" : ""}`}>
              {TXN_LABELS[t.type]} <span className="ref-code text-xs font-normal text-slate-500">{t.code}</span>
            </span>
            <span className="text-xs text-slate-500">{formatDate(t.date)}</span>
          </div>
          <p className="text-xs text-slate-600">
            {route}
            {t.party ? ` · ${t.type === "purchase" ? "from" : "to"} ` : ""}
            {t.party && t.vendorId ? (
              <Link href={`/vendors/${t.vendorId}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>
                {t.party}
              </Link>
            ) : (
              t.party
            )}
            {t.reference ? ` · ${t.reference}` : ""}
            {t.expectedReturn ? ` · due back ${formatDate(t.expectedReturn)}` : ""}
          </p>
          <ul className={`mt-1 text-sm text-slate-800 ${t.cancelled ? "line-through" : ""}`}>
            {t.lines.map((l) => {
              const it = L.item(l.itemId);
              return (
                <li key={l.itemId} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{it?.name ?? "Deleted item"}</span>
                  <span className="shrink-0 tabular-nums">
                    {l.qty > 0 && t.type === "adjust" ? "+" : ""}
                    {fmtQty(l.qty)} {L.unit(it)}
                  </span>
                </li>
              );
            })}
          </ul>
          {!compact && (why || t.note) ? <p className="mt-1 text-xs text-slate-600">{[why, t.note].filter(Boolean).join(" – ")}</p> : null}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <span>{userName(t.by)}</span>
            {p && !compact ? (
              <Link href={`/projects/${p.id}/inventory`} className="hover:text-slate-900 hover:underline">
                {p.code}
              </Link>
            ) : null}
            {t.attachment ? <FileLink file={{ fileId: t.attachment.fileId, name: t.attachment.name }} className="text-xs" /> : null}
            {t.cancelled ? <span className="text-red-700">Cancelled: {t.cancelled.reason}</span> : null}
            {t.challanId ? (
              <Link href={`/challans/${t.challanId}`} className="font-medium text-red-700 hover:underline">
                Challan {t.reference}
              </Link>
            ) : null}
            {canCancel && !t.cancelled && !t.challanId && onCancel ? (
              <button type="button" onClick={() => onCancel(t)} className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-red-700">
                <Icon icon={Ban} size={12} />
                Cancel
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}

/**
 * Item lines of a transaction: item, quantity and what is available where the units come from. `available` returns
 * null when nothing is taken out (purchases, additions).
 */
export function LineEditor({
  kind,
  items,
  lines,
  onChange,
  L,
  available,
  signed,
  onNewItem,
}: {
  kind: ItemKind;
  items: InventoryItem[];
  lines: (TxnLine & { key: string })[];
  onChange: (lines: (TxnLine & { key: string })[]) => void;
  L: Labels;
  available: (itemId: string) => number | null;
  signed?: boolean;
  onNewItem?: () => void;
}) {
  const [seq, setSeq] = useState(lines.length);
  const options = items.filter((i) => i.kind === kind && !i.archived).sort((a, b) => a.name.localeCompare(b.name));
  const patch = (key: string, v: Partial<TxnLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...v } : l)));
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-medium text-slate-700">Items</p>
      <ul className="space-y-2" data-testid="inv-lines">
        {lines.map((l) => {
          const it = L.item(l.itemId);
          const avail = l.itemId ? available(l.itemId) : null;
          const short = avail !== null && !signed && l.qty > avail;
          return (
            <li key={l.key} className="grid grid-cols-[minmax(0,1fr)_6.5rem_3rem_auto] items-start gap-2">
              <div className="min-w-0">
                <select
                  aria-label="Item"
                  value={l.itemId}
                  onChange={(e) => patch(l.key, { itemId: e.target.value })}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-base text-slate-900 sm:text-sm"
                >
                  <option value="">Choose item…</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                      {o.spec ? ` – ${o.spec}` : ""}
                    </option>
                  ))}
                </select>
                {avail !== null ? (
                  <p className={`mt-1 text-xs ${short ? "text-red-700" : "text-slate-500"}`}>
                    {fmtQty(avail)} {L.unit(it)} available
                  </p>
                ) : null}
              </div>
              <NumberField value={Number.isFinite(l.qty) && l.qty !== 0 ? l.qty : null} onChange={(v) => patch(l.key, { qty: v ?? 0 })} placeholder={signed ? "+/−" : "Qty"} />
              <span className="flex h-10 items-center truncate text-xs text-slate-500">{it ? L.unit(it) : ""}</span>
              <button
                type="button"
                aria-label="Remove line"
                onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
                className="flex h-10 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-red-700"
              >
                <Icon icon={X} size={14} />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={() => {
            setSeq(seq + 1);
            onChange([...lines, { key: `l${seq + 1}`, itemId: "", qty: 0 }]);
          }}
        >
          <Icon icon={Plus} size={14} />
          Add line
        </Button>
        {onNewItem ? (
          <Button size="sm" variant="ghost" onClick={onNewItem}>
            <Icon icon={Plus} size={14} />
            New item
          </Button>
        ) : null}
      </div>
    </div>
  );
}
