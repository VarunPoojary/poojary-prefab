import type { Client } from "@/lib/crm/types";
import type { TxnLine } from "@/lib/inventory/types";
import type { Project } from "@/lib/projects/types";
import type { ChallanFilters, ChallanGroup, ChallanInput, ChallanKind, ChallanLine, ChallanParty, ChallanRefs, DeliveryChallan } from "./types";

/* Pure delivery challan rules. Unit-tested in challans.test.ts. */

export const CHALLAN_PREFIX: Record<ChallanKind, string> = { delivery: "DC", returnable: "RC" };
export const formatChallanCode = (kind: ChallanKind, year: number, n: number) => `${CHALLAN_PREFIX[kind]}-${year}-${String(n).padStart(4, "0")}`;

/** Title printed on the challan, and the name used in the app. */
export const CHALLAN_TITLE: Record<ChallanKind, string> = { delivery: "Delivery Challan", returnable: "Returnable Item Challan" };
/** Delivery: variable stock items. Returnable: company tools (permanent items). */
export const CHALLAN_ITEM_KIND: Record<ChallanKind, "variable" | "permanent"> = { delivery: "variable", returnable: "permanent" };

export const DEFAULT_HEADING = "Prefabricated Building Material";
export const DEFAULT_HSN = "940600";
export const RETURNABLE_HEADING = "Tools and Equipment (Returnable)";
export const GROUP_DEFAULTS: Record<ChallanKind, { heading: string; hsn: string }> = {
  delivery: { heading: DEFAULT_HEADING, hsn: DEFAULT_HSN },
  returnable: { heading: RETURNABLE_HEADING, hsn: "" },
};

/** Where returnable tools may leave from. */
export const RETURNABLE_FROM = [
  { kind: "factory", label: "Factory" },
  { kind: "office", label: "Office" },
  { kind: "repair", label: "Under repair" },
] as const;

