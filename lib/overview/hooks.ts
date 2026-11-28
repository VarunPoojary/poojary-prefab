"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { attendanceRepo } from "@/lib/attendance";
import { useAuth } from "@/lib/auth/AuthProvider";
import { crmRepo } from "@/lib/crm";
import { employeeRepo } from "@/lib/employees";
import { expenseRepo } from "@/lib/expenses";
import { inventoryRepo } from "@/lib/inventory";
import { payrollRepo } from "@/lib/payroll";
import { projectRepo } from "@/lib/projects";
import { addDays, todayIso } from "@/lib/projects/rules";
import { useList, useSettings } from "@/lib/settings/hooks";
import { buildOverview, type OverviewInput } from "./build";
import { lastTwelveMonths, type PeriodKind } from "./periods";

/** Under ["projects", …] so project changes refresh it; other modules are picked up by the 2-minute refresh. */
export const overviewKey = ["projects", "board", "overview"] as const;

const clockNow = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const monthStr = (today: string, delta: number) => {
  const [y, m] = today.split("-").map(Number);
  const i = y * 12 + m - 1 + delta;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
};

type Raw = Omit<OverviewInput, "targets" | "docTypes" | "unitLabel" | "clock" | "me">;

/** Everything the Overview reads, in parallel. Money sources (expenses, payroll) are only read for Admin. */
async function load(money: boolean): Promise<Raw> {
  const today = todayIso();
  const [projects, enquiries, summaries, attendance, directory, inventory] = await Promise.all([
    projectRepo.overviewData(),
    crmRepo.allEnquiries(),
    crmRepo.listEnquiries({ statuses: [], pageSize: 5000 }),
    attendanceRepo.dashboardAttendance(addDays(today, -30), today),
    employeeRepo.directory(),
    inventoryRepo.data().catch(() => null),
  ]);
  let expenses: Raw["expenses"] = null;
  let payrollPaid: Raw["payrollPaid"] = null;
  let payroll: Raw["payroll"] = null;
  if (money) {
    const from = `${lastTwelveMonths(today)[0].month}-01`;
    const [exp, paid, thisMonth, lastMonth] = await Promise.all([
      expenseRepo.list({}).then((r) => r.items),
      payrollRepo.paidBetween(from, today).catch(() => []),
      payrollRepo.companyMonth(monthStr(today, 0)).catch(() => null),
      payrollRepo.companyMonth(monthStr(today, -1)).catch(() => null),
    ]);
    expenses = exp;
    payrollPaid = paid;
    if (thisMonth && lastMonth)
      payroll = { thisMonth: thisMonth.summary, lastMonth: lastMonth.summary, advancesOutstandingPaise: thisMonth.rows.reduce((a, r) => a + r.outstandingNowPaise, 0) };
  }
  return { today, money, ...projects, expenses, payrollPaid, payroll, enquiries, enquirySummaries: summaries.items, attendance, directory, inventory };
}

/** The Overview for a period. Admin sees money; a role with the Company overview page sees everything else. */
export function useOverview(period: PeriodKind) {
  const { user } = useAuth();
  const money = user?.role === "admin";
  const { data: settings } = useSettings();
  const units = useList("inventoryUnits");
  const q = useQuery({ queryKey: [...overviewKey, money], queryFn: () => load(money), enabled: !!user, refetchInterval: 120_000 });
  const overview = useMemo(() => {
    if (!q.data || !settings) return null;
    return buildOverview(
      { ...q.data, clock: clockNow(), me: user?.id ?? "", targets: settings.targets, docTypes: settings.lists.documentTypes, unitLabel: units.label },
      period,
    );
    // units.label changes identity each render; the list itself is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data, settings, period, user?.id]);
  return { ...q, overview };
}
