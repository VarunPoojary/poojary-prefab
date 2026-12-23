"use client";

import { Download, Frame, Package, Plus, Trash2, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { EmptyState, ErrorList, PageContainer } from "@/components/crm/ui";
import type { ChallanDoc } from "@/components/pdf/ChallanDocument";
import { useToast } from "@/components/Providers";
import { Button, Card, NumberField, TextArea, TextField, Toggle } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { useChallan, useChallanAccess, useChallanProjects, useChallanStock, usePieceOptions, usePrefill, useSaveChallan } from "@/lib/challans/hooks";
import { CHALLAN_ITEM_KIND, CHALLAN_TITLE, GROUP_DEFAULTS, RETURNABLE_FROM, challanTotals, emptyChallan, fmtNum, groupAmount, newGroup, newLine, stateCode, stockLines } from "@/lib/challans/rules";
import type { ChallanGroup, ChallanInput, ChallanKind, ChallanLine, ChallanParty, ChallanRefs, ChallanStockItem, DeliveryChallan } from "@/lib/challans/types";
import { placeKey } from "@/lib/inventory/rules";
import type { Place } from "@/lib/inventory/types";
import { ValidationError } from "@/lib/crm/types";
import { todayLocalIso } from "@/lib/format";
import { formatINR } from "@/lib/money";
import { useList } from "@/lib/settings/hooks";
import { weightKg } from "@/lib/members/register";
import { PiecePicker } from "./PiecePicker";

const LivePreview = dynamic(() => import("@/components/pdf/LivePreview"), { ssr: false });

const fieldCls =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 outline-none focus:border-red-700 focus:ring-3 focus:ring-red-700/10 sm:text-sm";
const selectCls = `w-full ${fieldCls}`;

const toInput = (c: DeliveryChallan): ChallanInput => ({
  kind: c.kind,
  from: c.from,
  expectedReturn: c.expectedReturn,
  date: c.date,
  projectId: c.projectId,
  shipTo: c.shipTo,
  billTo: c.billTo,
  refs: c.refs,
  showPrices: c.showPrices,
  groups: c.groups,
  notes: c.notes,
});

/** /challans/new (?kind=returnable&project=…&item=…&from=factory|office|repair) */
export function NewChallanScreen() {
  const params = useSearchParams();
  const kind: ChallanKind = params.get("kind") === "returnable" ? "returnable" : "delivery";
  const from = RETURNABLE_FROM.find((f) => f.kind === params.get("from"));
  return <ChallanGate id={null} kind={kind} from={from ? { kind: from.kind } : null} projectId={params.get("project")} itemId={params.get("item")} />;
}

/** /challans/[id] */
export function EditChallanScreen() {
  const { id } = useParams<{ id: string }>();
  return <ChallanGate id={id} />;
}

// The type and starting values are read once: after the first save the URL changes to /challans/<id> without them,
// and the editor must keep its state (so its key stays "new" for that screen).

function ChallanGate({ id, kind = "delivery", from = null, projectId, itemId }: { id: string | null; kind?: ChallanKind; from?: Place | null; projectId?: string | null; itemId?: string | null }) {
  const { data: access } = useChallanAccess();
  const existing = useChallan(id);
  if (access && !access.canEdit)
    return (
      <PageContainer>
        <EmptyState title="Your role doesn't include Delivery challans." />
      </PageContainer>
    );
  if (id && existing.error)
    return (
      <PageContainer>
        <EmptyState title="Could not open this challan">{existing.error.message}</EmptyState>
      </PageContainer>
    );
  if (!access || (id && !existing.data)) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  return <ChallanEditor key={id ?? "new"} saved={existing.data ?? null} kind={kind} from={from} projectId={projectId ?? null} itemId={itemId ?? null} />;
}

function ChallanEditor({ saved, kind, from, projectId, itemId }: { saved: DeliveryChallan | null; kind: ChallanKind; from: Place | null; projectId: string | null; itemId: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const units = useList("inventoryUnits");
  const { data: projects } = useChallanProjects();
  const { data: stock } = useChallanStock();
  const [picking, setPicking] = useState<number | null>(null);
  const prefill = usePrefill();
  const save = useSaveChallan();
  const [record, setRecord] = useState<DeliveryChallan | null>(saved);
  const [c, setC] = useState<ChallanInput>(() => (saved ? toInput(saved) : { ...emptyChallan(todayLocalIso(), kind), ...(kind === "returnable" && from ? { from } : {}) }));
  const { data: members } = usePieceOptions(c.projectId);
  const [baseline, setBaseline] = useState(() => JSON.stringify(c));
  const [issues, setIssues] = useState<string[]>([]);
  const [showPreview, setShowPreview] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const dirty = JSON.stringify(c) !== baseline;
  const started = useRef(false);

  const set = (patch: Partial<ChallanInput>) => setC((x) => ({ ...x, ...patch }));
  const setGroup = (gi: number, patch: Partial<ChallanGroup>) => setC((x) => ({ ...x, groups: x.groups.map((g, i) => (i === gi ? { ...g, ...patch } : g)) }));
  const setLine = (gi: number, li: number, patch: Partial<ChallanLine>) =>
    setC((x) => ({ ...x, groups: x.groups.map((g, i) => (i === gi ? { ...g, items: g.items.map((l, j) => (j === li ? { ...l, ...patch } : l)) } : g)) }));

  const pieces = c.groups.flatMap((g) => g.items.filter((l) => l.kind === "piece"));
  const piecesKg = weightKg(pieces.map((l) => ({ qty: Number(l.qty ?? 0), unitWeightKg: members?.find((m) => m.id === l.memberId)?.unitWeightKg ?? 0 })));
  const unitLabel = (v: string) => units.label(v);
  const stockLine = (it: ChallanStockItem, qty: number | null = null) => newLine("stock", { itemId: it.id, description: [it.name, it.spec].filter((x) => x.trim()).join(" "), unit: unitLabel(it.unit), qty });

  const pickProject = (id: string, fresh = false) => {
    // Piece marks belong to the register of one project.
    if (id !== c.projectId && pieces.length) {
      if (!confirm("Change the project? The piece marks on this challan are removed.")) return;
      setC((x) => ({ ...x, groups: x.groups.map((g) => ({ ...g, items: g.items.filter((l) => l.kind !== "piece") })) }));
    }
    set({ projectId: id });
    if (!id) return;
    if (!fresh && (c.shipTo.name || c.billTo.name) && !confirm("Fill in Ship to, Bill to and the order details from this project? What you typed there is replaced.")) return;
    prefill.mutate(id, {
      onSuccess: (d) => setC((x) => ({ ...x, projectId: id, shipTo: d.shipTo, billTo: d.billTo, refs: { ...x.refs, ...d.refs } })),
      onError: (e) => toast(e.message, "error"),
    });
  };

  // A new challan opened from Inventory or a project: pre-select the project and the item.
  useEffect(() => {
    if (saved || started.current || !stock) return;
    started.current = true;
    const it = itemId ? stock.find((s) => s.id === itemId) : undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (it) setGroup(0, { items: [stockLine(it)] });
    if (projectId) pickProject(projectId, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stock]);

  // Delivery: material from the store. Returnable: tools from the chosen place.
  const returnable = c.kind === "returnable";
  const source = returnable ? placeKey(c.from ?? { kind: "factory" }) : "factory";
  const sourceLabel = returnable ? (RETURNABLE_FROM.find((f) => f.kind === source)?.label ?? "Factory").toLowerCase() : "store";
  const choices = (stock ?? []).filter((s) => s.kind === CHALLAN_ITEM_KIND[c.kind]);
  // Stock this challan already took counts as available again while editing it (from the same place).
  const own = useMemo(
    () => new Map((record?.txnId && (record.kind === "delivery" || placeKey(record.from ?? { kind: "factory" }) === source) ? stockLines(record) : []).map((l) => [l.itemId, l.qty])),
    [record, source],
  );
  const wanted = useMemo(() => new Map(stockLines(c).map((l) => [l.itemId, l.qty])), [c]);
  const available = (itemId: string) => (stock?.find((s) => s.id === itemId)?.at[source] ?? 0) + (own.get(itemId) ?? 0);
  const title = CHALLAN_TITLE[c.kind];

  const switchKind = (k: ChallanKind) => {
    if (k === c.kind || record) return;
    const hasStock = c.groups.some((g) => g.items.some((l) => l.kind !== "extra"));
    if (hasStock && !confirm(`Switch to ${CHALLAN_TITLE[k]}? The stock items and piece marks on this challan are removed (extra lines stay).`)) return;
    setC((x) => ({
      ...x,
      kind: k,
      from: k === "returnable" ? (x.from ?? { kind: "factory" }) : null,
      expectedReturn: k === "returnable" ? x.expectedReturn : null,
      groups: x.groups.map((g) => ({
        ...g,
        // Swap the default heading and HSN only if they were left as they came.
        ...(g.heading === GROUP_DEFAULTS[x.kind].heading && g.hsn === GROUP_DEFAULTS[x.kind].hsn ? GROUP_DEFAULTS[k] : {}),
        items: g.items.filter((l) => l.kind === "extra"),
      })),
    }));
  };

  const open = (projects ?? []).filter((p) => p.status === "active" || p.status === "on_hold" || p.id === c.projectId);
  const project = projects?.find((p) => p.id === c.projectId);
  const totals = challanTotals(c);
  const doc: ChallanDoc = useMemo(() => ({ ...c, code: record?.code ?? "" }), [c, record]);

  const onSave = async () => {
    setIssues([]);
    try {
      const r = await save.mutateAsync({ id: record?.id ?? null, input: c });
      setRecord(r);
      const next = toInput(r);
      setC(next);
      setBaseline(JSON.stringify(next));
      toast(`${CHALLAN_TITLE[r.kind]} ${r.code} saved${r.txnId ? (r.kind === "returnable" ? "; tools moved to the site" : "; stock issued from the store") : ""}`);
      if (!record) window.history.replaceState(null, "", `/challans/${r.id}`);
      return r;
    } catch (e) {
      if (e instanceof ValidationError) setIssues(e.issues);
      else toast(e instanceof Error ? e.message : "Could not save the challan", "error");
      return null;
    }
  };

  const onDownload = async () => {
    setDownloading(true);
    try {
      const { downloadChallan } = await import("@/components/pdf/PdfPreview");
      await downloadChallan(doc);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not make the PDF", "error");
    } finally {
      setDownloading(false);
    }
  };

  const close = () => {
    if (dirty && !confirm("Leave without saving? Your changes to this challan are lost.")) return;
    router.push("/challans");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-slate-50">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-200 bg-white px-4 py-2.5 sm:px-5">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-slate-900">
            {title} {record ? record.code : "(new)"} {project ? `· ${project.code} ${project.name}` : ""}
          </div>
          <div className="text-xs text-slate-500">{dirty ? "Unsaved changes" : record ? "Saved" : "Not saved yet: the number is given when you save"}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={save.isPending || (!dirty && !!record)} onClick={() => void onSave()}>
            {save.isPending ? "Saving…" : "Save"}
          </Button>
          <Button disabled={downloading} onClick={() => void onDownload()}>
            <Icon icon={Download} />
            {downloading ? "Preparing…" : "Download PDF"}
          </Button>
          <span className="hidden xl:contents">
            <Button variant="ghost" onClick={() => setShowPreview((v) => !v)}>
              {showPreview ? "Hide preview" : "Show preview"}
            </Button>
          </span>
          <Button onClick={close}>Close</Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-5 lg:p-6">
          <div className="mx-auto max-w-4xl space-y-4">
            <ErrorList issues={issues} />

            <Card
              title="Challan type, project and date"
              description={
                returnable
                  ? "The tools on this challan move to the project's site when you save, and are tracked until they come back."
                  : "The stock items on this challan are issued from the store to this project when you save."
              }
            >
              <div role="radiogroup" aria-label="Challan type" className="mb-4 inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5">
                {(["delivery", "returnable"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={c.kind === k}
                    disabled={!!record && c.kind !== k}
                    title={record && c.kind !== k ? "The type can't be changed after the challan is saved" : undefined}
                    onClick={() => switchKind(k)}
                    className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${c.kind === k ? "bg-white text-red-800 shadow-sm" : "text-slate-600 hover:text-slate-900 disabled:cursor-not-allowed disabled:text-slate-400"}`}
                  >
                    {CHALLAN_TITLE[k]}
                  </button>
                ))}
              </div>
              <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
                <div>
                  <label htmlFor="dc-project" className="mb-1.5 block text-[13px] font-medium text-slate-700">
                    Project<span className="ml-0.5 text-red-700">*</span>
                  </label>
                  <select id="dc-project" className={selectCls} value={c.projectId} onChange={(e) => pickProject(e.target.value)}>
                    <option value="">Choose the project…</option>
                    {open.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} · {p.name}
                      </option>
                    ))}
                  </select>
                  {prefill.isPending ? <p className="mt-1.5 text-xs text-slate-500">Filling in the addresses…</p> : null}
                </div>
                <TextField label="Challan date" type="date" required value={c.date} onChange={(v) => set({ date: v })} />
              </div>
              {returnable ? (
                <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_12rem]">
                  <div>
                    <label htmlFor="dc-from" className="mb-1.5 block text-[13px] font-medium text-slate-700">
                      Tools leave from<span className="ml-0.5 text-red-700">*</span>
                    </label>
                    <select id="dc-from" className={selectCls} value={source} onChange={(e) => set({ from: { kind: e.target.value as "factory" | "office" | "repair" } })}>
                      {RETURNABLE_FROM.map((f) => (
                        <option key={f.kind} value={f.kind}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <TextField label="Expected back by" type="date" value={c.expectedReturn ?? ""} onChange={(v) => set({ expectedReturn: v || null })} hint="Optional; overdue tools are flagged" />
                </div>
              ) : null}
            </Card>

            <div className="grid gap-4 lg:grid-cols-2">
              <PartyCard
                title="Consignee (Ship to)"
                p={c.shipTo}
                onChange={(shipTo) => set({ shipTo })}
                action={
                  <Button size="sm" variant="ghost" onClick={() => set({ shipTo: { ...c.billTo } })}>
                    Same as Bill to
                  </Button>
                }
                required
              />
              <PartyCard title="Buyer (Bill to)" p={c.billTo} onChange={(billTo) => set({ billTo })} />
            </div>

            <RefsCard refs={c.refs} onChange={(refs) => set({ refs })} />

            <Card
              title="Goods"
              description={`Each row prints with its own number, HSN and quantity, with the items listed under it. ${returnable ? "Tools (permanent items) move to the site" : "Stock items come out of the store. Piece marks come from the project's member register and do not touch the stock"}; extra lines are printed only.`}
              actions={
                <Toggle checked={c.showPrices} onChange={(v) => set({ showPrices: v })} label="Show prices" hint="Rate, per and amount on the challan" />
              }
            >
              <div className="space-y-4">
                {c.groups.map((g, gi) => (
                  <div key={g.id} className="rounded-lg border border-slate-200 p-3 sm:p-4">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-500">Row {gi + 1}</span>
                      {c.groups.length > 1 ? (
                        <Button size="sm" variant="danger" onClick={() => set({ groups: c.groups.filter((_, i) => i !== gi) })}>
                          <Icon icon={Trash2} size={14} />
                          Remove row
                        </Button>
                      ) : null}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-[1fr_7rem_6rem_6rem]">
                      <TextField label="Description of goods" required value={g.heading} onChange={(v) => setGroup(gi, { heading: v })} />
                      <TextField label="HSN/SAC" value={g.hsn} onChange={(v) => setGroup(gi, { hsn: v })} />
                      <NumberField label="Quantity" value={g.qty} onChange={(v) => setGroup(gi, { qty: v })} />
                      <TextField label="Unit" value={g.unit} onChange={(v) => setGroup(gi, { unit: v })} />
                    </div>
                    {c.showPrices ? (
                      <div className="mt-3 grid gap-3 sm:grid-cols-[10rem_1fr]">
                        <NumberField label={`Rate per ${g.unit || "unit"}`} value={g.rate} onChange={(v) => setGroup(gi, { rate: v })} />
                        <div className="self-end pb-2 text-sm text-slate-600">
                          Amount: <span className="font-medium tabular-nums text-slate-900">{groupAmount(g) === null ? "–" : formatINR(groupAmount(g))}</span>
                        </div>
                      </div>
                    ) : null}

                    <div className="mt-4 space-y-2">
                      {g.items.map((l, li) => {
                        const avail = l.itemId ? available(l.itemId) : 0;
                        const short = l.kind === "stock" && !!l.itemId && (wanted.get(l.itemId) ?? 0) > avail;
                        return (
                          <div key={l.id} className="flex flex-wrap items-start gap-2 rounded-lg bg-slate-50 p-2 sm:flex-nowrap">
                            <span
                              className={`mt-2 shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${l.kind === "stock" ? "bg-red-50 text-red-800" : l.kind === "piece" ? "bg-sky-100 text-sky-900" : "bg-slate-200 text-slate-600"}`}
                              title={l.kind === "stock" ? (returnable ? "Moved to the site, to come back" : "Issued from the store") : l.kind === "piece" ? "Piece mark of the member register" : "Printed only"}
                            >
                              {l.kind === "stock" ? (returnable ? "Tool" : "Stock") : l.kind === "piece" ? "Piece" : "Extra"}
                            </span>
                            <div className="min-w-0 flex-1 basis-60">
                              {l.kind === "stock" ? (
                                <>
                                  <select
                                    aria-label="Stock item"
                                    className={selectCls}
                                    value={l.itemId ?? ""}
                                    onChange={(e) => {
                                      const it = stock?.find((s) => s.id === e.target.value);
                                      if (it) setLine(gi, li, { itemId: it.id, description: [it.name, it.spec].filter((x) => x.trim()).join(" "), unit: unitLabel(it.unit) });
                                    }}
                                  >
                                    <option value="">Choose the item…</option>
                                    {choices.map((s) => (
                                      <option key={s.id} value={s.id}>
                                        {s.name}
                                        {s.spec ? ` (${s.spec})` : ""} · {fmtNum(available(s.id))} {unitLabel(s.unit)} {returnable ? `at the ${sourceLabel}` : "in store"}
                                      </option>
                                    ))}
                                  </select>
                                  {l.itemId ? (
                                    <input
                                      aria-label="Printed as"
                                      className={`${selectCls} mt-1.5`}
                                      value={l.description}
                                      onChange={(e) => setLine(gi, li, { description: e.target.value })}
                                      placeholder="Printed as"
                                    />
                                  ) : null}
                                  {short ? (
                                    <p className="mt-1 text-xs text-red-700">
                                      Only {fmtNum(avail)} {l.unit} at the {sourceLabel}.
                                    </p>
                                  ) : null}
                                </>
                              ) : l.kind === "piece" ? (
                                <p className="break-words py-2 text-sm text-slate-900">{l.description}</p>
                              ) : (
                                <input
                                  aria-label="Description"
                                  className={selectCls}
                                  value={l.description}
                                  onChange={(e) => setLine(gi, li, { description: e.target.value })}
                                  placeholder="e.g. Self-drilling screws, 1 box"
                                />
                              )}
                            </div>
                            <NumberField className="w-24 shrink-0" value={l.qty} onChange={(v) => setLine(gi, li, { qty: v })} placeholder="Qty" />
                            {l.kind === "piece" ? (
                              <span className="w-20 shrink-0 py-2 pl-3 text-sm text-slate-600">{l.unit}</span>
                            ) : (
                              <input aria-label="Unit" className={`${fieldCls} w-20 shrink-0`} value={l.unit} onChange={(e) => setLine(gi, li, { unit: e.target.value })} />
                            )}
                            <Button size="sm" variant="danger" aria-label="Remove line" title="Remove line" onClick={() => setGroup(gi, { items: g.items.filter((_, j) => j !== li) })}>
                              <Icon icon={X} size={14} />
                            </Button>
                          </div>
                        );
                      })}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button size="sm" onClick={() => setGroup(gi, { items: [...g.items, newLine("stock")] })}>
                          <Icon icon={Package} size={14} />
                          {returnable ? "Add tool" : "Add stock item"}
                        </Button>
                        {!returnable && members?.length ? (
                          <Button size="sm" onClick={() => setPicking(gi)}>
                            <Icon icon={Frame} size={14} />
                            Add piece marks
                          </Button>
                        ) : null}
                        <Button size="sm" onClick={() => setGroup(gi, { items: [...g.items, newLine("extra")] })}>
                          <Icon icon={Plus} size={14} />
                          Add extra line
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button onClick={() => set({ groups: [...c.groups, newGroup(c.kind)] })}>
                    <Icon icon={Plus} />
                    Add another row of goods
                  </Button>
                  <span className="text-sm text-slate-600">
                    {pieces.length ? `Piece marks ${(piecesKg / 1000).toFixed(2)} MT · ` : ""}
                    Total {fmtNum(totals.qty)} {totals.unit}
                    {c.showPrices && totals.amount !== null ? ` · ${formatINR(totals.amount)}` : ""}
                  </span>
                </div>
              </div>
            </Card>

            <Card title="Notes">
              <TextArea value={c.notes} onChange={(v) => set({ notes: v })} rows={3} placeholder="Printed under the totals (optional)" />
            </Card>
          </div>
        </main>

        {picking !== null && members ? (
          <PiecePicker
            members={members}
            saved={record?.projectId === c.projectId ? record.groups.flatMap((g) => g.items) : []}
            draft={pieces}
            onAdd={(lines) => setC((x) => ({ ...x, groups: x.groups.map((g, i) => (i === picking ? { ...g, items: [...g.items, ...lines] } : g)) }))}
            onClose={() => setPicking(null)}
          />
        ) : null}
        {showPreview ? (
          <aside className="hidden w-[44%] max-w-[760px] shrink-0 border-l border-slate-200 xl:block">
            <LivePreview challan={doc} />
          </aside>
        ) : null}
      </div>
    </div>
  );
}

function PartyCard({ title, p, onChange, action, required }: { title: string; p: ChallanParty; onChange: (p: ChallanParty) => void; action?: React.ReactNode; required?: boolean }) {
  const set = (patch: Partial<ChallanParty>) => onChange({ ...p, ...patch });
  return (
    <Card title={title} actions={action}>
      <div className="space-y-3">
        <TextField label="Name" required={required} value={p.name} onChange={(v) => set({ name: v })} />
        <TextArea label="Address" rows={3} value={p.address} onChange={(v) => set({ address: v })} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label="PIN" value={p.pin} onChange={(v) => set({ pin: v })} />
          <TextField label="GSTIN/UIN" value={p.gstin} onChange={(v) => set({ gstin: v.toUpperCase(), stateCode: p.stateCode || stateCode(p.stateName, v) })} />
          <TextField label="State" value={p.stateName} onChange={(v) => set({ stateName: v, stateCode: stateCode(v, p.gstin) || p.stateCode })} />
          <TextField label="State code" value={p.stateCode} onChange={(v) => set({ stateCode: v })} />
        </div>
      </div>
    </Card>
  );
}

const REF_FIELDS: { key: keyof ChallanRefs; label: string; date?: boolean; wide?: boolean }[] = [
  { key: "vehicleNo", label: "Motor vehicle no." },
  { key: "dispatchedThrough", label: "Dispatched through" },
  { key: "destination", label: "Destination" },
  { key: "lrNo", label: "Bill of lading / LR-RR no." },
  { key: "dispatchDocNo", label: "Dispatch doc no." },
  { key: "paymentTerms", label: "Mode / terms of payment" },
  { key: "buyerOrderNo", label: "Buyer's order no." },
  { key: "buyerOrderDate", label: "Buyer's order date", date: true },
  { key: "referenceNo", label: "Reference no." },
  { key: "referenceDate", label: "Reference date", date: true },
  { key: "otherReferences", label: "Other references", wide: true },
  { key: "termsOfDelivery", label: "Terms of delivery", wide: true },
];

function RefsCard({ refs, onChange }: { refs: ChallanRefs; onChange: (r: ChallanRefs) => void }) {
  return (
    <Card title="Dispatch details">
      <div className="grid gap-3 sm:grid-cols-2">
        {REF_FIELDS.map((f) => (
          <TextField key={f.key} className={f.wide ? "sm:col-span-2" : ""} label={f.label} type={f.date ? "date" : "text"} value={refs[f.key]} onChange={(v) => onChange({ ...refs, [f.key]: f.key === "vehicleNo" ? v.toUpperCase() : v })} />
        ))}
      </div>
    </Card>
  );
}
