"use client";

import { ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronRight, Info, Printer, Target } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { EmptyState, LoadingRows, PageContainer, PageHeader } from "@/components/crm/ui";
import { Button, Card } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { COMPANY } from "@/config/company";
import { BUILDING_TYPES, DECLINE_REASONS, LEAD_SOURCES, SCOPES, labelOf } from "@/lib/crm/config";
import { formatDate } from "@/lib/format";
import { PERIOD_LABELS, type PeriodKind } from "@/lib/overview/periods";
import { formatShort, STUCK_DAYS } from "@/lib/sales/build";
import { useSalesBoard } from "@/lib/sales/hooks";
import type { AttentionGroup, MixRow, SalesBoard, Tile, TrendMonth } from "@/lib/sales/types";
import { HBars } from "./parts";

const KINDS = Object.keys(PERIOD_LABELS) as PeriodKind[];
const MAX_ROWS = 4;

const hours = (h: number) => (h < 48 ? `${h.toLocaleString("en-IN", { maximumFractionDigits: 1 })} h` : `${(h / 24).toLocaleString("en-IN", { maximumFractionDigits: 1 })} days`);
const fmtTile = (t: Pick<Tile, "unit">, v: number) => (t.unit === "rupees" ? formatShort(v) : t.unit === "pct" ? `${v}%` : t.unit === "hours" ? hours(v) : v.toLocaleString("en-IN"));
const shortDate = (iso: string) => formatDate(iso).replace(/ \d{4}$/, "");

/** Sales dashboard: enquiries, quotations, orders and the team for a period. Admin sees money. */
export function SalesDashboard() {
  const router = useRouter();
  const params = useSearchParams();
  const kind = (KINDS.includes(params.get("period") as PeriodKind) ? params.get("period") : "this_month") as PeriodKind;
  const owner = params.get("owner") ?? "";
  const setParams = (p: { period?: PeriodKind; owner?: string }) => {
    const next = new URLSearchParams();
    const k = p.period ?? kind;
    const o = p.owner ?? owner;
    if (k !== "this_month") next.set("period", k);
    if (o) next.set("owner", o);
    const qs = next.toString();
    router.replace(qs ? `/sales?${qs}` : "/sales", { scroll: false });
  };
  const filter = useMemo(() => ({ period: kind, owner }), [kind, owner]);
  const { board: b, people, isPending, error, refetch } = useSalesBoard(filter);
  const names = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const nameOf = (id: string) => (id ? (names.get(id) ?? "Former employee") : "Unassigned");
  const owners = b ? b.team.filter((r) => r.owner).map((r) => ({ id: r.owner, name: r.name })) : [];
  if (owner && owner !== "unassigned" && !owners.some((o) => o.id === owner)) owners.push({ id: owner, name: nameOf(owner) });

  return (
    <PageContainer wide>
      <div className="print-area">
        <p className="hidden text-sm font-medium text-slate-700 print:block">{COMPANY.name} – Sales report</p>
        <PageHeader
          title="Sales dashboard"
          subtitle={
            <>
              {b ? `${b.period.label} · ` : ""}
              {owner ? nameOf(owner === "unassigned" ? "" : owner) : "Whole team"} · enquiries, quotations and orders
              {b ? <span className="hidden print:inline">. Period {formatDate(b.period.from)} – {formatDate(b.period.to)}, compared with {b.period.previous.label}.</span> : null}
            </>
          }
          actions={
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <select aria-label="Period" value={kind} onChange={(e) => setParams({ period: e.target.value as PeriodKind })} className="h-10 rounded-lg border border-slate-300 bg-white pl-2.5 text-sm">
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {PERIOD_LABELS[k]}
                  </option>
                ))}
              </select>
              <select aria-label="Salesperson" value={owner} onChange={(e) => setParams({ owner: e.target.value })} className="h-10 max-w-48 rounded-lg border border-slate-300 bg-white pl-2.5 text-sm">
                <option value="">Whole team</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
                <option value="unassigned">Unassigned</option>
              </select>
              {b?.money ? (
                <Link href="/settings?tab=targets" className="inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-100">
                  <Icon icon={Target} size={14} />
                  Targets
                </Link>
              ) : null}
              <Button onClick={() => window.print()} disabled={!b}>
                <Icon icon={Printer} />
                Print report
              </Button>
            </div>
          }
        />

        {error ? (
          <EmptyState title="Could not load the sales figures">
            <p className="mb-3">{error.message}</p>
            <Button onClick={() => void refetch()}>Retry</Button>
          </EmptyState>
        ) : isPending || !b ? (
          <LoadingRows rows={8} />
        ) : (
          <div className="space-y-6">
            <AttentionList groups={b.attention} nameOf={nameOf} owner={owner} />

            <section aria-label="Headline numbers">
              <div className="mb-2 flex items-center gap-1.5 text-xs text-slate-500">
                <Icon icon={Info} size={12} />
                {b.period.label}, compared with {b.period.previous.label}. Open pipeline is as of today.{b.money ? " Values are before GST." : ""}
              </div>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="sales-tiles">
                {b.tiles.map((t) => (
                  <TileCard key={t.key} t={t} />
                ))}
              </div>
            </section>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <FunnelCard b={b} />
              <PipelineCard b={b} />
              <Card title="Last 12 months" description="Enquiries received and orders won each month" className="lg:col-span-2 print:break-inside-avoid">
                <TrendChart months={b.trend} />
              </Card>
              <TeamCard b={b} />
              <SourcesCard b={b} />
              <LostCard b={b} />
              <MixCard b={b} />
              <ClientsCard b={b} nameOf={nameOf} />
              <RecentCard b={b} />
            </div>
            <p className="text-xs text-slate-400">
              From Enquiries, Clients and the Quotation Maker as recorded. Orders and losses are credited to whoever owned the enquiry on that day; received enquiries and the pipeline follow the current owner. Refreshes every 2 minutes.
            </p>
          </div>
        )}
      </div>
    </PageContainer>
  );
}

