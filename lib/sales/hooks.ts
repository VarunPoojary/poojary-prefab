"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useAuth } from "@/lib/auth/AuthProvider";
import { crmRepo } from "@/lib/crm";
import { employeeRepo } from "@/lib/employees";
import { todayIso } from "@/lib/projects/rules";
import { useSettings } from "@/lib/settings/hooks";
import { buildSalesBoard } from "./build";
import type { SalesFilter } from "./types";

/** Under ["crm", …] so every enquiry, client or quotation change refreshes it. */
export const salesBoardKey = ["crm", "sales-board"] as const;

async function load() {
  const [data, directory] = await Promise.all([crmRepo.salesData(), employeeRepo.directory()]);
  return { ...data, people: directory.map((d) => ({ id: d.id, name: d.name })) };
}

/** The Sales dashboard for a period and owner. Admin sees money; other roles with the page see counts. */
export function useSalesBoard(filter: SalesFilter) {
  const { user } = useAuth();
  const money = user?.role === "admin";
  const { data: settings } = useSettings();
  const q = useQuery({ queryKey: salesBoardKey, queryFn: load, enabled: !!user, refetchInterval: 120_000 });
  // "Now" is when the data was loaded (refreshed every 2 minutes), so ages don't shift on every render.
  const now = q.dataUpdatedAt;
  const board = useMemo(() => {
    if (!q.data || !settings) return null;
    return buildSalesBoard(
      { ...q.data, today: todayIso(), now, money, ordersPerMonth: settings.targets.ordersPerMonth },
      filter,
    );
  }, [q.data, settings, now, money, filter]);
  return { ...q, board, people: q.data?.people ?? [] };
}
