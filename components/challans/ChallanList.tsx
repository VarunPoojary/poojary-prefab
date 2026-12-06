"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { EmptyState, LoadingRows, PageContainer, PageHeader, useDebounced } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { Button } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal, OptionsMenu } from "@/components/ui/overlays";
import { useChallanAccess, useChallanProjects, useChallans, useDeleteChallan } from "@/lib/challans/hooks";
import { CHALLAN_TITLE, challanTotals, itemCount } from "@/lib/challans/rules";
import type { ChallanKind, DeliveryChallan } from "@/lib/challans/types";
import { formatDate } from "@/lib/format";
import { formatINR } from "@/lib/money";

const selectCls = "rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm";
const dateCls = "rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm";

/** Delivery challans: every challan, newest first, with edit, download and (Admin) delete. */
export function ChallanList() {
  const router = useRouter();
  const toast = useToast();
  const { data: access } = useChallanAccess();
  const { data: projects } = useChallanProjects();
  const [search, setSearch] = useState("");
  const [projectId, setProjectId] = useState("");
  const [kind, setKind] = useState<ChallanKind | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [toDelete, setToDelete] = useState<DeliveryChallan | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const q = useDebounced(search, 250);
  const { data, isPending, error, refetch } = useChallans({ search: q, kind: kind || undefined, projectId, from, to });
  const del = useDeleteChallan();
  const filtered = !!(q || kind || projectId || from || to);
  const projectLabel = (id: string) => {
    const p = projects?.find((x) => x.id === id);
    return p ? `${p.code} · ${p.name}` : "–";
  };

  if (access && !access.canView)
    return (
      <PageContainer>
        <EmptyState title="Your role doesn't include Delivery challans." />
      </PageContainer>
    );

  const download = async (c: DeliveryChallan) => {
    setBusy(c.id);
    try {
      const { downloadChallan } = await import("@/components/pdf/PdfPreview");
      await downloadChallan(c);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not make the PDF", "error");
    } finally {
      setBusy(null);
    }
  };

  const menu = (c: DeliveryChallan) => [
    { label: "Edit", onSelect: () => router.push(`/challans/${c.id}`) },
    { label: busy === c.id ? "Preparing PDF…" : "Download PDF", onSelect: () => void download(c) },
    ...(access?.canDelete ? [{ label: "Delete", danger: true, onSelect: () => setToDelete(c) }] : []),
  ];

  return (
    <PageContainer wide>
      <PageHeader
        title="Delivery challans"
        subtitle="Delivery challans issue material from the store to a site; returnable item challans send company tools to a site until they come back. Inventory is updated when a challan is saved."
        actions={
          access?.canEdit ? (
            <Button variant="primary" onClick={() => router.push("/challans/new")}>
              <Icon icon={Plus} />
              New challan
            </Button>
          ) : null
        }
      />
      <div className="filter-bar mb-4 flex flex-wrap items-center gap-2">
        <input
          type="search"
          aria-label="Search challans"
          placeholder="Search challan no., consignee, vehicle or material…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-[240px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100"
        />
        <select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as ChallanKind | "")} className={selectCls}>
          <option value="">All types</option>
          <option value="delivery">{CHALLAN_TITLE.delivery}</option>
          <option value="returnable">{CHALLAN_TITLE.returnable}</option>
        </select>
        <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className={selectCls}>
          <option value="">All projects</option>
          {(projects ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {p.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-xs text-slate-500">
          From
          <input type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} className={dateCls} />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-slate-500">
          To
          <input type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} className={dateCls} />
        </label>
        <span className="ml-auto text-xs text-slate-500">{data ? `${data.length} challan${data.length === 1 ? "" : "s"}` : ""}</span>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {error ? (
          <EmptyState title="Could not load challans">
            <Button onClick={() => void refetch()}>Retry</Button>
          </EmptyState>
        ) : isPending ? (
          <LoadingRows />
        ) : data.length === 0 ? (
          <EmptyState title={filtered ? "No challans match these filters." : "No delivery challans yet."}>
            {!filtered && access?.canEdit ? (
              <Link href="/challans/new" className="font-medium text-red-700 hover:underline">
                Make your first challan
              </Link>
            ) : null}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="stack-table w-full min-w-[880px] text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3">Challan</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Ship to</th>
                  <th className="px-4 py-3">Vehicle</th>
                  <th className="px-4 py-3 text-right">Lines</th>
                  <th className="px-4 py-3 text-right">Value</th>
                  <th className="w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.map((c) => {
                  const t = challanTotals(c);
                  return (
                    <tr key={c.id} data-testid="challan-row" className="cursor-pointer hover:bg-slate-50" onClick={() => router.push(`/challans/${c.id}`)}>
                      <td className="px-4 py-3">
                        <span className="ref-code font-medium text-slate-900">{c.code}</span>
                        {!c.txnId ? <div className="text-xs text-slate-500">No stock items</div> : null}
                      </td>
                      <td data-half data-label="Type" className="px-4 py-3">
                        <span className={`whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ${c.kind === "returnable" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-700"}`}>
                          {c.kind === "returnable" ? "Returnable" : "Delivery"}
                        </span>
                        {c.kind === "returnable" && c.expectedReturn ? <div className="mt-1 whitespace-nowrap text-xs text-slate-500">Back by {formatDate(c.expectedReturn)}</div> : null}
                      </td>
                      <td data-half data-label="Date" className="whitespace-nowrap px-4 py-3 text-slate-700">
                        {formatDate(c.date)}
                      </td>
                      <td data-half data-label="Project" className="px-4 py-3 text-slate-700">
                        {projectLabel(c.projectId)}
                      </td>
                      <td data-half data-label="Ship to" className="px-4 py-3 text-slate-700">
                        {c.shipTo.name || "–"}
                      </td>
                      <td data-half data-label="Vehicle" className="whitespace-nowrap px-4 py-3 text-slate-700">
                        {c.refs.vehicleNo || "–"}
                      </td>
                      <td data-half data-label="Lines" className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {itemCount(c)}
                      </td>
                      <td data-half data-label="Value" className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-900">
                        {c.showPrices && t.amount !== null ? formatINR(t.amount) : "–"}
                      </td>
                      <td className="px-2 py-3" onClick={(e) => e.stopPropagation()}>
                        <OptionsMenu label={`Actions for ${c.code}`} items={menu(c)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title={`Delete ${toDelete?.code ?? "challan"}?`}
        footer={
          <>
            <Button onClick={() => setToDelete(null)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={del.isPending}
              onClick={() =>
                del.mutate(toDelete!.id, {
                  onSuccess: () => {
                    toast(`${toDelete!.code} deleted; inventory updated`);
                    setToDelete(null);
                  },
                  onError: (e) => toast(e.message, "error"),
                })
              }
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-700">
          The challan is removed and its stock entry is cancelled, so {toDelete?.kind === "returnable" ? "its tools count as back where they came from" : "the material it issued counts as back in the store"}. The cancelled entry stays in the inventory
          history. This can&apos;t be undone.
        </p>
      </Modal>
    </PageContainer>
  );
}