/* ---------- headline tiles ---------- */

function Delta({ t }: { t: Tile }) {
  if (t.previous === null || t.value === null) return null;
  if (!t.previous && !t.value) return <span className="text-xs text-slate-400">same as before</span>;
  const up = t.value >= t.previous;
  const good = t.value === t.previous ? null : up !== !!t.lowerIsBetter;
  const tone = good === null ? "text-slate-500" : good ? "text-emerald-700" : "text-amber-700";
  const change = t.unit === "pct" ? `${Math.abs(t.value - t.previous)} pts` : t.previous ? `${Math.abs(Math.round(((t.value - t.previous) / Math.abs(t.previous)) * 100))}%` : "new";
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs tabular-nums ${tone}`} title={`Previous period: ${fmtTile(t, t.previous)}`}>
      <Icon icon={up ? ArrowUpRight : ArrowDownRight} size={12} />
      {change}
      <span className="text-slate-500">vs {fmtTile(t, t.previous)}</span>
    </span>
  );
}

function TileCard({ t }: { t: Tile }) {
  const pct = t.target && t.value !== null ? Math.min(100, (t.value / t.target) * 100) : null;
  return (
    <Link href={t.href} className="group block rounded-xl border border-slate-200 bg-white px-4 py-3 transition-colors hover:border-slate-300 print:break-inside-avoid" data-testid={`tile-${t.key}`}>
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
        {t.label}
        <Icon icon={ChevronRight} size={12} className="text-slate-300 group-hover:text-slate-500 print:hidden" />
      </div>
      <div className="mt-1 text-[24px] font-medium leading-tight tabular-nums text-slate-900">{t.value === null ? "–" : fmtTile(t, t.value)}</div>
      <div className="mt-0.5">
        <Delta t={t} />
      </div>
      {pct !== null ? (
        <div className="mt-2">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200" role="img" aria-label={`${Math.round(pct)}% of target`}>
            <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-600" : "bg-slate-700"}`} style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1 flex items-center gap-1 text-xs text-slate-500">
            <Icon icon={Target} size={11} />
            {Math.round(((t.value ?? 0) / t.target!) * 100)}% of {fmtTile(t, t.target!)}
          </div>
        </div>
      ) : null}
      {t.note ? <div className="mt-1 text-xs text-slate-500">{t.note}</div> : null}
    </Link>
  );
}

/* ---------- needs attention ---------- */

