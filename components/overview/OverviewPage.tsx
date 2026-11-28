"use client";

import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, ChevronRight, Info, Printer, Target } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { EmptyState, LoadingRows, PageContainer } from "@/components/crm/ui";
import { Button } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { COMPANY } from "@/config/company";
import { useAuth } from "@/lib/auth/AuthProvider";
import { canAccessPath } from "@/lib/navigation";
import { formatDate } from "@/lib/format";
import { useOverview } from "@/lib/overview/hooks";
import { PERIOD_LABELS, type PeriodKind } from "@/lib/overview/periods";
import type { AttentionItem, Kpi } from "@/lib/overview/types";
import { shortPaise } from "./charts";
import { FactorySitesSection, MoneySectionView, PeopleSectionView, ProjectsSectionView, SalesSectionView, StoresSectionView } from "./Sections";

const KINDS = Object.keys(PERIOD_LABELS) as PeriodKind[];

const fmtKpi = (k: Pick<Kpi, "unit">, v: number) => (k.unit === "paise" ? shortPaise(v) : k.unit === "mt" ? `${v.toLocaleString("en-IN", { maximumFractionDigits: 1 })} MT` : v.toLocaleString("en-IN"));

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function Delta({ k }: { k: Kpi }) {
  if (k.previous === null) return null;
  if (!k.previous && !k.value) return <span className="text-xs text-slate-400">no change</span>;
  const up = k.value >= k.previous;
  const diff = k.previous ? Math.round(((k.value - k.previous) / Math.abs(k.previous)) * 100) : null;
  // More money out is not "good": spend rising shows amber, the rest green when up.
  const goodUp = k.key !== "spent" && k.key !== "salaries";
  const tone = up === goodUp ? "text-emerald-700" : "text-amber-700";
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs tabular-nums ${tone}`} title={`Previous period: ${fmtKpi(k, k.previous)}`}>
      <Icon icon={up ? ArrowUpRight : ArrowDownRight} size={12} />
      {diff === null ? "new" : `${Math.abs(diff)}%`}
      <span className="text-slate-500">vs {fmtKpi(k, k.previous)}</span>
    </span>
  );
}

/** Links only to pages the signed-in role may open (the Company overview role may have few). */
function useCanOpen() {
  const { user } = useAuth();
  return (href: string) => canAccessPath(user, href.split(/[?#]/)[0]);
}

/** A link when the page can be opened, otherwise the same content without the link. */
function MaybeLink({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  const canOpen = useCanOpen();
  return canOpen(href) ? (
    <Link href={href} className={`group ${className}`}>
      {children}
    </Link>
  ) : (
    // No arrow when there is nowhere to go.
    <div className={`${className} [&_.lucide-chevron-right]:hidden`}>{children}</div>
  );
}

function KpiCard({ k }: { k: Kpi }) {
  const pct = k.target ? Math.min(100, (k.value / k.target) * 100) : null;
  return (
    <MaybeLink href={k.href} className="block rounded-xl border border-slate-200 bg-white px-4 py-3 transition-colors hover:border-slate-300 print:break-inside-avoid" data-testid={`kpi-${k.key}`}>
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
        {k.label}
        <Icon icon={ChevronRight} size={12} className="text-slate-300 group-hover:text-slate-500 print:hidden" />
      </div>
      <div className="mt-1 text-[24px] font-medium leading-tight tabular-nums text-slate-900">{fmtKpi(k, k.value)}</div>
      {k.alert ? (
        <div className="text-xs font-medium tabular-nums text-red-700">
          {fmtKpi(k, k.alert.value)} {k.alert.label}
        </div>
      ) : null}
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2">
        <Delta k={k} />
      </div>
      {pct !== null ? (
        <div className="mt-2">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200" role="img" aria-label={`${Math.round(pct)}% of target`}>
            <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-600" : "bg-slate-700"}`} style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1 flex items-center gap-1 text-xs text-slate-500">
            <Icon icon={Target} size={11} />
            {Math.round((k.value / k.target!) * 100)}% of {fmtKpi(k, k.target!)}
          </div>
        </div>
      ) : null}
      <div className="mt-1 text-xs text-slate-500">{k.note}</div>
    </MaybeLink>
  );
}

