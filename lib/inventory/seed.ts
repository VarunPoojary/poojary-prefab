import { addDays, todayIso } from "@/lib/projects/rules";
import type { Project } from "@/lib/projects/types";
import { SEED_VENDOR_IDS } from "@/lib/vendors/seed";
import { STORE, formatItemCode, formatTxnCode } from "./rules";
import type { InventoryItem, InventoryTxn, ItemKind, Place, TxnType } from "./types";

/*
 * Demo inventory relative to today: tools at the factory, at Nagpur and Sanaswadi (two drills overdue there), one at
 * the completed Agartala site and one under repair; material bought into the store, issued to Nagpur and Sanaswadi,
 * sold, bought straight to a site; cement boards below their minimum.
 */
export function seedInventory(o: { now: number; projects: Project[] }) {
  const today = todayIso(o.now);
  const d = (n: number) => addDays(today, -n);
  const at = (n: number) => new Date(Math.min(new Date(`${d(n)}T11:00:00`).getTime(), o.now)).toISOString();
  const find = (name: string) => o.projects.find((p) => p.name.includes(name));
  const nagpur = find("Nagpur");
  const sanaswadi = find("Sanaswadi");
  const agartala = find("Agartala");
  const talegaon = find("Talegaon");
  const year = new Date(o.now).getFullYear();

  const items: InventoryItem[] = [];
  const counters: Record<string, number> = { permanent: 0, variable: 0, [`txn-${year}`]: 0 };
  const item = (kind: ItemKind, name: string, category: string, unit: string, spec = "", minStock: number | null = null) => {
    counters[kind] += 1;
    const it: InventoryItem = { id: `inv_seed_${kind}_${counters[kind]}`, code: formatItemCode(kind, counters[kind]), kind, name, category, unit, spec, minStock, archived: false, createdAt: at(150), createdBy: "u_admin" };
    items.push(it);
    return it.id;
  };

  const vest = item("permanent", "Safety vest", "safety", "nos", "Hi-vis, with company logo");
  const harness = item("permanent", "Full-body safety harness", "safety", "nos", "Double lanyard");
  const drill = item("permanent", "Drilling machine", "tools", "nos", "Bosch GSB 13 RE");
  const welder = item("permanent", "Welding machine", "tools", "nos", "ARC 400 A");
  const pulley = item("permanent", "Chain pulley block", "tools", "nos", "2 T");
  const tape = item("permanent", "Measuring tape", "tools", "nos", "30 m");

  const puf = item("variable", "PUF panel", "panels", "sheets", "50 mm, 1 m wide", 40);
  const board = item("variable", "Cement board", "boards", "sheets", "12 mm, 8 × 4 ft", 30);
  const pipe = item("variable", "MS square pipe", "steel", "mt", "50 × 50 × 3 mm", 2);
  const screws = item("variable", "Self-drilling screws", "fasteners", "box", "5.5 × 25 mm, 100 per box", 20);
  const mcb = item("variable", "MCB", "electrical", "nos", "32 A, double pole", 10);
  const flood = item("variable", "LED flood light", "electrical", "nos", "100 W");
  const primer = item("variable", "Red oxide primer", "consumables", "ltr", "", 20);
  const flashing = item("variable", "GI flashing", "steel", "rmt", "0.5 mm");

  const txns: InventoryTxn[] = [];
  const site = (p: Project | undefined): Place | null => (p ? { kind: "site", projectId: p.id } : null);
  const tx = (
    daysAgo: number,
    type: TxnType,
    lines: [string, number][],
    o2: Partial<Pick<InventoryTxn, "from" | "to" | "projectId" | "party" | "clientId" | "reference" | "reason" | "note" | "expectedReturn">> = {},
    by = "u_admin",
  ) => {
    counters[`txn-${year}`] += 1;
    txns.push({
      id: `itx_seed_${counters[`txn-${year}`]}`,
      code: formatTxnCode(year, counters[`txn-${year}`]),
      type,
      date: d(daysAgo),
      lines: lines.map(([itemId, qty]) => ({ itemId, qty })),
      from: null,
      to: null,
      projectId: null,
      party: "",
      clientId: null,
      reference: "",
      reason: "",
      note: "",
      attachment: null,
      expectedReturn: null,
      by,
      at: at(daysAgo),
      cancelled: null,
      ...o2,
      // Demo suppliers that are on the Vendors list are linked; the rest stay typed (for the import).
      vendorId: type === "purchase" && o2.party ? SEED_VENDOR_IDS[o2.party] ?? null : null,
    });
  };

  // Tools bought over the years, counted at the factory.
  tx(140, "add", [[vest, 50], [harness, 20], [drill, 6], [welder, 4], [pulley, 3]], { to: STORE, reason: "Opening count", note: "Counted when Inventory started" });
  tx(140, "add", [[tape, 10]], { to: { kind: "office" }, reason: "Opening count" });
  if (agartala) tx(130, "move", [[pulley, 1]], { from: STORE, to: site(agartala), projectId: agartala.id, expectedReturn: d(60), reference: "DC/101" });
  if (nagpur) tx(70, "move", [[vest, 12], [harness, 6], [drill, 2]], { from: STORE, to: site(nagpur), projectId: nagpur.id, expectedReturn: addDays(today, 20), reference: "DC/114", note: "For erection crew" }, "u_priya");
  tx(25, "move", [[tape, 2]], { from: { kind: "office" }, to: STORE });
  if (sanaswadi) tx(25, "move", [[vest, 8], [drill, 2], [tape, 2]], { from: STORE, to: site(sanaswadi), projectId: sanaswadi.id, expectedReturn: d(3), reference: "DC/121" }, "u_rahul");
  tx(12, "move", [[welder, 1]], { from: STORE, to: { kind: "repair" }, reference: "Shree Electricals job card 554", note: "Not starting; sent for repair" });
  if (nagpur) tx(6, "write_off", [[vest, 2]], { from: site(nagpur), projectId: nagpur.id, reason: "lost", note: "Not found after shift change" }, "u_priya");

  // Material: into the store, issued, sold, straight to sites.
  tx(90, "purchase", [[puf, 120], [screws, 60]], { to: STORE, party: "Lloyd Insulations", reference: "LI/2026/0871", reason: "Stock for upcoming roofing jobs" });
  tx(80, "purchase", [[board, 80], [primer, 100], [mcb, 30]], { to: STORE, party: "Shree Building Materials", reference: "SBM-4412", reason: "Monthly stock" });
  tx(75, "purchase", [[pipe, 5]], { to: STORE, party: "Mahalaxmi Steels", reference: "MS/7781", reason: "Cut pieces for small jobs" });
  if (nagpur) {
    tx(60, "issue", [[puf, 60], [screws, 25], [pipe, 2]], { projectId: nagpur.id, from: STORE, to: site(nagpur), reason: "Roof and wall cladding" }, "u_priya");
    tx(55, "purchase", [[flashing, 200]], { to: site(nagpur), projectId: nagpur.id, party: "Tata BlueScope dealer, Nagpur", reference: "TBN-2290", reason: "Ridge and corner flashing, delivered to site" }, "u_priya");
    tx(20, "return", [[pipe, 0.5]], { projectId: nagpur.id, from: site(nagpur), to: STORE, reason: "Leftover pieces" }, "u_priya");
  }
  if (sanaswadi) {
    tx(30, "issue", [[board, 55], [primer, 60]], { projectId: sanaswadi.id, from: STORE, to: site(sanaswadi), reason: "Office cabin partitions" }, "u_rahul");
    tx(28, "purchase", [[flood, 12]], { to: site(sanaswadi), projectId: sanaswadi.id, party: "Philips distributor, Pune", reference: "PD/3381", reason: "Yard lighting, delivered to site" }, "u_rahul");
  }
  tx(15, "sale", [[puf, 10], [mcb, 8]], { from: STORE, party: talegaon ? "Tata Projects Ltd." : "Walk-in buyer", clientId: talegaon?.clientId ?? null, reference: "INV/S/031", reason: "Client asked for spare panels and MCBs" });
  tx(9, "adjust", [[primer, -5]], { from: STORE, reason: "damaged", note: "Two tins leaked" });

  return { items, txns, counters };
}