let seq = 0;
export const lineId = (p = "dl") => `${p}_${Date.now().toString(36)}_${(++seq).toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

export const emptyParty = (): ChallanParty => ({ name: "", address: "", pin: "", gstin: "", stateName: "", stateCode: "" });

export const emptyRefs = (): ChallanRefs => ({
  paymentTerms: "",
  referenceNo: "",
  referenceDate: "",
  otherReferences: "",
  buyerOrderNo: "",
  buyerOrderDate: "",
  dispatchDocNo: "",
  dispatchedThrough: "",
  destination: "",
  lrNo: "",
  vehicleNo: "",
  termsOfDelivery: "",
});

export const newGroup = (kind: ChallanKind = "delivery"): ChallanGroup => ({ id: lineId("dg"), ...GROUP_DEFAULTS[kind], qty: 1, unit: "Nos", rate: null, items: [] });

export const newLine = (kind: ChallanLine["kind"], o: Partial<ChallanLine> = {}): ChallanLine => ({ id: lineId(), kind, itemId: null, description: "", qty: null, unit: "Nos", ...o });

export const emptyChallan = (date: string, kind: ChallanKind = "delivery"): ChallanInput => ({
  kind,
  from: kind === "returnable" ? { kind: "factory" } : null,
  expectedReturn: null,
  date,
  projectId: "",
  shipTo: emptyParty(),
  billTo: emptyParty(),
  refs: emptyRefs(),
  showPrices: false,
  groups: [newGroup(kind)],
  notes: "",
});

/** Challans saved before returnable challans existed are delivery challans. */
export const normaliseChallan = <T extends Partial<Pick<DeliveryChallan, "kind" | "from" | "expectedReturn">>>(c: T) => ({ ...c, kind: c.kind ?? "delivery", from: c.from ?? null, expectedReturn: c.expectedReturn ?? null }) as T & Pick<DeliveryChallan, "kind" | "from" | "expectedReturn">;

/** GST state codes. */
export const STATE_CODES: Record<string, string> = {
  "jammu and kashmir": "01",
  "himachal pradesh": "02",
  punjab: "03",
  chandigarh: "04",
  uttarakhand: "05",
  haryana: "06",
  delhi: "07",
  rajasthan: "08",
  "uttar pradesh": "09",
  bihar: "10",
  sikkim: "11",
  "arunachal pradesh": "12",
  nagaland: "13",
  manipur: "14",
  mizoram: "15",
  tripura: "16",
  meghalaya: "17",
  assam: "18",
  "west bengal": "19",
  jharkhand: "20",
  odisha: "21",
  chhattisgarh: "22",
  "madhya pradesh": "23",
  gujarat: "24",
  "dadra and nagar haveli and daman and diu": "26",
  maharashtra: "27",
  karnataka: "29",
  goa: "30",
  lakshadweep: "31",
  kerala: "32",
  "tamil nadu": "33",
  puducherry: "34",
  "andaman and nicobar islands": "35",
  telangana: "36",
  "andhra pradesh": "37",
  ladakh: "38",
};

/** "Maharashtra" → "27"; a GSTIN's first two digits win when the state is unknown. */
export function stateCode(stateName: string, gstin = ""): string {
  const byName = STATE_CODES[stateName.trim().toLowerCase()];
  if (byName) return byName;
  const g = gstin.trim().slice(0, 2);
  return /^\d{2}$/.test(g) ? g : "";
}

/** Bill to (the client), Ship to (the site) and the order references, from a project and its client. */
export function defaultsFromProject(p: Pick<Project, "name" | "siteLocation" | "siteAddress" | "poNumber" | "poDate">, client: Pick<Client, "name" | "address" | "city" | "state" | "gstin"> | null) {
  const stateName = client?.state ?? "";
  const gstin = client?.gstin ?? "";
  const code = stateCode(stateName, gstin);
  const billTo: ChallanParty = {
    name: client?.name ?? "",
    address: [client?.address, client?.city].filter((x) => x && x.trim()).join("\n"),
    pin: "",
    gstin,
    stateName,
    stateCode: code,
  };
  const shipTo: ChallanParty = {
    name: p.siteLocation || p.name,
    address: p.siteAddress,
    pin: (p.siteAddress.match(/\b\d{6}\b/) ?? [""])[0],
    gstin,
    stateName,
    stateCode: code,
  };
  return { billTo, shipTo, refs: { buyerOrderNo: p.poNumber, buyerOrderDate: p.poDate, destination: p.siteLocation } };
}

export const groupAmount = (g: Pick<ChallanGroup, "qty" | "rate">) => (g.rate === null || g.qty === null ? null : Math.round(g.qty * g.rate * 100) / 100);

export function challanTotals(c: Pick<DeliveryChallan, "groups">) {
  const qty = c.groups.reduce((n, g) => n + (g.qty ?? 0), 0);
  const priced = c.groups.some((g) => groupAmount(g) !== null);
  const amount = c.groups.reduce((n, g) => n + (groupAmount(g) ?? 0), 0);
  // One unit for the Total row when every group uses the same one.
  const units = [...new Set(c.groups.map((g) => g.unit.trim()).filter(Boolean))];
  const hsn = [...new Set(c.groups.map((g) => g.hsn.trim()).filter(Boolean))].map((h) => ({
    hsn: h,
    value: c.groups.filter((g) => g.hsn.trim() === h).reduce((n, g) => n + (groupAmount(g) ?? 0), 0),
  }));
  return { qty, amount: priced ? amount : null, unit: units.length === 1 ? units[0] : "", hsn };
}

/** Stock lines as inventory lines, one per item (the same item twice is added up). */
export function stockLines(c: Pick<DeliveryChallan, "groups">): TxnLine[] {
  const m = new Map<string, number>();
  for (const g of c.groups) for (const l of g.items) if (l.kind === "stock" && l.itemId) m.set(l.itemId, (m.get(l.itemId) ?? 0) + Number(l.qty ?? 0));
  return [...m].map(([itemId, qty]) => ({ itemId, qty }));
}

export const itemCount = (c: Pick<DeliveryChallan, "groups">) => c.groups.reduce((n, g) => n + g.items.length, 0);

export function validateChallan(c: ChallanInput, today: string): string[] {
  const issues: string[] = [];
  if (!c.projectId) issues.push("Choose the project.");
  if (!c.date) issues.push("Enter the challan date.");
  else if (c.date > today) issues.push("The challan date can't be in the future.");
  if (!c.shipTo.name.trim()) issues.push("Enter the consignee (Ship to).");
  if (!c.groups.length) issues.push("Add at least one row of goods.");
  if (c.kind === "returnable") {
    if (!c.from || c.from.kind === "site") issues.push("Choose where the tools leave from.");
    if (c.expectedReturn && c.date && c.expectedReturn < c.date) issues.push("The return date can't be before the challan date.");
  }
  c.groups.forEach((g, i) => {
    const n = c.groups.length > 1 ? ` (row ${i + 1})` : "";
    if (!g.heading.trim()) issues.push(`Enter the description of goods${n}.`);
    if (g.qty !== null && !(g.qty > 0)) issues.push(`The quantity${n} must be above 0.`);
    if (g.rate !== null && g.rate < 0) issues.push(`The rate${n} can't be negative.`);
    for (const l of g.items) {
      if (l.kind === "stock" && !l.itemId) issues.push(`Choose the stock item${n}.`);
      if (l.kind === "extra" && !l.description.trim()) issues.push(`Enter the description of each extra line${n}.`);
      if (l.kind === "stock" && !(Number(l.qty) > 0)) issues.push(`Enter the quantity of each stock item${n}.`);
      if (l.kind === "extra" && l.qty !== null && !(l.qty > 0)) issues.push(`Quantities${n} must be above 0.`);
      if (l.kind === "piece" && c.kind !== "delivery") issues.push("Piece marks go on a delivery challan, not on a returnable one.");
      if (l.kind === "piece" && !l.memberId) issues.push(`Choose the piece mark${n}.`);
      if (l.kind === "piece" && !(Number.isInteger(l.qty) && Number(l.qty) > 0)) issues.push(`Enter the number of pieces of ${l.description || "each piece mark"}${n}.`);
    }
  });
  return [...new Set(issues)];
}

export function matchesChallan(c: DeliveryChallan, f: ChallanFilters, projectLabel: (id: string) => string = () => ""): boolean {
  if (f.kind && c.kind !== f.kind) return false;
  if (f.projectId && c.projectId !== f.projectId) return false;
  if (f.from && c.date < f.from) return false;
  if (f.to && c.date > f.to) return false;
  const q = f.search?.trim().toLowerCase();
  if (!q) return true;
  const hay = [c.code, c.shipTo.name, c.billTo.name, c.refs.vehicleNo, projectLabel(c.projectId), ...c.groups.flatMap((g) => [g.heading, ...g.items.map((l) => l.description)])].join(" ").toLowerCase();
  return hay.includes(q);
}

/** "PUF WALL PANEL 50MM 3M – 3 NOS" */
export const lineText = (l: Pick<ChallanLine, "description" | "qty" | "unit">) => {
  const q = l.qty === null || l.qty === undefined || Number.isNaN(l.qty) ? "" : `${fmtNum(l.qty)} ${l.unit}`.trim();
  return q ? `${l.description} – ${q}` : l.description;
};

export const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000));