function Attention({ items }: { items: AttentionItem[] }) {
  if (!items.length)
    return (
      <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        <Icon icon={CheckCircle2} />
        All clear – nothing needs you today.
      </div>
    );
  const style = { bad: "border-l-red-700", warn: "border-l-amber-500", info: "border-l-slate-400" } as const;
  return (
    <section aria-label="Needs your attention" className="rounded-xl border border-slate-200 bg-white">
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-base font-medium text-slate-900">
        <Icon icon={AlertTriangle} className="text-red-700" />
        Needs your attention
      </h2>
      <ul className="grid grid-cols-1 divide-y divide-slate-100 md:grid-cols-2 md:divide-y-0" data-testid="attention">
        {items.map((a) => (
          <li key={a.key} className="md:border-b md:border-slate-100 md:odd:border-r">
            <MaybeLink href={a.href} className={`flex items-start gap-3 border-l-4 px-4 py-3 transition-colors hover:bg-slate-50 ${style[a.tone]}`}>
              <span className={`min-w-8 text-xl font-medium leading-none tabular-nums ${a.tone === "bad" ? "text-red-700" : a.tone === "warn" ? "text-amber-700" : "text-slate-700"}`}>{a.count}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-slate-900">{a.title}</span>
                {a.detail ? <span className="block truncate text-xs text-slate-500">{a.detail}</span> : null}
              </span>
              <Icon icon={ChevronRight} size={14} className="mt-0.5 shrink-0 text-slate-400 print:hidden" />
            </MaybeLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Overview: the whole company on one page. Admin sees money; the Company overview role sees the rest. */
export function OverviewPage() {
  const router = useRouter();
  const params = useSearchParams();
  const kind = (KINDS.includes(params.get("period") as PeriodKind) ? params.get("period") : "this_month") as PeriodKind;
  const setKind = (k: PeriodKind) => router.replace(k === "this_month" ? "/overview" : `/overview?period=${k}`, { scroll: false });
  const { user } = useAuth();
  const { overview: o, isPending, error, refetch } = useOverview(kind);
  const first = user?.name.split(" ")[0] ?? "";

  return (
    <PageContainer wide>
      <div className="print-area">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="hidden text-sm font-medium text-slate-700 print:block">
              {COMPANY.name} – Monthly report
            </p>
            <h1 className="text-[22px] font-medium leading-tight text-slate-900 sm:text-[28px]">
              <span className="print:hidden">
                {greeting()}
                {first ? `, ${first}` : ""}
              </span>
              <span className="hidden print:inline">{o ? o.period.label : ""}</span>
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {formatDate(o?.today ?? "")} · {o?.money ? "The whole company on one page." : "The whole company on one page (no money)."}
              {o ? <span className="hidden print:inline"> Period {formatDate(o.period.from)} – {formatDate(o.period.to)}; previous {o.period.previous.label}.</span> : null}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <select aria-label="Period" value={kind} onChange={(e) => setKind(e.target.value as PeriodKind)} className="h-10 rounded-lg border border-slate-300 bg-white pl-2.5 text-sm">
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {PERIOD_LABELS[k]}
                </option>
              ))}
            </select>
            {o?.money ? (
              <Link href="/settings?tab=targets" className="inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-100">
                <Icon icon={Target} size={14} />
                Targets
              </Link>
            ) : null}
            <Button onClick={() => window.print()} disabled={!o}>
              <Icon icon={Printer} />
              Print report
            </Button>
          </div>
        </div>

        {error ? (
          <EmptyState title="Could not load the overview">
            <p className="mb-3">{error.message}</p>
            <Button onClick={() => void refetch()}>Retry</Button>
          </EmptyState>
        ) : isPending || !o ? (
          <LoadingRows rows={8} />
        ) : (
          <div className="space-y-8">
            <Attention items={o.attention} />

            <section aria-label="Headline numbers">
              <div className="mb-2 flex items-center gap-1.5 text-xs text-slate-500">
                <Icon icon={Info} size={12} />
                {o.period.label}: flow figures for the period, compared with {o.period.previous.label}. Owed, order book and people are as of today.
              </div>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="kpis">
                {o.kpis.map((k) => (
                  <KpiCard key={k.key} k={k} />
                ))}
              </div>
            </section>

            {o.moneySection ? <MoneySectionView m={o.moneySection} /> : null}
            <ProjectsSectionView p={o.projects} money={o.money} today={o.today} />
            <FactorySitesSection f={o.factory} s={o.sites} />
            <SalesSectionView s={o.sales} money={o.money} period={o.period.label} />
            <PeopleSectionView p={o.people} />
            {o.stores ? <StoresSectionView s={o.stores} /> : null}
            <p className="text-xs text-slate-400">
              Figures come from Projects, Expenses, Payroll, Enquiries, Attendance and Inventory as recorded. {o.money ? "Project values and amounts owed include GST; orders booked, order book and margins are before GST. " : ""}Refreshes every 2 minutes.
            </p>
          </div>
        )}
      </div>
    </PageContainer>
  );
}
