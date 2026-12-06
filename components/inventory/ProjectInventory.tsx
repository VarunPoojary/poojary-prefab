"use client";

import { AlertTriangle, ArrowRightLeft, Truck, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { EmptyState, LoadingRows } from "@/components/crm/ui";
import { Button, Card } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { formatDate } from "@/lib/format";
import { useInventoryData, useProjectInventory } from "@/lib/inventory/hooks";
import { fmtQty } from "@/lib/inventory/rules";
import type { Project } from "@/lib/projects/types";
import { TxnRow, useInventoryLabels } from "./bits";
import { TxnDialog, type TxnStart } from "./dialogs";

/** Project → Inventory: company tools at this site (with return dates) and material received and used here. */
export function ProjectInventory({ p }: { p: Project }) {
  const { data, isPending, error, refetch } = useProjectInventory(p.id);
  const canEdit = !!data?.canEdit;
  const full = useInventoryData(canEdit);
  const L = useInventoryLabels(full.data?.items ?? data?.items ?? [], full.data?.projects ?? [{ id: p.id, code: p.code, name: p.name, status: p.status }]);
  const router = useRouter();
  const [dialog, setDialog] = useState<TxnStart | null>(null);
  const open = p.status === "active" || p.status === "on_hold";

  if (error)
    return (
      <EmptyState title="Could not load this project's inventory">
        <p className="mb-3">{error.message}</p>
        <Button onClick={() => void refetch()}>Retry</Button>
      </EmptyState>
    );
  if (isPending || !data) return <LoadingRows rows={4} />;

  const here = { kind: "site" as const, projectId: p.id };
  return (
    <div className="space-y-6">
      <Card
        title="Company tools at this site"
        description="Counted per item. They must come back to the factory before the project closes."
        actions={
          canEdit && open ? (
            <Button size="sm" onClick={() => router.push(`/challans/new?kind=returnable&project=${p.id}`)}>
              <Icon icon={ArrowRightLeft} size={14} />
              Send tools
            </Button>
          ) : null
        }
      >
        {data.tools.length ? (
          <ul className="divide-y divide-slate-100 text-sm" data-testid="site-tools">
            {data.tools.map((h) => {
              const it = L.item(h.itemId);
              return (
                <li key={h.itemId} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="min-w-0">
                    <span className="block font-medium text-slate-900">{it?.name ?? "Item"}</span>
                    <span className={`flex items-center gap-1 text-xs ${h.overdue || h.closedSite ? "text-red-700" : "text-slate-500"}`}>
                      {h.overdue || h.closedSite ? <Icon icon={AlertTriangle} size={12} /> : null}
                      {h.closedSite ? "Project closed – bring them back" : h.dueBack ? `Due back ${formatDate(h.dueBack)}${h.overdue ? " – overdue" : ""}` : "No return date"}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums font-medium text-slate-900">
                      {fmtQty(h.qty)} {L.unit(it)}
                    </span>
                    {canEdit ? (
                      <Button size="sm" variant="ghost" onClick={() => setDialog({ type: "move", itemId: h.itemId, from: here, to: { kind: "factory" } })}>
                        <Icon icon={Undo2} size={14} />
                        Return to factory
                      </Button>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No company tools at this site.</p>
        )}
      </Card>

      <Card
        title="Material for this project"
        description="Bought straight to the site or issued from the store, less what came back."
        actions={
          canEdit && open ? (
            <Button size="sm" onClick={() => router.push(`/challans/new?project=${p.id}`)}>
              <Icon icon={Truck} size={14} />
              Issue material
            </Button>
          ) : null
        }
      >
        {data.materials.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="site-materials">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="py-2 pr-3 font-medium">Item</th>
                  <th className="py-2 pr-3 text-right font-medium">Received</th>
                  <th className="py-2 pr-3 text-right font-medium">Returned</th>
                  <th className="py-2 text-right font-medium">Used</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.materials.map((m) => {
                  const it = L.item(m.itemId);
                  return (
                    <tr key={m.itemId}>
                      <td className="py-2 pr-3">
                        <span className="block text-slate-900">{it?.name ?? "Item"}</span>
                        {it?.spec ? <span className="block text-xs text-slate-500">{it.spec}</span> : null}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmtQty(m.received)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{fmtQty(m.returned)}</td>
                      <td className="py-2 text-right font-medium tabular-nums">
                        {fmtQty(m.net)} <span className="font-normal text-slate-500">{L.unit(it)}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-500">No material recorded for this project.</p>
        )}
      </Card>

      <Card title="Inventory timeline" description={canEdit ? undefined : "Recorded by the store on the Inventory page."} actions={canEdit ? <Link href="/inventory" className="text-sm font-medium text-slate-700 hover:underline">Open Inventory</Link> : null}>
        {data.txns.length ? (
          <ul className="divide-y divide-slate-100">
            {data.txns.map((t) => (
              <TxnRow key={t.id} t={t} L={L} compact />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Nothing yet.</p>
        )}
      </Card>

      {dialog && full.data ? <TxnDialog start={dialog} data={full.data} L={L} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}
