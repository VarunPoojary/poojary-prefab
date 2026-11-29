"use client";

import { FileText, Upload, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { EmptyState, InfoRow, LoadingRows, PageContainer, PageHeader } from "@/components/crm/ui";
import { StatTile } from "@/components/dashboards/parts";
import { ExpenseBadge } from "@/components/expenses/bits";
import { FileLink } from "@/components/files/Files";
import { useToast } from "@/components/Providers";
import { Button, Card, Select } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { formatPhone } from "@/lib/crm/rules";
import { savedLabel, uploadFile } from "@/lib/files";
import { formatBytes, formatDate } from "@/lib/format";
import { formatPaise } from "@/lib/paise";
import { useList } from "@/lib/settings/hooks";
import { vendorRepo } from "@/lib/vendors";
import { useVendor, useVendorAccess, useVendorActivity, useVendorMutation } from "@/lib/vendors/hooks";
import type { Vendor } from "@/lib/vendors/types";
import { CategoryChips, Stars, issuesOf } from "./bits";

const ROLE_LABEL: Record<string, string> = { sales: "Sales", accounts: "Accounts", owner: "Owner", other: "Other" };

/** One vendor: details, contacts, bank, documents, and everything bought from / paid to them. */
export function VendorDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data: access } = useVendorAccess();
  const { data: v, error, isPending } = useVendor(id);
  const { data: act } = useVendorActivity(id);
  const setActive = useVendorMutation((active: boolean) => vendorRepo.setActive(id, active));

  if (error) return <PageContainer><EmptyState title="Vendor not found." /></PageContainer>;
  if (isPending || !v) return <PageContainer><LoadingRows /></PageContainer>;
  const money = !!access?.canSeeMoney;
  const s = act?.stats;

  return (
    <PageContainer wide>
      <PageHeader
        back={{ href: "/vendors", label: "Vendors" }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {v.name}
            <span className="ref-code text-base font-normal text-slate-500">{v.code}</span>
            {!v.active ? <span className="rounded-lg bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Inactive</span> : null}
          </span>
        }
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <CategoryChips values={v.categories} />
            <Stars value={v.rating} />
            {[v.city, v.state].filter(Boolean).join(", ")}
          </span>
        }
        actions={
          access?.canEdit ? (
            <>
              <Button variant="ghost" onClick={() => setActive.mutate(!v.active, { onSuccess: () => toast(`Vendor marked ${v.active ? "inactive" : "active"}`), onError: (e) => toast(e.message, "error") })}>
                {v.active ? "Mark inactive" : "Mark active"}
              </Button>
              <Button onClick={() => router.push(`/vendors/${v.id}/edit`)}>Edit</Button>
            </>
          ) : null
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="vendor-tiles">
        <StatTile label="Purchases" value={s ? s.purchases : "…"} note={s?.lastPurchase ? `last ${formatDate(s.lastPurchase)}` : "inventory entries"} />
        <StatTile label="Expenses" value={s ? s.expenses : "…"} note="bills paid to them" />
        {money ? <StatTile label="Spent this FY" value={s?.spentFyPaise != null ? formatPaise(s.spentFyPaise) : "…"} note="accepted + paid" /> : null}
        {money ? (
          <StatTile
            label="Unpaid bills"
            value={s?.unpaidPaise != null ? formatPaise(s.unpaidPaise) : "…"}
            note={s?.overduePaise ? `${formatPaise(s.overduePaise)} overdue` : v.creditDays !== null ? `${v.creditDays} days credit` : "no credit terms"}
            tone={s?.overduePaise ? "bad" : undefined}
          />
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <div className="space-y-4">
          <Card title="Contacts">
            {v.contacts.length ? (
              <ul className="divide-y divide-slate-100 text-sm">
                {v.contacts.map((c) => (
                  <li key={c.id} className="py-2">
                    <div className="font-medium text-slate-900">
                      {c.name} <span className="text-xs font-normal text-slate-500">· {ROLE_LABEL[c.role] ?? c.role}{c.primary ? " · primary" : ""}</span>
                    </div>
                    <div className="text-slate-600">
                      {c.phone ? <a href={`tel:${c.phone}`} className="hover:underline">{formatPhone(c.phone)}</a> : null}
                      {c.phone && c.email ? " · " : null}
                      {c.email ? <a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a> : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">No contact persons.</p>
            )}
          </Card>
          <Card title="Details">
            <dl>
              <InfoRow label="Supplies">{v.supplies}</InfoRow>
              <InfoRow label="GSTIN">{v.gstin}</InfoRow>
              {money ? <InfoRow label="PAN">{v.pan}</InfoRow> : null}
              <InfoRow label="Address">{[v.address, v.city, v.state].filter(Boolean).join(", ")}</InfoRow>
              <InfoRow label="Credit days">{v.creditDays !== null ? `${v.creditDays} days after the bill` : ""}</InfoRow>
              <InfoRow label="Rating">{v.rating ? <span className="inline-flex items-center gap-2"><Stars value={v.rating} />{v.ratingNote}</span> : ""}</InfoRow>
              <InfoRow label="Notes">{v.notes}</InfoRow>
            </dl>
          </Card>
          {money ? (
            <Card title="Bank details" description="Seen only by people who pay vendors.">
              {v.bank ? (
                <dl>
                  <InfoRow label="Account name">{v.bank.accountName}</InfoRow>
                  <InfoRow label="Bank">{v.bank.bankName}</InfoRow>
                  <InfoRow label="Account number"><span className="font-mono">{v.bank.accountNumber}</span></InfoRow>
                  <InfoRow label="IFSC"><span className="font-mono">{v.bank.ifsc}</span></InfoRow>
                </dl>
              ) : (
                <p className="text-sm text-slate-500">No bank details yet.</p>
              )}
            </Card>
          ) : null}
          <DocumentsCard v={v} canEdit={!!access?.canEdit} />
        </div>

        <div className="space-y-4">
          <Card title="Purchase history" description="Inventory purchases from this vendor and material returned to them.">
            {!act ? (
              <LoadingRows />
            ) : act.purchases.length ? (
              <ul className="divide-y divide-slate-100 text-sm" data-testid="vendor-purchases">
                {act.purchases.map((p) => (
                  <li key={p.id} className={`py-2 ${p.cancelled ? "text-slate-400 line-through" : ""}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium text-slate-900">{p.items}</span>
                      <span className="whitespace-nowrap text-xs text-slate-500">{formatDate(p.date)}</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {p.type === "adjust" ? <span className="mr-1 rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-900">Returned to vendor</span> : null}
                      <span className="ref-code">{p.code}</span> · {p.projectId ? <Link href={`/projects/${p.projectId}/inventory`} className="hover:underline">{p.where}</Link> : p.where}
                      {p.reference ? ` · bill ${p.reference}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">Nothing bought from this vendor through Inventory yet.</p>
            )}
          </Card>

          {money ? (
            <Card title="Expenses" description={`Bills paid to this vendor on projects. Due ${v.creditDays ?? 0} days after the bill date.`}>
              {!act?.expenses ? (
                <LoadingRows />
              ) : act.expenses.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm" data-testid="vendor-expenses">
                    <thead className="text-left text-xs text-slate-500">
                      <tr>
                        <th className="py-2 pr-3">Date</th>
                        <th className="py-2 pr-3">Expense</th>
                        <th className="py-2 pr-3 text-right">Amount</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {act.expenses.map((e) => (
                        <tr key={e.id} className={e.overdue ? "bg-red-50/60" : ""}>
                          <td className="whitespace-nowrap py-2 pr-3 text-xs text-slate-600">{formatDate(e.date)}</td>
                          <td className="py-2 pr-3">
                            <Link href={`/projects/${e.projectId}/expenses`} className="text-slate-900 hover:underline">
                              {e.description}
                            </Link>
                            <div className="text-xs text-slate-500">
                              <span className="ref-code">{e.code}</span>
                              {e.billNumber ? ` · bill ${e.billNumber}` : ""}
                              {e.status === "accepted" ? <span className={e.overdue ? " font-medium text-red-700" : ""}> · due {formatDate(e.dueDate)}{e.overdue ? " – overdue" : ""}</span> : null}
                            </div>
                          </td>
                          <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums">{formatPaise(e.amountPaise)}</td>
                          <td className="py-2">
                            <ExpenseBadge status={e.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No expenses paid to this vendor yet.</p>
              )}
            </Card>
          ) : null}

          <Card title="Projects supplied">
            {!act ? (
              <LoadingRows />
            ) : act.projects.length ? (
              <ul className="divide-y divide-slate-100 text-sm" data-testid="vendor-projects">
                {act.projects.map((p) => (
                  <li key={p.projectId} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                    <Link href={`/projects/${p.projectId}`} className="min-w-0 hover:underline">
                      <span className="ref-code mr-2 text-xs text-slate-500">{p.code}</span>
                      <span className="text-slate-900">{p.name}</span>
                    </Link>
                    <span className="text-xs text-slate-500">
                      {[p.purchases ? `${p.purchases} purchase${p.purchases === 1 ? "" : "s"}` : "", p.expenses ? `${p.expenses} expense${p.expenses === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}
                      {p.spentPaise ? <b className="ml-2 font-medium tabular-nums text-slate-900">{formatPaise(p.spentPaise)}</b> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">No project purchases or expenses yet.</p>
            )}
          </Card>
        </div>
      </div>
    </PageContainer>
  );
}

/** GST certificate, cancelled cheque, rate contract… (compressed on the device like other uploads). */
function DocumentsCard({ v, canEdit }: { v: Vendor; canEdit: boolean }) {
  const toast = useToast();
  const kinds = useList("vendorDocTypes");
  const [kind, setKind] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const add = useVendorMutation((d: Parameters<typeof vendorRepo.addDocument>[1]) => vendorRepo.addDocument(v.id, d));
  const remove = useVendorMutation((docId: string) => vendorRepo.removeDocument(v.id, docId));
  return (
    <Card title="Documents">
      {v.documents.length ? (
        <ul className="mb-3 divide-y divide-slate-100 text-sm" data-testid="vendor-documents">
          {v.documents.map((d) => (
            <li key={d.id} className="flex items-center gap-2 py-2">
              <Icon icon={FileText} className="shrink-0 text-slate-500" />
              <span className="min-w-0 flex-1">
                <FileLink file={{ fileId: d.fileId, name: d.name }} />
                <span className="block text-xs text-slate-500">
                  {kinds.label(d.kind)} · {formatBytes(d.size)} · {formatDate(d.uploadedAt.slice(0, 10))}
                </span>
              </span>
              {canEdit ? (
                <button type="button" aria-label={`Remove ${d.name}`} className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-red-700" onClick={() => window.confirm(`Remove ${d.name}?`) && remove.mutate(d.id, { onError: (e) => toast(e.message, "error") })}>
                  <Icon icon={X} size={14} />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-3 text-sm text-slate-500">No documents.</p>
      )}
      {canEdit ? (
        <div className="flex flex-wrap items-end gap-2">
          <Select label="Document type" value={kind} onChange={setKind} options={[{ value: "", label: "Choose…" }, ...kinds.items.map((k) => ({ value: k.value, label: k.label }))]} />
          <input
            ref={input}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif"
            className="hidden"
            aria-label="Upload vendor document"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setBusy("Compressing…");
              try {
                const m = await uploadFile(f, { profile: "document", onProgress: setBusy });
                await add.mutateAsync({ kind, name: m.name, fileId: m.id, type: m.type, size: m.size });
                const saved = savedLabel(m, formatBytes);
                toast(`${m.name} added${saved ? ` (${saved})` : ""}`);
                setKind("");
              } catch (err) {
                toast(issuesOf(err).join(" "), "error");
              }
              setBusy(null);
            }}
          />
          <Button disabled={!kind || !!busy} onClick={() => input.current?.click()} title={!kind ? "Choose the document type first" : undefined}>
            <Icon icon={Upload} size={14} />
            {busy ?? "Upload"}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
