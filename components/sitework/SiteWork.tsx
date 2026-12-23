"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { EmptyState, LoadingRows } from "@/components/crm/ui";
import { Button } from "@/components/ui/fields";
import type { SiteWork as Data } from "@/lib/members";
import { useSiteWork } from "@/lib/members/hooks";
import { memberTotals } from "@/lib/members/register";
import type { Project } from "@/lib/projects/types";
import { AutoProgress } from "./AutoProgress";
import { tonnes } from "./bits";
import { Deliveries } from "./Deliveries";
import { Erection } from "./Erection";
import { Register } from "./Register";
import { Sheeting } from "./Sheeting";

const VIEWS = ["members", "deliveries", "erection", "sheeting"] as const;
type View = (typeof VIEWS)[number];

/** Site work tab: every piece from the register to the erected building, and the sheeting by bay. */
export function SiteWork({ p }: { p: Project }) {
  const { data, isPending, error, refetch } = useSiteWork(p.id);
  if (error)
    return (
      <EmptyState title="Could not load the site records">
        <p className="mb-3">{error.message}</p>
        <Button onClick={() => void refetch()}>Retry</Button>
      </EmptyState>
    );
  if (isPending) return <LoadingRows rows={4} />;
  return <Loaded data={data} p={p} />;
}

function Loaded({ data, p }: { data: Data; p: Project }) {
  const router = useRouter();
  const asked = useSearchParams().get("view") as View | null;
  const view: View = asked && VIEWS.includes(asked) ? asked : "members";
  const waiting = data.deliveries.filter((d) => !d.receipt).length;
  const labels: Record<View, string> = { members: "Members", deliveries: waiting ? `Deliveries (${waiting})` : "Deliveries", erection: "Erection", sheeting: "Sheeting" };
  const t = memberTotals(data.members);
  return (
    <div className="space-y-4">
      {data.members.length ? (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="steel-totals">
          {(
            [
              ["In the register", t.kg],
              ["Dispatched", t.dispatchedKg],
              ["Received", t.receivedKg],
              ["Erected", t.erectedKg],
            ] as const
          ).map(([label, kg]) => (
            <div key={label} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className="font-semibold tabular-nums text-slate-900">
                {tonnes(kg)}
                {label !== "In the register" ? <span className="ml-1.5 text-xs font-normal text-slate-500">{Math.floor((kg / t.kg) * 100)}%</span> : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      <AutoProgress data={data} p={p} />
      <div role="group" aria-label="Show" className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 sm:inline-grid sm:grid-cols-4">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => router.push(v === "members" ? "?" : `?view=${v}`, { scroll: false })}
            className={`min-h-9 rounded-md px-2 text-sm font-medium sm:px-3 ${view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
          >
            {labels[v]}
          </button>
        ))}
      </div>
      {view === "members" ? <Register data={data} p={p} /> : view === "deliveries" ? <Deliveries data={data} p={p} /> : view === "erection" ? <Erection data={data} p={p} /> : <Sheeting data={data} p={p} />}
    </div>
  );
}
