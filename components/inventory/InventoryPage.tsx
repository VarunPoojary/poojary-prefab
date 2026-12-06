"use client";

import { AlertTriangle, ArrowRightLeft, PackagePlus, Pencil, Plus, Search, ShoppingCart, SlidersHorizontal, Tag, Trash2, Truck, Undo2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { EmptyState, LoadingRows, PageContainer, PageHeader } from "@/components/crm/ui";
import { StatTile } from "@/components/dashboards/parts";
import { Button, Card } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal, OptionsMenu } from "@/components/ui/overlays";
import { formatDate } from "@/lib/format";
import { useInventoryAccess, useInventoryData } from "@/lib/inventory/hooks";
import { TXN_KIND, balances, fmtQty, holdings, placeKey, storeQty } from "@/lib/inventory/rules";
import type { Holding, InventoryData, InventoryItem, InventoryTxn, ItemKind, TxnType } from "@/lib/inventory/types";
import { todayIso } from "@/lib/projects/rules";
import { TxnRow, useInventoryLabels, type Labels } from "./bits";
import { CancelTxnDialog, ItemDialog, TxnDialog, type TxnStart } from "./dialogs";

const PLACE_ORDER = { factory: 0, office: 1, repair: 2, site: 3 } as const;

function PlaceChip({ h, L }: { h: Holding; L: Labels }) {
  const tone = h.overdue || h.closedSite ? "bg-red-50 text-red-800" : h.place.kind === "site" ? "bg-sky-50 text-sky-900" : h.place.kind === "repair" ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-slate-700";
  const name = h.place.kind === "site" ? (L.project(h.place.projectId)?.code ?? "Site") : L.place(h.place);
  return (
    <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs ${tone}`} title={h.place.kind === "site" ? L.place(h.place) : undefined}>
      <span className="font-medium">{name}</span>
      <span className="tabular-nums">{fmtQty(h.qty)}</span>
      {h.closedSite ? <span>· project closed</span> : h.dueBack ? <span>· due {formatDate(h.dueBack)}{h.overdue ? ", overdue" : ""}</span> : null}
    </span>
  );
}

/** Timeline of one tab: every entry, newest first, with filters. */
function Timeline({ data, kind, L, isAdmin, itemId }: { data: InventoryData; kind: ItemKind; L: Labels; isAdmin: boolean; itemId?: string }) {
  const [type, setType] = useState<"" | TxnType>("");
  const [projectId, setProjectId] = useState("");
  const [limit, setLimit] = useState(30);
  const [cancel, setCancel] = useState<InventoryTxn | null>(null);
  const list = useMemo(
    () =>
      data.txns
        .filter((t) => TXN_KIND[t.type] === kind && (!type || t.type === type) && (!projectId || t.projectId === projectId) && (!itemId || t.lines.some((l) => l.itemId === itemId)))
        .sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at)),
    [data.txns, kind, type, projectId, itemId],
  );
  const types = (Object.keys(TXN_KIND) as TxnType[]).filter((t) => TXN_KIND[t] === kind);
  const labels: Record<TxnType, string> = { purchase: "Purchases", sale: "Sales", issue: "Issues", return: "Returns", adjust: "Adjustments", add: "Additions", move: "Moves", write_off: "Write-offs" };
  return (
    <div>
      {!itemId ? (
        <div className="mb-2 flex flex-wrap gap-2 text-sm">
          <select aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value as TxnType | "")} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white pl-2 text-sm">
            <option value="">All entries</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {labels[t]}
              </option>
            ))}
          </select>
          <select aria-label="Filter by project" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white pl-2 text-sm">
            <option value="">Any project</option>
            {data.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {list.length ? (
        <ul className="divide-y divide-slate-100">
          {list.slice(0, limit).map((t) => (
            <TxnRow key={t.id} t={t} L={L} canCancel={isAdmin} onCancel={setCancel} />
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-sm text-slate-500">No entries yet.</p>
      )}
      {list.length > limit ? (
        <Button size="sm" variant="ghost" onClick={() => setLimit(limit + 30)}>
          Show more ({list.length - limit})
        </Button>
      ) : null}
      {cancel ? <CancelTxnDialog t={cancel} onClose={() => setCancel(null)} /> : null}
    </div>
  );
}

/** One item: where its units are (or the store balance), its history, and actions. */
function ItemPanel({ item, data, L, all, isAdmin, onAction, onEdit, onClose }: { item: InventoryItem; data: InventoryData; L: Labels; all: Holding[]; isAdmin: boolean; onAction: (s: TxnStart) => void; onEdit: () => void; onClose: () => void }) {
  const mine = all.filter((h) => h.itemId === item.id).sort((a, b) => PLACE_ORDER[a.place.kind] - PLACE_ORDER[b.place.kind]);
  const total = mine.reduce((s, h) => s + h.qty, 0);
  return (
    <Modal open wide onClose={onClose} title={`${item.code} · ${item.name}`}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="text-sm text-slate-600">
            {item.spec ? <p>{item.spec}</p> : null}
            <p>
              {L.category(item.category)} · counted in {L.unit(item)}
              {item.minStock !== null ? ` · minimum ${fmtQty(item.minStock)}` : ""}
              {item.archived ? " · archived" : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={onEdit}>
              <Icon icon={Pencil} size={14} />
              Edit
            </Button>
            {item.kind === "permanent" ? (
              <>
                <Button size="sm" onClick={() => onAction({ type: "add", itemId: item.id })}>
                  Add units
                </Button>
                <Button size="sm" variant="primary" onClick={() => onAction({ type: "move", itemId: item.id })}>
                  Move
                </Button>
              </>
            ) : (
              <>
                <Button size="sm" onClick={() => onAction({ type: "issue", itemId: item.id })}>
                  Issue
                </Button>
                <Button size="sm" variant="primary" onClick={() => onAction({ type: "purchase", itemId: item.id })}>
                  Purchase
                </Button>
              </>
            )}
          </div>
        </div>
        {item.kind === "permanent" ? (
          <div>
            <h3 className="mb-2 text-sm font-medium text-slate-900">
              Where they are · {fmtQty(total)} {L.unit(item)} in all
            </h3>
            {mine.length ? (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
                {mine.map((h) => (
                  <li key={placeKey(h.place)} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span className="min-w-0">
                      <span className="block text-slate-900">{L.place(h.place)}</span>
                      {h.place.kind === "site" ? (
                        <span className={`block text-xs ${h.overdue || h.closedSite ? "text-red-700" : "text-slate-500"}`}>
                          {h.closedSite ? "Project closed – bring them back" : h.dueBack ? `Due back ${formatDate(h.dueBack)}${h.overdue ? " – overdue" : ""}` : "No return date"}
                        </span>
                      ) : null}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums font-medium text-slate-900">
                        {fmtQty(h.qty)} {L.unit(item)}
                      </span>
                      <OptionsMenu
                        label={`Actions for ${L.place(h.place)}`}
                        items={[
                          { label: h.place.kind === "factory" ? "Send to a site (returnable challan)" : "Bring back to factory", onSelect: () => onAction({ type: "move", itemId: item.id, from: h.place, to: h.place.kind === "factory" ? undefined : { kind: "factory" } }) },
                          ...(h.place.kind === "factory" ? [{ label: "Move to office / repair", onSelect: () => onAction({ type: "move", itemId: item.id, from: h.place, to: { kind: "office" } }) }] : []),
                          { label: "Write off (lost / damaged)", onSelect: () => onAction({ type: "write_off", itemId: item.id, from: h.place }), danger: true },
                        ]}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">None recorded. Use Add units.</p>
            )}
          </div>
        ) : (
          <p className="text-sm text-slate-700">
            In the store: <span className="font-medium tabular-nums">{fmtQty(mine.find((h) => h.place.kind === "factory")?.qty ?? 0)} {L.unit(item)}</span>
          </p>
        )}
        <div>
          <h3 className="mb-1 text-sm font-medium text-slate-900">History</h3>
          <Timeline data={data} kind={item.kind} L={L} isAdmin={isAdmin} itemId={item.id} />
        </div>
      </div>
    </Modal>
  );
}

/** Inventory: company tools by place (Permanent) and the material store (Variable), with every entry on a timeline. */
export function InventoryPage() {
  const router = useRouter();
  const params = useSearchParams();
  const tab: ItemKind = params.get("tab") === "variable" ? "variable" : "permanent";
  const setTab = (k: ItemKind) => router.replace(`/inventory?tab=${k}`, { scroll: false });
  const { data: access } = useInventoryAccess();
  const { data, isPending, error, refetch } = useInventoryData();
  const L = useInventoryLabels(data?.items ?? [], data?.projects ?? []);
  const [q, setQ] = useState("");
  const [place, setPlace] = useState("");
  const [onlyFlag, setOnlyFlag] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [dialog, setDialog] = useState<TxnStart | null>(null);
  const [newItem, setNewItem] = useState<ItemKind | null>(null);
  const [editItem, setEditItem] = useState<InventoryItem | null>(null);
  const openItemId = params.get("item");
  const setOpenItem = (id: string | null) => router.replace(`/inventory?tab=${tab}${id ? `&item=${id}` : ""}`, { scroll: false });
  const today = todayIso();

  const statusOf = useMemo(() => {
    const m = new Map((data?.projects ?? []).map((p) => [p.id, p.status]));
    return (id: string) => m.get(id);
  }, [data]);
  const all = useMemo(() => (data ? holdings(data.txns, statusOf, today) : []), [data, statusOf, today]);
  const b = useMemo(() => (data ? balances(data.txns) : new Map<string, number>()), [data]);

  const rows = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return data.items
      .filter((i) => i.kind === tab && (showArchived || !i.archived))
      .filter((i) => !needle || `${i.code} ${i.name} ${i.spec} ${L.category(i.category)}`.toLowerCase().includes(needle))
      .map((i) => {
        const hs = all.filter((h) => h.itemId === i.id).sort((a, b2) => PLACE_ORDER[a.place.kind] - PLACE_ORDER[b2.place.kind]);
        const store = storeQty(b, i.id);
        const flagged = i.kind === "permanent" ? hs.some((h) => h.overdue || h.closedSite) : i.minStock !== null && store < i.minStock;
        const used = data.txns.filter((t) => !t.cancelled && t.lines.some((l) => l.itemId === i.id));
        const lastIn = used.filter((t) => t.type === "purchase").sort((x, y) => y.date.localeCompare(x.date))[0];
        const lastOut = used.filter((t) => t.type === "issue" || t.type === "sale").sort((x, y) => y.date.localeCompare(x.date))[0];
        return { i, hs, store, flagged, total: hs.reduce((s, h) => s + h.qty, 0), lastIn, lastOut };
      })
      .filter((r) => !place || r.hs.some((h) => placeKey(h.place) === place))
      .filter((r) => !onlyFlag || r.flagged)
      .sort((x, y) => Number(y.flagged) - Number(x.flagged) || x.i.name.localeCompare(y.i.name));
  }, [data, tab, q, place, onlyFlag, showArchived, all, b, L]);

  const monthStart = `${today.slice(0, 7)}-01`;
  const perm = all.filter((h) => L.item(h.itemId)?.kind === "permanent");
  const stats =
    tab === "permanent"
      ? [
          { label: "Tool types", value: data?.items.filter((i) => i.kind === "permanent" && !i.archived).length ?? 0 },
          { label: "Units in all", value: fmtQty(perm.reduce((s, h) => s + h.qty, 0)) },
          { label: "Units at sites", value: fmtQty(perm.filter((h) => h.place.kind === "site").reduce((s, h) => s + h.qty, 0)) },
          { label: "Overdue / at closed sites", value: perm.filter((h) => h.overdue || h.closedSite).length, tone: perm.some((h) => h.overdue || h.closedSite) ? ("bad" as const) : undefined, note: "item × site" },
        ]
      : [
          { label: "Items in stock", value: data?.items.filter((i) => i.kind === "variable" && !i.archived && storeQty(b, i.id) > 0).length ?? 0 },
          { label: "Below minimum", value: data?.items.filter((i) => i.kind === "variable" && !i.archived && i.minStock !== null && storeQty(b, i.id) < i.minStock).length ?? 0, tone: "bad" as const },
          { label: "Purchases this month", value: data?.txns.filter((t) => !t.cancelled && t.type === "purchase" && t.date >= monthStart).length ?? 0 },
          { label: "Issued / sold this month", value: data?.txns.filter((t) => !t.cancelled && (t.type === "issue" || t.type === "sale") && t.date >= monthStart).length ?? 0 },
        ];
  const sitesWithTools = (data?.projects ?? []).filter((p) => perm.some((h) => h.place.kind === "site" && h.place.projectId === p.id));
  const openItem = data?.items.find((i) => i.id === openItemId) ?? null;

  if (access && !access.canView) return <PageContainer><EmptyState title="Your role doesn't include Inventory." /></PageContainer>;

  return (
    <PageContainer wide>
      <PageHeader
        title="Inventory"
        subtitle="Company tools and where they are; material in the store and where it went. Every entry is kept on the timeline."
        actions={
          tab === "variable" ? (
            <>
              <Button onClick={() => setDialog({ type: "sale" })}>
                <Icon icon={Tag} />
                Sell
              </Button>
              <Button variant="primary" onClick={() => setDialog({ type: "purchase" })}>
                <Icon icon={ShoppingCart} />
                Purchase
              </Button>
              <Button onClick={() => router.push("/challans/new")}>
                <Icon icon={Truck} />
                Issue to project
              </Button>
              <Button onClick={() => setDialog({ type: "return" })}>
                <Icon icon={Undo2} />
                Return to store
              </Button>
              <Button onClick={() => setDialog({ type: "adjust" })}>
                <Icon icon={SlidersHorizontal} />
                Adjust stock
              </Button>
              <Button onClick={() => setNewItem("variable")}>
                <Icon icon={Plus} />
                New material
              </Button>
            </>
          ) : (
            <>
              <Button onClick={() => setNewItem("permanent")}>
                <Icon icon={Plus} />
                New item
              </Button>
              <Button onClick={() => setDialog({ type: "add" })}>
                <Icon icon={PackagePlus} />
                Add units
              </Button>
              <Button variant="primary" onClick={() => router.push("/challans/new?kind=returnable")}>
                <Icon icon={ArrowRightLeft} />
                Move
              </Button>
              <Button onClick={() => setDialog({ type: "write_off" })} title="Lost or damaged tools">
                <Icon icon={Trash2} />
                Write off
              </Button>
            </>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-2" role="tablist">
          {(
            [
              ["permanent", "Permanent"],
              ["variable", "Variable"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => {
                setTab(k);
                setPlace("");
                setOnlyFlag(false);
              }}
              className={`h-9 shrink-0 rounded-lg px-4 text-sm font-medium transition-colors ${tab === k ? "bg-red-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm sm:max-w-sm sm:ml-auto">
          <Icon icon={Search} size={14} className="text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === "permanent" ? "Search tools and equipment" : "Search material"} aria-label="Search items" className="h-full min-w-0 flex-1 bg-transparent outline-none" />
        </label>
      </div>

      {error ? (
        <EmptyState title="Could not load the inventory">
          <p className="mb-3">{error.message}</p>
          <Button onClick={() => void refetch()}>Retry</Button>
        </EmptyState>
      ) : isPending || !data ? (
        <LoadingRows rows={6} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {stats.map((s) => (
              <StatTile key={s.label} label={s.label} value={s.value} tone={"tone" in s && s.value ? s.tone : undefined} note={"note" in s ? s.note : undefined} />
            ))}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <section aria-label={tab === "permanent" ? "Tools and equipment" : "Material in the store"}>
              <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                {tab === "permanent" ? (
                  <select aria-label="Filter by place" value={place} onChange={(e) => setPlace(e.target.value)} className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white pl-2.5 text-sm sm:flex-none">
                    <option value="">Every place</option>
                    <option value="factory">Factory</option>
                    <option value="office">Office</option>
                    <option value="repair">Under repair</option>
                    {sitesWithTools.map((p) => (
                      <option key={p.id} value={`site:${p.id}`}>
                        Site: {p.code} · {p.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-slate-700">
                  <input type="checkbox" className="h-4 w-4 accent-red-700" checked={onlyFlag} onChange={(e) => setOnlyFlag(e.target.checked)} />
                  {tab === "permanent" ? "Overdue only" : "Below minimum only"}
                </label>
                <label className="flex h-10 cursor-pointer items-center gap-2 px-1 text-slate-600">
                  <input type="checkbox" className="h-4 w-4 accent-red-700" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
                  Archived
                </label>
                <span className="ml-auto text-xs text-slate-500">{rows.length} items</span>
              </div>
              {rows.length ? (
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white" data-testid="inv-items">
                  {rows.map(({ i, hs, store, flagged, total, lastIn, lastOut }) => (
                    <li key={i.id}>
                      <button type="button" onClick={() => setOpenItem(i.id)} className="block w-full px-4 py-3 text-left transition-colors hover:bg-slate-50">
                        <span className="flex items-start justify-between gap-3">
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-slate-900">{i.name}</span>
                              <span className="ref-code text-xs text-slate-500">{i.code}</span>
                              {i.archived ? <span className="rounded-md bg-slate-100 px-1.5 text-xs text-slate-600">Archived</span> : null}
                              {flagged ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-1.5 text-xs font-medium text-red-800">
                                  <Icon icon={AlertTriangle} size={12} />
                                  {i.kind === "permanent" ? "Overdue" : "Low"}
                                </span>
                              ) : null}
                            </span>
                            <span className="block text-xs text-slate-500">
                              {[i.spec, L.category(i.category)].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className={`block text-lg font-medium tabular-nums leading-tight ${flagged && i.kind === "variable" ? "text-red-700" : "text-slate-900"}`}>{fmtQty(i.kind === "permanent" ? total : store)}</span>
                            <span className="block text-xs text-slate-500">
                              {L.unit(i)}
                              {i.kind === "variable" && i.minStock !== null ? ` · min ${fmtQty(i.minStock)}` : i.kind === "permanent" ? " in all" : " in store"}
                            </span>
                          </span>
                        </span>
                        {i.kind === "permanent" ? (
                          hs.length ? (
                            <span className="mt-2 flex flex-wrap gap-1.5">
                              {hs.map((h) => (
                                <PlaceChip key={placeKey(h.place)} h={h} L={L} />
                              ))}
                            </span>
                          ) : (
                            <span className="mt-1 block text-xs text-slate-500">No units recorded</span>
                          )
                        ) : (
                          <span className="mt-1 block text-xs text-slate-500">
                            {lastIn ? `Bought ${formatDate(lastIn.date)}` : "Not bought yet"}
                            {lastOut ? ` · last ${lastOut.type === "sale" ? "sold" : "issued"} ${formatDate(lastOut.date)}` : ""}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState title={q || place || onlyFlag ? "No items match." : tab === "permanent" ? "No tools yet. Add the first one with New item." : "No material yet. Record a purchase to start."} />
              )}
            </section>

            <Card title="Timeline" description={tab === "permanent" ? "Every addition, move and write-off." : "Every purchase, sale, issue, return and adjustment."}>
              <Timeline data={data} kind={tab} L={L} isAdmin={!!access?.isAdmin} />
            </Card>
          </div>
        </div>
      )}

      {openItem && data ? (
        <ItemPanel
          item={openItem}
          data={data}
          L={L}
          all={all}
          isAdmin={!!access?.isAdmin}
          onAction={(s) => {
            // Issues to a project go out with a delivery challan.
            if (s.type === "issue" && "itemId" in s && s.itemId) return router.push(`/challans/new?item=${s.itemId}`);
            // Tools go out to a site with a returnable item challan (moves with a set destination stay in the dialog).
            if (s.type === "move" && !s.to && s.from?.kind !== "site")
              return router.push(`/challans/new?kind=returnable${s.itemId ? `&item=${s.itemId}` : ""}${s.from ? `&from=${s.from.kind}` : ""}`);
            setOpenItem(null);
            setDialog(s);
          }}
          onEdit={() => {
            setOpenItem(null);
            setEditItem(openItem);
          }}
          onClose={() => setOpenItem(null)}
        />
      ) : null}
      {dialog && data ? <TxnDialog start={dialog} data={data} L={L} onClose={() => setDialog(null)} /> : null}
      {newItem ? <ItemDialog kind={newItem} onClose={() => setNewItem(null)} /> : null}
      {editItem ? <ItemDialog kind={editItem.kind} item={editItem} onClose={() => setEditItem(null)} /> : null}
    </PageContainer>
  );
}

