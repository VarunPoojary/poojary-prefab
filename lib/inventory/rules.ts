import type { Holding, InventoryItem, InventoryTxn, ItemKind, Place, TxnFilters, TxnInput, TxnType } from "./types";

/* Pure inventory rules: the ledger, balances, checks. Unit-tested in inventory.test.ts. */

export const STORE: Place = { kind: "factory" };

export const placeKey = (p: Place) => (p.kind === "site" ? `site:${p.projectId}` : p.kind);
export const samePlace = (a: Place | null, b: Place | null) => !!a && !!b && placeKey(a) === placeKey(b);
export const placeFromKey = (k: string): Place => (k.startsWith("site:") ? { kind: "site", projectId: k.slice(5) } : ({ kind: k } as Place));

export const formatTxnCode = (year: number, n: number) => `INV-${year}-${String(n).padStart(4, "0")}`;
export const formatItemCode = (kind: ItemKind, n: number) => `${kind === "permanent" ? "TL" : "MT"}-${String(n).padStart(4, "0")}`;

/** Which item kind each transaction type is for. */
export const TXN_KIND: Record<TxnType, ItemKind> = {
  purchase: "variable",
  sale: "variable",
  issue: "variable",
  return: "variable",
  adjust: "variable",
  add: "permanent",
  move: "permanent",
  write_off: "permanent",
};

/** How one transaction changes balances: item, place, change. Purchases straight to a project are used there. */
export function effects(t: Pick<InventoryTxn, "type" | "lines" | "from" | "to">): { itemId: string; place: string; delta: number }[] {
  const out: { itemId: string; place: string; delta: number }[] = [];
  for (const l of t.lines) {
    const q = l.qty;
    switch (t.type) {
      case "purchase":
        if (t.to?.kind === "factory") out.push({ itemId: l.itemId, place: "factory", delta: q });
        break;
      case "sale":
      case "issue":
        out.push({ itemId: l.itemId, place: "factory", delta: -q });
        break;
      case "return":
      case "adjust":
        out.push({ itemId: l.itemId, place: "factory", delta: q });
        break;
      case "add":
        if (t.to) out.push({ itemId: l.itemId, place: placeKey(t.to), delta: q });
        break;
      case "move":
        if (t.from) out.push({ itemId: l.itemId, place: placeKey(t.from), delta: -q });
        if (t.to) out.push({ itemId: l.itemId, place: placeKey(t.to), delta: q });
        break;
      case "write_off":
        if (t.from) out.push({ itemId: l.itemId, place: placeKey(t.from), delta: -q });
        break;
    }
  }
  return out;
}

const live = (txns: InventoryTxn[]) => txns.filter((t) => !t.cancelled);
const byTime = (a: Pick<InventoryTxn, "date" | "at">, b: Pick<InventoryTxn, "date" | "at">) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at);

/** Units per "itemId|place" from every transaction that is not cancelled. */
export function balances(txns: InventoryTxn[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of live(txns)) for (const e of effects(t)) m.set(`${e.itemId}|${e.place}`, (m.get(`${e.itemId}|${e.place}`) ?? 0) + e.delta);
  return m;
}

export const storeQty = (b: Map<string, number>, itemId: string) => b.get(`${itemId}|factory`) ?? 0;

/**
 * The first place a balance would go below zero, replaying the log in date order (so a backdated sale can't take
 * stock that only arrived later). Null when every balance stays at or above zero.
 */
export function firstShortfall(txns: InventoryTxn[]): { itemId: string; place: string; date: string; qty: number } | null {
  const m = new Map<string, number>();
  for (const t of [...live(txns)].sort(byTime))
    for (const e of effects(t)) {
      const k = `${e.itemId}|${e.place}`;
      const v = (m.get(k) ?? 0) + e.delta;
      m.set(k, v);
      if (v < -1e-9) return { itemId: e.itemId, place: e.place, date: t.date, qty: v - e.delta };
    }
  return null;
}

/** Units at each place with return tracking for sites. Only places holding something. */
export function holdings(txns: InventoryTxn[], projectStatus: (id: string) => string | undefined, today: string): Holding[] {
  const b = balances(txns);
  // Due dates per item at a site, replayed in date order: the latest date of the units still there. Once every unit
  // has left the site its date is cleared, so a later trip without a date isn't flagged by an old one.
  const due = new Map<string, string>();
  const run = new Map<string, number>();
  for (const t of [...live(txns)].sort(byTime))
    for (const e of effects(t)) {
      if (!e.place.startsWith("site:")) continue;
      const k = `${e.itemId}|${e.place}`;
      const v = (run.get(k) ?? 0) + e.delta;
      run.set(k, v);
      if (v <= 1e-9) due.delete(k);
      else if (e.delta > 0 && t.type === "move" && t.expectedReturn && (!due.has(k) || due.get(k)! < t.expectedReturn)) due.set(k, t.expectedReturn);
    }
  const out: Holding[] = [];
  for (const [k, qty] of b) {
    if (qty <= 1e-9) continue;
    const [itemId, pk] = k.split("|");
    const place = placeFromKey(pk);
    const dueBack = place.kind === "site" ? (due.get(k) ?? null) : null;
    const status = place.kind === "site" ? projectStatus(place.projectId) : undefined;
    out.push({ itemId, place, qty, dueBack, overdue: !!dueBack && dueBack < today, closedSite: status === "completed" || status === "cancelled" });
  }
  return out;
}

