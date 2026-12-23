"use client";

import { useState } from "react";
import { CountInput, count, select, tonnes } from "@/components/sitework/bits";
import { Button } from "@/components/ui/fields";
import { Modal } from "@/components/ui/overlays";
import { newLine } from "@/lib/challans/rules";
import type { ChallanLine } from "@/lib/challans/types";
import { MEMBER_CATEGORIES, memberText, weightKg } from "@/lib/members/register";
import { available } from "@/lib/members/rules";
import type { MemberCategory, MemberView } from "@/lib/members/types";

const SHOWN = 80;
const piecesOf = (lines: ChallanLine[]) => lines.flatMap((l) => (l.kind === "piece" && l.memberId ? [{ memberId: l.memberId, qty: Number(l.qty ?? 0), replacement: !!l.replacement }] : []));

/** Marks of the register that can still go on this challan. `saved` and `draft` are its lines as stored and as typed now. */
export function PiecePicker({ members, saved, draft, onAdd, onClose }: { members: MemberView[]; saved: ChallanLine[]; draft: ChallanLine[]; onAdd: (lines: ChallanLine[]) => void; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<MemberCategory | "">("");
  const [qty, setQty] = useState<Record<string, number | null>>({});
  const own = piecesOf(saved);
  const taken = piecesOf(draft);
  const rows = members.flatMap((m) => {
    const left = available(m, own);
    const used = (replacement: boolean) => taken.filter((l) => l.memberId === m.id && l.replacement === replacement).reduce((n, l) => n + l.qty, 0);
    return [
      { key: `${m.id}|r`, m, replacement: true, left: left.replacement - used(true) },
      { key: `${m.id}|n`, m, replacement: false, left: left.normal - used(false) },
    ].filter((r) => r.left > 0);
  });
  // Replacements first: the site waits for them.
  rows.sort((a, b) => Number(b.replacement) - Number(a.replacement));
  const q = search.trim().toLowerCase();
  const match = rows.filter((r) => qty[r.key] || ((!category || r.m.category === category) && (!q || `${r.m.mark} ${r.m.section} ${r.m.lot}`.toLowerCase().includes(q))));
  const chosen = rows.filter((r) => qty[r.key]);
  const over = chosen.some((r) => qty[r.key]! > r.left);
  const add = () => {
    onAdd(chosen.map((r) => newLine("piece", { memberId: r.m.id, replacement: r.replacement, description: `${memberText(r.m)}${r.replacement ? " (replacement)" : ""}`, qty: qty[r.key] })));
    onClose();
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Add piece marks"
      footer={
        <>
          <span className="mr-auto self-center text-sm text-slate-600">
            {count(chosen.reduce((n, r) => n + qty[r.key]!, 0))} pieces, {tonnes(weightKg(chosen.map((r) => ({ qty: qty[r.key]!, unitWeightKg: r.m.unitWeightKg }))))}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!chosen.length || over} onClick={add}>
            Add
          </Button>
        </>
      }
    >
      {rows.length ? (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <input type="search" aria-label="Search piece marks" placeholder="Search mark, section or lot…" value={search} onChange={(e) => setSearch(e.target.value)} className={`${select} min-w-0 flex-1 basis-48 px-3`} />
            <select aria-label="Type" value={category} onChange={(e) => setCategory(e.target.value as MemberCategory | "")} className={select}>
              <option value="">All types</option>
              {MEMBER_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <Button onClick={() => setQty((old) => ({ ...old, ...Object.fromEntries(match.map((r) => [r.key, r.left])) }))}>All {count(match.length)} in full</Button>
          </div>
          <ul className="divide-y divide-slate-100">
            {match.slice(0, SHOWN).map((r) => (
              <li key={r.key} className="flex items-center gap-2 py-2 text-sm" data-testid="piece-option">
                <span className="min-w-0 flex-1 break-words">
                  <b className="font-medium text-slate-900">{r.m.mark}</b> {r.replacement ? <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-800">Replacement</span> : null}
                  <span className="block text-xs text-slate-500">
                    {[r.m.section, `${count(r.m.lengthMm)} mm`, `${count(r.m.unitWeightKg)} kg`, r.m.lot && `Lot ${r.m.lot}`].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-slate-500">{count(r.left)} left</span>
                <CountInput label={`${r.m.mark}${r.replacement ? " replacement" : ""} pieces`} value={qty[r.key] ?? null} max={r.left} onChange={(n) => setQty((old) => ({ ...old, [r.key]: n }))} />
                <Button size="sm" variant="ghost" aria-label={`All of ${r.m.mark}`} onClick={() => setQty((old) => ({ ...old, [r.key]: r.left }))}>
                  All
                </Button>
              </li>
            ))}
          </ul>
          {match.length > SHOWN ? <p className="mt-2 text-xs text-slate-500">{count(match.length - SHOWN)} more marks: use the search.</p> : null}
        </>
      ) : (
        <p className="text-sm text-slate-600">{members.length ? "Every piece of the register is already on a challan." : "This project has no member register yet. Import it in the project, under Site work."}</p>
      )}
    </Modal>
  );
}
