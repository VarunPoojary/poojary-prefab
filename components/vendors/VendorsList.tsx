"use client";

import { Download, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { EmptyState, ErrorList, LoadingRows, PageContainer, PageHeader, useDebounced } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { Button, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal, OptionsMenu } from "@/components/ui/overlays";
import { formatPhone } from "@/lib/crm/rules";
import { formatDate } from "@/lib/format";
import { formatPaise } from "@/lib/paise";
import { useList } from "@/lib/settings/hooks";
import { vendorRepo } from "@/lib/vendors";
import { usePastNames, useVendorAccess, useVendorMutation, useVendors } from "@/lib/vendors/hooks";
import { primaryContact } from "@/lib/vendors/rules";
import type { ImportChoice, ImportGroup, VendorListItem, VendorListParams } from "@/lib/vendors/types";
import { CategoryChips, Stars, issuesOf } from "./bits";

const selectCls = "rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm";

/** Vendors: every supplier once, with what was bought from them and (for people who pay) spend and unpaid bills. */
export function VendorsList() {
  const router = useRouter();
  const toast = useToast();
  const cats = useList("vendorCategories");
  const { data: access } = useVendorAccess();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<NonNullable<VendorListParams["status"]>>("active");
  const [category, setCategory] = useState("");
  const [city, setCity] = useState("");
  const [minRating, setMinRating] = useState(0);
  const [importing, setImporting] = useState(false);
  const [toDelete, setToDelete] = useState<VendorListItem | null>(null);
  const q = useDebounced(search, 250);
  const { data, isPending, error, refetch } = useVendors({ search: q, status, category, city, minRating });
  const { data: everyone } = useVendors({ status: "all" });
  const cities = useMemo(() => [...new Set((everyone ?? []).map((v) => v.city.trim()).filter(Boolean))].sort(), [everyone]);
  const setActive = useVendorMutation((v: { id: string; active: boolean }) => vendorRepo.setActive(v.id, v.active));
  const del = useVendorMutation((id: string) => vendorRepo.remove(id));
  const money = !!access?.canSeeMoney;
  const filtered = !!(q || category || city || minRating || status !== "active");

  if (access && !access.canView) return <PageContainer><EmptyState title="Your role doesn't include Vendors." /></PageContainer>;

  const menu = (v: VendorListItem) => [
    { label: "Open", onSelect: () => router.push(`/vendors/${v.id}`) },
    ...(access?.canEdit
      ? [
          { label: "Edit", onSelect: () => router.push(`/vendors/${v.id}/edit`) },
          {
            label: v.active ? "Mark inactive" : "Mark active",
            onSelect: () => setActive.mutate({ id: v.id, active: !v.active }, { onSuccess: () => toast(`${v.name} marked ${v.active ? "inactive" : "active"}`), onError: (e) => toast(e.message, "error") }),
          },
          ...(v.stats.purchases === 0 && v.stats.expenses === 0 ? [{ label: "Delete", danger: true, onSelect: () => setToDelete(v) }] : []),
        ]
      : []),
  ];

  return (
    <PageContainer wide>
      <PageHeader
        title="Vendors"
        subtitle="Suppliers, transporters, crane owners, contractors and consultants – each once, with everything bought from or paid to them."
        actions={
          <>
            {access?.isAdmin ? (
              <Button onClick={() => setImporting(true)}>
                <Icon icon={Download} />
                Import from past entries
              </Button>
            ) : null}
            {access?.canEdit ? (
              <Button variant="primary" onClick={() => router.push("/vendors/new")}>
                <Icon icon={Plus} />
                Add vendor
              </Button>
            ) : null}
          </>
        }
      />
      <div className="filter-bar mb-4 flex flex-wrap items-center gap-2">
        <input
          type="search"
          aria-label="Search vendors"
          placeholder="Search name, code, contact, phone, GSTIN, city or what they supply…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-[260px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100"
        />
        <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className={selectCls}>
          <option value="">All categories</option>
          {cats.items.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <select aria-label="City" value={city} onChange={(e) => setCity(e.target.value)} className={selectCls}>
          <option value="">All cities</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select aria-label="Rating" value={minRating} onChange={(e) => setMinRating(Number(e.target.value))} className={selectCls}>
          <option value={0}>Any rating</option>
          {[4, 3, 2].map((r) => (
            <option key={r} value={r}>
              {r}★ and up
            </option>
          ))}
        </select>
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={selectCls}>
          <option value="active">Active vendors</option>
          <option value="inactive">Inactive vendors</option>
          <option value="all">All vendors</option>
        </select>
        <span className="ml-auto text-xs text-slate-500">{data ? `${data.length} vendor${data.length === 1 ? "" : "s"}` : ""}</span>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {error ? (
          <EmptyState title="Could not load vendors">
            <Button onClick={() => void refetch()}>Retry</Button>
          </EmptyState>
        ) : isPending ? (
          <LoadingRows />
        ) : data.length === 0 ? (
          <EmptyState title={filtered ? "No vendors match these filters." : "No vendors yet."}>
            {!filtered && access?.canEdit ? (
              <Link href="/vendors/new" className="font-medium text-red-700 hover:underline">
                Add your first vendor
              </Link>
            ) : null}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="stack-table w-full min-w-[960px] text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3">Vendor</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">City</th>
                  <th className="px-4 py-3">Supplies</th>
                  <th className="px-4 py-3">Rating</th>
                  <th className="px-4 py-3">Last purchase</th>
                  {money ? <th className="px-4 py-3 text-right">Spent this FY</th> : null}
                  {money ? <th className="px-4 py-3 text-right">Unpaid</th> : null}
                  <th className="w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.map((v) => {
                  const p = primaryContact(v);
                  return (
                    <tr key={v.id} data-testid="vendor-row" className="cursor-pointer hover:bg-slate-50" onClick={() => router.push(`/vendors/${v.id}`)}>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-medium text-slate-900">{v.name}</span>
                          <span className="ref-code text-xs text-slate-500">{v.code}</span>
                          {!v.active ? <span className="rounded-md bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-600">Inactive</span> : null}
                        </div>
                        <div className="mt-1">
                          <CategoryChips values={v.categories} />
                        </div>
                      </td>
                      <td data-half data-label="Contact" className="px-4 py-3 text-slate-700">
                        {p ? (
                          <>
                            <div>{p.name}</div>
                            {p.phone ? <div className="whitespace-nowrap text-xs text-slate-500">{formatPhone(p.phone)}</div> : null}
                          </>
                        ) : (
                          "–"
                        )}
                      </td>
                      <td data-half data-label="City" className="px-4 py-3 text-slate-700">{v.city || "–"}</td>
                      <td data-mobile-hide className="max-w-[16rem] px-4 py-3 text-slate-700">
                        <span className="line-clamp-2">{v.supplies || "–"}</span>
                      </td>
                      <td data-half data-label="Rating" className="px-4 py-3">
                        <Stars value={v.rating} size={12} />
                      </td>
                      <td data-half data-label="Last purchase" className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                        {v.stats.lastPurchase ? formatDate(v.stats.lastPurchase) : "–"}
                      </td>
                      {money ? (
                        <td data-half data-label="Spent this FY" className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-900">
                          {v.stats.spentFyPaise ? formatPaise(v.stats.spentFyPaise) : "–"}
                        </td>
                      ) : null}
                      {money ? (
                        <td data-half data-label="Unpaid" className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                          {v.stats.unpaidPaise ? (
                            <>
                              <span className="text-slate-900">{formatPaise(v.stats.unpaidPaise)}</span>
                              {v.stats.overduePaise ? <span className="block text-xs font-medium text-red-700">{formatPaise(v.stats.overduePaise)} overdue</span> : null}
                            </>
                          ) : (
                            "–"
                          )}
                        </td>
                      ) : null}
                      <td data-menu className="px-2 py-3" onClick={(ev) => ev.stopPropagation()}>
                        <OptionsMenu label={`Options for ${v.name}`} items={menu(v)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {importing ? <ImportVendorsDialog onClose={() => setImporting(false)} /> : null}
      <Modal
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title="Delete vendor?"
        footer={
          <>
            <Button onClick={() => setToDelete(null)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={del.isPending}
              onClick={() =>
                del.mutate(toDelete!.id, {
                  onSuccess: () => {
                    toast(`${toDelete!.name} deleted`);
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
          <b>{toDelete?.name}</b> has no purchases or expenses and will be permanently deleted.
        </p>
      </Modal>
    </PageContainer>
  );
}

/** Admin: turn names typed in past purchases and expenses into vendors and link those entries. */
function ImportVendorsDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const { data: groups, isPending, error } = usePastNames(true);
  const { data: vendors } = useVendors({ status: "active" });
  const [picked, setPicked] = useState<Record<number, boolean>>({});
  const [names, setNames] = useState<Record<number, string>>({});
  const [targets, setTargets] = useState<Record<number, string>>({});
  const [issues, setIssues] = useState<string[]>([]);
  const run = useVendorMutation((c: ImportChoice[]) => vendorRepo.importNames(c));

  const isOn = (i: number) => picked[i] ?? true;
  const target = (g: ImportGroup, i: number) => targets[i] ?? g.existingId ?? "";
  const choices = (groups ?? [])
    .map((g, i) => ({ g, i }))
    .filter(({ i }) => isOn(i))
    .map(({ g, i }): ImportChoice => ({ names: g.spellings.map((s) => s.name), vendorId: target(g, i) || null, name: names[i] ?? g.name }));

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Import vendors from past entries"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={run.isPending || !choices.length}
            onClick={() =>
              run.mutate(choices, {
                onSuccess: (r) => {
                  toast(`${r.created} vendor${r.created === 1 ? "" : "s"} added, ${r.linked} past entr${r.linked === 1 ? "y" : "ies"} linked`);
                  onClose();
                },
                onError: (e) => setIssues(issuesOf(e)),
              })
            }
          >
            {run.isPending
              ? "Importing…"
              : `Import: ${choices.filter((c) => !c.vendorId).length} new, ${choices.filter((c) => c.vendorId).length} linked to existing`}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          Names typed as the vendor of purchases or as <i>Paid to</i> of expenses, not yet linked to a vendor. Similar spellings are grouped. Untick names that aren&apos;t vendors (people, one-off payees); casual labour is left out.
          New vendors get the category <i>Other</i> – edit them afterwards.
        </p>
        {error ? <ErrorList issues={issuesOf(error)} /> : null}
        {isPending ? (
          <LoadingRows />
        ) : !groups?.length ? (
          <EmptyState title="Every past entry is already linked to a vendor." />
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" data-testid="import-groups">
            {groups.map((g, i) => (
              <li key={g.spellings.map((s) => s.name).join("|")} className={`grid grid-cols-[auto_1fr] gap-3 px-3 py-3 ${isOn(i) ? "" : "opacity-60"}`}>
                <input type="checkbox" aria-label={`Import ${g.name}`} className="mt-2 h-4 w-4 accent-red-700" checked={isOn(i)} onChange={(e) => setPicked((p) => ({ ...p, [i]: e.target.checked }))} />
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {g.spellings.map((s) => (
                      <span key={s.name} className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                        “{s.name}” · {[s.purchases ? `${s.purchases} purchase${s.purchases === 1 ? "" : "s"}` : "", s.expenses ? `${s.expenses} expense${s.expenses === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ")}
                      </span>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="text-xs text-slate-600">
                      Link to
                      <select className={`${selectCls} mt-1 w-full`} value={target(g, i)} onChange={(e) => setTargets((t) => ({ ...t, [i]: e.target.value }))}>
                        <option value="">New vendor</option>
                        {(vendors ?? []).map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} ({v.code})
                          </option>
                        ))}
                      </select>
                    </label>
                    {!target(g, i) ? <TextField label="New vendor name" value={names[i] ?? g.name} onChange={(v) => setNames((n) => ({ ...n, [i]: v }))} /> : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}