function AttentionList({ groups, nameOf, owner }: { groups: AttentionGroup[]; nameOf: (id: string) => string; owner: string }) {
  if (!groups.length)
    return (
      <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        <Icon icon={CheckCircle2} />
        All clear – no enquiry needs chasing right now.
      </div>
    );
  const style = { bad: "border-l-red-700", warn: "border-l-amber-500", info: "border-l-slate-400" } as const;
  const countTone = { bad: "text-red-700", warn: "text-amber-700", info: "text-slate-700" } as const;
  return (
    <section aria-label="Needs chasing" className="rounded-xl border border-slate-200 bg-white" data-testid="sales-attention">
      <h2 className="border-b border-slate-100 px-4 py-3 text-base font-medium text-slate-900">Needs chasing</h2>
      <ul className="grid grid-cols-1 md:grid-cols-2">
        {groups.map((g) => (
          <li key={g.key} className={`border-b border-l-4 border-slate-100 px-4 py-3 md:odd:border-r ${style[g.tone]}`} data-testid={`attention-${g.key}`}>
            <div className="flex items-baseline gap-3">
              <span className={`min-w-6 text-xl font-medium leading-none tabular-nums ${countTone[g.tone]}`}>{g.items.length}</span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-slate-900">{g.title}</span>
                <span className="block text-xs text-slate-500">{g.hint}</span>
              </span>
            </div>
            <ul className="mt-2 space-y-1 pl-9">
              {g.items.slice(0, MAX_ROWS).map((i) => (
                <li key={i.id}>
                  <Link href={`/enquiries/${i.id}`} className="flex min-w-0 items-baseline gap-2 rounded text-sm hover:underline">
                    <span className="ref-code shrink-0 text-xs text-slate-500">{i.number}</span>
                    <span className="min-w-0 truncate text-slate-800">{i.clientName || i.projectName}</span>
                    <span className="ml-auto shrink-0 text-xs text-slate-500">
                      {i.detail}
                      {!owner && g.key !== "unassigned" ? ` · ${nameOf(i.owner)}` : ""}
                    </span>
                  </Link>
                </li>
              ))}
              {g.items.length > MAX_ROWS ? <li className="text-xs text-slate-500">+ {g.items.length - MAX_ROWS} more</li> : null}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- funnel & pipeline ---------- */

function Bar({ value, max, accent }: { value: number; max: number; accent?: boolean }) {
  return (
    <div className="h-2 w-full rounded-full bg-slate-100">
      <div className={`h-full rounded-full ${accent ? "bg-red-700" : "bg-slate-400"}`} style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%` }} />
    </div>
  );
}

function FunnelCard({ b }: { b: SalesBoard }) {
  const f = b.funnel;
  const pct = (n: number) => (f.received ? `${Math.round((n / f.received) * 100)}%` : "–");
  const steps = [
    { key: "received", label: "Enquiries received", n: f.received, note: b.money && f.receivedValue ? `${formatShort(f.receivedValue)} quoted` : "" },
    { key: "quoted", label: "Quotation sent", n: f.quoted, note: "" },
    { key: "won", label: "Won", n: f.won, note: b.money && f.wonValue ? formatShort(f.wonValue) : "", accent: true },
    { key: "lost", label: "Lost", n: f.lost, note: "" },
    { key: "open", label: "Still open", n: f.open, note: "" },
  ];
  return (
    <Card title="From enquiry to order" description={`What happened to the enquiries received in ${b.period.label}`} className="print:break-inside-avoid">
      {f.received ? (
        <ul className="space-y-3" data-testid="sales-funnel">
          {steps.map((s) => (
            <li key={s.key}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-800">{s.label}</span>
                <span className="tabular-nums text-slate-900">
                  {s.n} <span className="text-xs text-slate-500">· {pct(s.n)}</span>
                  {s.note ? <span className="text-xs text-slate-500"> · {s.note}</span> : null}
                </span>
              </div>
              <div className="mt-1">
                <Bar value={s.n} max={f.received} accent={s.accent} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">No enquiries received in this period.</p>
      )}
      <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-sm">
        <div>
          <dt className="text-xs text-slate-500">Enquiry → first quotation</dt>
          <dd className="tabular-nums text-slate-900">{f.avgDaysToQuote === null ? "–" : `${f.avgDaysToQuote} days on average`}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Enquiry → order</dt>
          <dd className="tabular-nums text-slate-900">{f.avgDaysToOrder === null ? "–" : `${f.avgDaysToOrder} days on average`}</dd>
        </div>
      </dl>
    </Card>
  );
}

function PipelineCard({ b }: { b: SalesBoard }) {
  const max = Math.max(0, ...b.pipeline.map((s) => s.count));
  const ownerQs = b.owner && b.owner !== "unassigned" ? `&assignedTo=${b.owner}` : "";
  const total = b.pipeline.reduce((a, s) => a + s.count, 0);
  return (
    <Card title="Open pipeline" description={`${total} open ${total === 1 ? "enquiry" : "enquiries"} by stage, right now`} className="print:break-inside-avoid">
      <ul className="space-y-3" data-testid="sales-pipeline">
        {b.pipeline.map((s) => (
          <li key={s.key}>
            <Link href={`/enquiries?status=${s.statuses.join(",")}${ownerQs}`} className="block rounded hover:bg-slate-50">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-800">
                  {s.label}
                  {s.stuck ? (
                    <span className="ml-2 rounded-lg bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900" title={`In this stage for ${STUCK_DAYS} days or more`}>
                      {s.stuck} stuck
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 tabular-nums text-slate-900">
                  {s.count}
                  {s.value ? <span className="text-xs text-slate-500"> · {formatShort(s.value)}</span> : null}
                </span>
              </div>
              <div className="mt-1">
                <Bar value={s.count} max={max} />
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-slate-500">&quot;Stuck&quot;: no status change for {STUCK_DAYS} days or more. Values are the latest quotation, before GST.</p>
    </Card>
  );
}

/* ---------- 12-month trend ---------- */

function TrendChart({ months }: { months: TrendMonth[] }) {
  const W = 640;
  const H = 180;
  const pad = { l: 28, r: 8, t: 12, b: 24 };
  const max = Math.max(1, ...months.flatMap((m) => [m.received, m.won])) * 1.15;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const bw = (W - pad.l - pad.r) / months.length;
  const ticks = [...new Set([0, Math.round(max / 2), Math.floor(max)])];
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Enquiries received and orders won in each of the last 12 months" data-testid="sales-trend">
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="var(--color-slate-200)" />
            <text x={pad.l - 6} y={y(v) + 3} textAnchor="end" fontSize="10" fill="var(--color-slate-500)" fontFamily="var(--font-mono)">
              {v}
            </text>
          </g>
        ))}
        {months.map((m, i) => {
          const x = pad.l + i * bw + bw * 0.15;
          const w = bw * 0.33;
          return (
            <g key={m.month}>
              <rect x={x} y={y(m.received)} width={w} height={Math.max(0, y(0) - y(m.received))} rx="2" fill="var(--color-slate-400)">
                <title>{`${m.label}: ${m.received} enquiries received`}</title>
              </rect>
              <rect x={x + w + 2} y={y(m.won)} width={w} height={Math.max(0, y(0) - y(m.won))} rx="2" fill="var(--color-red-700)">
                <title>{`${m.label}: ${m.won} orders won${m.wonValue ? ` (${formatShort(m.wonValue)})` : ""}`}</title>
              </rect>
              <text x={x + w + 1} y={H - 8} textAnchor="middle" fontSize="10" fill={i === months.length - 1 ? "var(--color-slate-900)" : "var(--color-slate-500)"} fontFamily="var(--font-mono)">
                {m.label}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="mt-2 flex items-center gap-4 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-slate-400" /> Enquiries received
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-red-700" /> Orders won
        </span>
      </div>
    </div>
  );
}

/* ---------- team ---------- */

function TeamCard({ b }: { b: SalesBoard }) {
  return (
    <Card title="Team" description={`${b.period.label}; open work and follow-ups are as of today`} className="lg:col-span-2 print:break-inside-avoid">
      {b.team.length ? (
        <div className="-mx-4 overflow-x-auto sm:-mx-6">
          <table className="w-full min-w-[760px] text-sm" data-testid="sales-team">
            <thead className="text-left text-xs text-slate-500">
              <tr className="border-b border-slate-100">
                <th className="px-4 py-2 font-normal sm:pl-6">Salesperson</th>
                <th className="px-2 py-2 text-right font-normal">Open now</th>
                <th className="px-2 py-2 text-right font-normal">Received</th>
                <th className="px-2 py-2 text-right font-normal">Quotes sent</th>
                <th className="px-2 py-2 text-right font-normal">Won</th>
                <th className="px-2 py-2 text-right font-normal">Lost</th>
                <th className="px-2 py-2 text-right font-normal">Win rate</th>
                <th className="px-2 py-2 text-right font-normal">Follow-ups due</th>
                <th className="px-2 py-2 text-right font-normal">First response</th>
                <th className="px-4 py-2 text-right font-normal sm:pr-6">Days to quote</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {b.team.map((r) => (
                <tr key={r.owner || "none"} className={b.owner && (b.owner === r.owner || (b.owner === "unassigned" && !r.owner)) ? "bg-slate-50" : ""}>
                  <td className="px-4 py-2 sm:pl-6">
                    <Link href={`/sales?owner=${r.owner || "unassigned"}${b.period.kind !== "this_month" ? `&period=${b.period.kind}` : ""}`} className={`hover:underline ${r.owner ? "text-slate-900" : "text-slate-500"}`}>
                      {r.name}
                    </Link>
                  </td>
                  <td className="px-2 py-2 text-right">{r.open}</td>
                  <td className="px-2 py-2 text-right">{r.received}</td>
                  <td className="px-2 py-2 text-right">{r.sent}</td>
                  <td className="px-2 py-2 text-right">
                    {r.won}
                    {r.wonValue ? <span className="block text-xs text-slate-500">{formatShort(r.wonValue)}</span> : null}
                  </td>
                  <td className="px-2 py-2 text-right">{r.lost}</td>
                  <td className="px-2 py-2 text-right">{r.winRate === null ? "–" : `${r.winRate}%`}</td>
                  <td className={`px-2 py-2 text-right ${r.followUpsDue ? "font-medium text-amber-700" : ""}`}>{r.followUpsDue}</td>
                  <td className="px-2 py-2 text-right">{r.avgResponseHours === null ? "–" : hours(r.avgResponseHours)}</td>
                  <td className="px-4 py-2 text-right sm:pr-6">{r.avgDaysToQuote === null ? "–" : r.avgDaysToQuote}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-slate-500">No enquiries yet.</p>
      )}
    </Card>
  );
}

/* ---------- breakdowns ---------- */

function SourcesCard({ b }: { b: SalesBoard }) {
  return (
    <Card title="Where enquiries come from" description={`Lead sources, ${b.period.label}`} className="print:break-inside-avoid">
      {b.sources.length ? (
        <HBars
          items={b.sources.map((s) => ({
            key: s.source,
            label: labelOf(LEAD_SOURCES, s.source),
            value: s.received,
            display: `${s.received} received`,
            note: `${s.won} won${s.winRate !== null ? ` · ${s.winRate}% win rate` : ""}${s.wonValue ? ` · ${formatShort(s.wonValue)}` : ""}`,
          }))}
        />
      ) : (
        <p className="text-sm text-slate-500">No enquiries in this period.</p>
      )}
    </Card>
  );
}

function LostCard({ b }: { b: SalesBoard }) {
  return (
    <Card title="Why we lose" description={`Reasons given for enquiries lost in ${b.period.label}`} className="print:break-inside-avoid">
      {b.lostReasons.length ? (
        <>
          <HBars
            items={b.lostReasons.map((r) => ({
              key: r.reason,
              label: labelOf(DECLINE_REASONS, r.reason),
              value: r.count,
              display: String(r.count),
              note: r.value ? formatShort(r.value) : undefined,
            }))}
          />
          {b.competitors.length ? (
            <p className="mt-4 border-t border-slate-100 pt-3 text-sm text-slate-700">
              <span className="text-xs text-slate-500">Lost to: </span>
              {b.competitors.map((c) => `${c.name}${c.count > 1 ? ` (${c.count})` : ""}`).join(", ")}
            </p>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-slate-500">Nothing lost in this period.</p>
      )}
    </Card>
  );
}

function MixTable<K extends string>({ title, rows, labels, money }: { title: string; rows: MixRow<K>[]; labels: { value: K; label: string }[]; money: boolean }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-slate-500">
        <tr>
          <th className="py-1.5 font-normal">{title}</th>
          <th className="py-1.5 text-right font-normal">Received</th>
          <th className="py-1.5 text-right font-normal">Won</th>
          {money ? <th className="py-1.5 text-right font-normal">Won value</th> : null}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 tabular-nums">
        {rows.map((r) => (
          <tr key={r.key || "none"}>
            <td className="py-1.5 text-slate-800">{r.key ? labelOf(labels, r.key) : <span className="text-slate-500">Not specified</span>}</td>
            <td className="py-1.5 text-right">{r.received}</td>
            <td className="py-1.5 text-right">{r.won}</td>
            {money ? <td className="py-1.5 text-right">{r.wonValue ? formatShort(r.wonValue) : "–"}</td> : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MixCard({ b }: { b: SalesBoard }) {
  return (
    <Card title="What we sell" description={`By building type and scope, ${b.period.label}`} className="print:break-inside-avoid">
      {b.buildingTypes.length ? (
        <div className="space-y-4">
          <MixTable title="Building type" rows={b.buildingTypes} labels={BUILDING_TYPES} money={b.money} />
          <MixTable title="Scope" rows={b.scopes} labels={SCOPES} money={b.money} />
          {b.areaWonSqft ? (
            <p className="border-t border-slate-100 pt-3 text-sm text-slate-700">
              <span className="text-xs text-slate-500">Area won: </span>
              <span className="tabular-nums">{b.areaWonSqft.toLocaleString("en-IN")} ft²</span>
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-slate-500">No enquiries in this period.</p>
      )}
    </Card>
  );
}

function ClientsCard({ b, nameOf }: { b: SalesBoard; nameOf: (id: string) => string }) {
  const orders = b.ordersFromNew + b.ordersFromRepeat;
  return (
    <Card title="Clients" description={`New clients and who ordered, ${b.period.label}`} className="print:break-inside-avoid">
      <dl className="mb-4 grid grid-cols-3 gap-3 text-sm">
        <div>
          <dt className="text-xs text-slate-500">New clients</dt>
          <dd className="text-lg font-medium tabular-nums text-slate-900">{b.newClients.length}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Orders from new clients</dt>
          <dd className="text-lg font-medium tabular-nums text-slate-900">{b.ordersFromNew}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Repeat orders</dt>
          <dd className="text-lg font-medium tabular-nums text-slate-900">
            {b.ordersFromRepeat}
            {orders ? <span className="ml-1 text-xs font-normal text-slate-500">{Math.round((b.ordersFromRepeat / orders) * 100)}%</span> : null}
          </dd>
        </div>
      </dl>
      {b.newClients.length ? (
        <ul className="divide-y divide-slate-100 text-sm">
          {b.newClients.slice(0, 6).map((c) => (
            <li key={c.id} className="flex items-baseline justify-between gap-3 py-1.5">
              <Link href={`/clients/${c.id}`} className="min-w-0 truncate text-slate-800 hover:underline">
                {c.name}
                {c.city ? <span className="text-xs text-slate-500"> · {c.city}</span> : null}
              </Link>
              <span className="shrink-0 text-xs text-slate-500">
                {shortDate(c.createdAt)} · {nameOf(c.createdBy)} · {c.enquiries} {c.enquiries === 1 ? "enquiry" : "enquiries"}
              </span>
            </li>
          ))}
          {b.newClients.length > 6 ? <li className="py-1.5 text-xs text-slate-500">+ {b.newClients.length - 6} more</li> : null}
        </ul>
      ) : null}
      {b.topClients.length ? (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className="mb-2 text-xs text-slate-500">Top clients by orders won</div>
          <HBars items={b.topClients.map((c) => ({ key: c.id, label: c.name, value: c.value, display: formatShort(c.value), note: `${c.orders} order${c.orders === 1 ? "" : "s"}` }))} />
        </div>
      ) : null}
    </Card>
  );
}

function RecentCard({ b }: { b: SalesBoard }) {
  return (
    <Card title="Recent wins and losses" description="The last 10 decisions, any period" className="lg:col-span-2 print:break-inside-avoid">
      {b.recent.length ? (
        <div className="-mx-4 overflow-x-auto sm:-mx-6">
          <table className="w-full min-w-[640px] text-sm" data-testid="sales-recent">
            <tbody className="divide-y divide-slate-100">
              {b.recent.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-2 text-xs text-slate-500 sm:pl-6">{formatDate(r.date)}</td>
                  <td className="px-2 py-2">
                    <span className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold ${r.outcome === "won" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>{r.outcome === "won" ? "Won" : "Lost"}</span>
                  </td>
                  <td className="px-2 py-2">
                    <Link href={`/enquiries/${r.id}`} className="hover:underline">
                      <span className="ref-code text-xs text-slate-500">{r.number}</span> <span className="text-slate-900">{r.clientName}</span>
                    </Link>
                    <div className="truncate text-xs text-slate-500">{r.projectName}</div>
                  </td>
                  <td className="px-2 py-2 text-xs text-slate-500">{r.outcome === "won" ? (r.extra ? `PO ${r.extra}` : "") : labelOf(DECLINE_REASONS, r.extra as never)}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums text-slate-900 sm:pr-6">{r.value ? formatShort(r.value) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-slate-500">No enquiries won or lost yet.</p>
      )}
    </Card>
  );
}
