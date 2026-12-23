"use client";

import { FileSpreadsheet, Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorList } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { Button, Card, NumberField, Select, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal, OptionsMenu } from "@/components/ui/overlays";
import { memberRepo, type MemberCategory, type MemberFields, type MemberView, type SiteWork } from "@/lib/members";
import { useSiteWorkAction } from "@/lib/members/hooks";
import { categoryLabel, MEMBER_CATEGORIES, totalsByCategory } from "@/lib/members/register";
import type { Project } from "@/lib/projects/types";
import { count, issuesOf, select, tonnes } from "./bits";
import { ImportMembers } from "./ImportMembers";

type Where = "" | "toSend" | "onWay" | "toErect" | "toReplace";
const WHERE: Record<Where, [string, (m: MemberView) => boolean]> = {
  "": ["Anywhere", () => true],
  toSend: ["Still to send", (m) => m.dispatched < m.qty],
  onWay: ["On the way", (m) => m.onWay > 0],
  toErect: ["At site, not erected", (m) => m.received > m.erected],
  toReplace: ["To be replaced", (m) => m.toReplace > 0],
};
const PAGE = 100;

export function Register({ data, p }: { data: SiteWork; p: Project }) {
  const toast = useToast();
  const run = useSiteWorkAction(p.id);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<MemberCategory | "">("");
  const [where, setWhere] = useState<Where>("");
  const [limit, setLimit] = useState(PAGE);
  const [dialog, setDialog] = useState<"import" | "add" | MemberView | null>(null);
  const { members, access } = data;
  const q = search.trim().toLowerCase();
  const shown = members.filter((m) => (!category || m.category === category) && WHERE[where][1](m) && (!q || `${m.mark} ${m.section} ${m.lot}`.toLowerCase().includes(q)));
  const unused = members.filter((m) => !m.dispatched && !m.replaced && !m.erected);

  const remove = (list: MemberView[], question: string) => {
    if (!window.confirm(question)) return;
    run.mutate(() => memberRepo.removeMembers(p.id, list.map((m) => m.id)), { onSuccess: () => toast(list.length === 1 ? `${list[0].mark} removed` : `${count(list.length)} marks removed`), onError: (e) => toast(issuesOf(e).join(" "), "error") });
  };
  const buttons = access.canManage ? (
    <>
      <Button variant={members.length ? "secondary" : "primary"} onClick={() => setDialog("import")}>
        <Icon icon={FileSpreadsheet} />
        Import list
      </Button>
      <Button onClick={() => setDialog("add")}>
        <Icon icon={Plus} />
        Add mark
      </Button>
    </>
  ) : null;
  const dialogs =
    dialog === "import" ? <ImportMembers projectId={p.id} onClose={() => setDialog(null)} /> : dialog ? <MemberDialog projectId={p.id} member={dialog === "add" ? null : dialog} onClose={() => setDialog(null)} /> : null;

  if (!members.length)
    return (
      <>
        <EmptyState title="No members yet">
          <p className="mb-4">Import the member list of the design (Excel or CSV) with piece marks, lengths, quantities and weights. Challans, receipts and erection then use these marks.</p>
          <div className="flex flex-wrap justify-center gap-2">{buttons}</div>
        </EmptyState>
        {dialogs}
      </>
    );
  return (
    <>
      <Card title="By type">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[30rem] text-sm">
            <thead className="text-right text-xs text-slate-500">
              <tr>
                <th className="py-1.5 pr-3 text-left font-medium">Type</th>
                <th className="px-3 py-1.5 font-medium">Pieces</th>
                <th className="px-3 py-1.5 font-medium">Weight</th>
                <th className="px-3 py-1.5 font-medium">Dispatched</th>
                <th className="px-3 py-1.5 font-medium">Received</th>
                <th className="py-1.5 pl-3 font-medium">Erected</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-right tabular-nums">
              {totalsByCategory(members).map((t) => (
                <tr key={t.category}>
                  <th scope="row" className="py-2 pr-3 text-left font-medium text-slate-900">
                    {categoryLabel(t.category)}
                  </th>
                  <td className="px-3 py-2">{count(t.pieces)}</td>
                  <td className="whitespace-nowrap px-3 py-2">{tonnes(t.kg)}</td>
                  {[t.dispatchedKg, t.receivedKg, t.erectedKg].map((kg, i) => (
                    <td key={i} className="px-3 py-2 last:pr-0">
                      {Math.floor((kg / t.kg) * 100)}%
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <input type="search" aria-label="Search members" placeholder="Search mark, section or lot…" value={search} onChange={(e) => setSearch(e.target.value)} className={`${select} min-w-0 flex-1 basis-48 px-3`} />
        <select aria-label="Filter by type" value={category} onChange={(e) => setCategory(e.target.value as MemberCategory | "")} className={select}>
          <option value="">All types</option>
          {MEMBER_CATEGORIES.filter((c) => members.some((m) => m.category === c.value)).map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <select aria-label="Filter by where the pieces are" value={where} onChange={(e) => setWhere(e.target.value as Where)} className={select}>
          {(Object.keys(WHERE) as Where[]).map((w) => (
            <option key={w} value={w}>
              {WHERE[w][0]}
            </option>
          ))}
        </select>
        {access.canManage ? (
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {buttons}
            <OptionsMenu
              label="More for the register"
              items={[{ label: `Remove unused marks (${count(unused.length)})`, danger: true, onSelect: () => unused.length && remove(unused, `Remove ${count(unused.length)} marks that are on no challan? This can't be undone.`) }]}
            />
          </span>
        ) : null}
      </div>

      {shown.length ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="stack-table w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Mark</th>
                <th className="px-3 py-2.5">Section and length</th>
                <th className="px-3 py-2.5 text-right">Pieces</th>
                <th className="px-3 py-2.5 text-right">Dispatched</th>
                <th className="px-3 py-2.5 text-right">Received</th>
                <th className="px-3 py-2.5 text-right">Erected</th>
                <th className="w-12" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.slice(0, limit).map((m) => (
                <tr key={m.id} data-testid="member-row">
                  <td className="px-4 py-2.5">
                    <span className="font-medium text-slate-900">{m.mark}</span>
                    <span className="block text-xs text-slate-500">
                      {categoryLabel(m.category)}
                      {m.lot ? ` · Lot ${m.lot}` : ""}
                    </span>
                    {m.toReplace ? <span className="mt-1 inline-block rounded-md bg-red-50 px-2 py-0.5 text-xs font-medium text-red-800">{m.toReplace} to replace</span> : null}
                    {m.onWay ? <span className="ml-1 mt-1 inline-block rounded-md bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-900">{m.onWay} on the way</span> : null}
                  </td>
                  <td data-label="Section and length" className="px-3 py-2.5 text-slate-700">
                    {m.section || "–"}
                    <span className="block text-xs text-slate-500">
                      {count(m.lengthMm)} mm · {count(m.unitWeightKg)} kg each
                    </span>
                  </td>
                  {(
                    [
                      ["Pieces", m.qty],
                      ["Dispatched", m.dispatched],
                      ["Received", m.received],
                      ["Erected", m.erected],
                    ] as const
                  ).map(([label, n]) => (
                    <td key={label} data-half data-label={label} className={`px-3 py-2.5 text-right tabular-nums ${label !== "Pieces" && n >= m.qty ? "font-medium text-emerald-700" : "text-slate-900"}`}>
                      {count(n)}
                    </td>
                  ))}
                  <td data-menu className="px-2 py-2">
                    {access.canManage ? (
                      <OptionsMenu
                        label={`More for ${m.mark}`}
                        items={[{ label: "Edit", onSelect: () => setDialog(m) }, ...(unused.includes(m) ? [{ label: "Remove", danger: true, onSelect: () => remove([m], `Remove ${m.mark} from the register?`) }] : [])]}
                      />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length > limit ? (
            <div className="border-t border-slate-100 p-3 text-center">
              <Button onClick={() => setLimit((n) => n + PAGE)}>Show more ({count(shown.length - limit)} left)</Button>
            </div>
          ) : null}
        </div>
      ) : (
        <EmptyState title="No members match these filters" />
      )}
      {dialogs}
    </>
  );
}

function MemberDialog({ projectId, member, onClose }: { projectId: string; member: MemberView | null; onClose: () => void }) {
  const toast = useToast();
  const run = useSiteWorkAction(projectId);
  const [mark, setMark] = useState(member?.mark ?? "");
  const [category, setCategory] = useState<MemberCategory>(member?.category ?? "column");
  const [section, setSection] = useState(member?.section ?? "");
  const [lengthMm, setLength] = useState<number | null>(member?.lengthMm ?? null);
  const [qty, setQty] = useState<number | null>(member?.qty ?? null);
  const [unitWeightKg, setWeight] = useState<number | null>(member?.unitWeightKg ?? null);
  const [lot, setLot] = useState(member?.lot ?? "");
  const [issues, setIssues] = useState<string[]>([]);
  const input: MemberFields = { mark, category, section, lengthMm: lengthMm ?? 0, qty: qty ?? 0, unitWeightKg: unitWeightKg ?? 0, lot };
  return (
    <Modal
      open
      onClose={onClose}
      title={member ? `Edit ${member.mark}` : "Add mark"}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={run.isPending} onClick={() => run.mutate(() => memberRepo.saveMember(projectId, input, !member), { onSuccess: () => (toast("Register saved"), onClose()), onError: (e) => setIssues(issuesOf(e)) })}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        {member ? null : <TextField label="Piece mark" required value={mark} onChange={setMark} />}
        <Select label="Type" className={member ? "col-span-2" : ""} value={category} onChange={setCategory} options={MEMBER_CATEGORIES} />
        <TextField className="col-span-2" label="Section" value={section} onChange={setSection} placeholder="e.g. 300-800x6" />
        <NumberField label="Length" required suffix="mm" value={lengthMm} onChange={setLength} />
        <NumberField label="Weight of one piece" required suffix="kg" value={unitWeightKg} onChange={setWeight} />
        <NumberField label="Pieces" required value={qty} onChange={setQty} />
        <TextField label="Dispatch lot" value={lot} onChange={setLot} />
        <div className="col-span-2">
          <ErrorList issues={issues} />
        </div>
      </div>
    </Modal>
  );
}