/** Material a project received (purchased straight to it, or issued from the store) and returned. */
export function projectUsage(txns: InventoryTxn[], projectId: string) {
  const m = new Map<string, { received: number; returned: number }>();
  const add = (itemId: string, k: "received" | "returned", q: number) => {
    const v = m.get(itemId) ?? { received: 0, returned: 0 };
    v[k] += q;
    m.set(itemId, v);
  };
  for (const t of live(txns)) {
    if (t.projectId !== projectId) continue;
    if ((t.type === "purchase" && t.to?.kind === "site") || t.type === "issue") for (const l of t.lines) add(l.itemId, "received", l.qty);
    if (t.type === "return") for (const l of t.lines) add(l.itemId, "returned", l.qty);
  }
  return [...m].map(([itemId, v]) => ({ itemId, ...v, net: v.received - v.returned }));
}

/** Store balances that are below the item's minimum. */
export function lowStock(items: InventoryItem[], txns: InventoryTxn[]) {
  const b = balances(txns);
  return items.filter((i) => i.kind === "variable" && !i.archived && i.minStock !== null && storeQty(b, i.id) < i.minStock);
}

export function matchesTxn(t: InventoryTxn, f: TxnFilters) {
  if (f.type && t.type !== f.type) return false;
  if (f.kind && TXN_KIND[t.type] !== f.kind) return false;
  if (f.itemId && !t.lines.some((l) => l.itemId === f.itemId)) return false;
  if (f.projectId && t.projectId !== f.projectId) return false;
  if (f.from && t.date < f.from) return false;
  if (f.to && t.date > f.to) return false;
  return true;
}

/** Everything a transaction needs before it is saved, in words for the user. */
export function validateTxn(t: TxnInput, o: { items: InventoryItem[]; today: string; openProject: (id: string) => boolean; reasons: string[] }): string[] {
  const issues: string[] = [];
  const kind = TXN_KIND[t.type];
  if (!t.date) issues.push("Enter the date.");
  else if (t.date > o.today) issues.push("The date can't be in the future.");
  if (!t.lines.length) issues.push("Add at least one item.");
  const seen = new Set<string>();
  for (const l of t.lines) {
    const it = o.items.find((i) => i.id === l.itemId);
    if (!it) {
      issues.push("Choose an item for every line.");
      continue;
    }
    if (seen.has(l.itemId)) issues.push(`${it.name} is on two lines; put it on one.`);
    seen.add(l.itemId);
    if (it.kind !== kind) issues.push(`${it.name} is a ${it.kind} item and can't be used here.`);
    if (it.archived) issues.push(`${it.name} is archived.`);
    if (!Number.isFinite(l.qty) || (t.type === "adjust" ? l.qty === 0 : l.qty <= 0)) issues.push(`Enter the quantity of ${it.name}${t.type === "adjust" ? " (+ to add, − to remove)" : ""}.`);
  }
  const needProject = (label: string) => {
    if (!t.projectId) issues.push(`Choose the project ${label}.`);
    else if (!o.openProject(t.projectId)) issues.push("That project is completed or cancelled; choose an active or on-hold project.");
  };
  switch (t.type) {
    case "purchase":
      if (!t.party.trim() && !t.vendorId) issues.push("Choose the vendor.");
      if (t.to?.kind === "site") needProject("it was bought for");
      else if (t.to?.kind !== "factory") issues.push("Choose where it goes: into the store or straight to a project.");
      break;
    case "sale":
      if (!t.party.trim() && !t.clientId) issues.push("Choose the client or enter the buyer.");
      break;
    case "issue":
      needProject("it is issued to");
      break;
    case "return":
      needProject("it came back from");
      break;
    case "add":
      if (!t.to) issues.push("Choose where the new units are.");
      else if (t.to.kind === "site") needProject("site they are at");
      break;
    case "move":
      if (!t.from || !t.to) issues.push("Choose where the units move from and to.");
      else if (samePlace(t.from, t.to)) issues.push("From and To are the same place.");
      else {
        if (t.to.kind === "site") {
          if (!o.openProject(t.to.projectId)) issues.push("That site's project is completed or cancelled.");
          // The return date is optional; without one the units are never flagged overdue.
          if (t.expectedReturn && t.expectedReturn < t.date) issues.push("The return date can't be before the move.");
        }
      }
      break;
    case "write_off":
      if (!t.from) issues.push("Choose where the units were.");
      if (!o.reasons.includes(t.reason)) issues.push("Choose the reason.");
      break;
    case "adjust":
      if (!o.reasons.includes(t.reason)) issues.push("Choose the reason.");
      break;
  }
  return issues;
}

export const placeLabel = (p: Place | null, projectName: (id: string) => string) =>
  !p ? "" : p.kind === "factory" ? "Factory" : p.kind === "office" ? "Office" : p.kind === "repair" ? "Under repair" : projectName(p.projectId);

export const TXN_LABELS: Record<TxnType, string> = {
  purchase: "Purchase",
  sale: "Sale",
  issue: "Issued to project",
  return: "Returned to store",
  adjust: "Stock adjustment",
  add: "Added",
  move: "Moved",
  write_off: "Written off",
};

export const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, "").replace(/\.$/, ""));
