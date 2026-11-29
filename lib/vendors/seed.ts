import { formatVendorCode } from "./rules";
import type { Vendor } from "./types";

/*
 * Demo vendors for the main suppliers in the demo purchases and expenses. Their ids are fixed so the inventory and
 * expense demo data can link to them (SEED_VENDOR_IDS). Other demo names (Jindal Steel, SAIL, the Tata BlueScope
 * dealer, Shree Building Materials…) stay as typed text, so *Import from past entries* has something to show.
 */

type Spec = Pick<Vendor, "name" | "categories" | "supplies" | "city" | "state" | "gstin" | "pan" | "creditDays" | "rating" | "ratingNote"> & {
  contact: [string, string, string?];
  bank?: Vendor["bank"];
};

const SPECS: Spec[] = [
  { name: "JSW Steel Ltd.", categories: ["steel"], supplies: "HR plates, built-up sections, purlins", city: "Mumbai", state: "Maharashtra", gstin: "27AAACJ4323N1ZK", pan: "AAACJ4323N", creditDays: 30, rating: 4, ratingNote: "Reliable; lead time 10–12 days", contact: ["Amit Kulkarni", "9822011122", "amit.k@jsw.example"], bank: { accountName: "JSW Steel Ltd.", accountNumber: "50200011223344", ifsc: "HDFC0000060", bankName: "HDFC Bank" } },
  { name: "Tata BlueScope Steel", categories: ["roofing"], supplies: "Colour-coated roofing and wall sheets, flashing", city: "Pune", state: "Maharashtra", gstin: "27AACCT3518Q1ZW", pan: "AACCT3518Q", creditDays: 45, rating: 5, ratingNote: "", contact: ["Sneha Patil", "9890123456"] },
  { name: "Lloyd Insulations", categories: ["panels"], supplies: "PUF panels, rock wool", city: "Pune", state: "Maharashtra", gstin: "27AAACL0571E1ZC", pan: "AAACL0571E", creditDays: 30, rating: 4, ratingNote: "", contact: ["Rakesh Jain", "9765432109"] },
  { name: "Mahalaxmi Steels", categories: ["steel"], supplies: "MS pipes, angles, channels", city: "Pune", state: "Maharashtra", gstin: "", pan: "", creditDays: 15, rating: 3, ratingNote: "Good prices, sometimes late", contact: ["Suresh Agarwal", "9823456780"] },
  { name: "Sai Krupa Cranes", categories: ["crane"], supplies: "Hydra and 25 T crane hire", city: "Nagpur", state: "Maharashtra", gstin: "27BCDPS4471K1ZT", pan: "BCDPS4471K", creditDays: 7, rating: 4, ratingNote: "", contact: ["Pramod Shinde", "9850012345"] },
  { name: "VRL Logistics", categories: ["transport"], supplies: "Trailers, long-distance transport", city: "Hubballi", state: "Karnataka", gstin: "29AABCV3609C1ZJ", pan: "AABCV3609C", creditDays: 30, rating: 4, ratingNote: "", contact: ["Booking desk", "9845098450"] },
  { name: "Shree Structural Consultants", categories: ["consultant"], supplies: "Structural design, shop drawings", city: "Pune", state: "Maharashtra", gstin: "", pan: "", creditDays: 15, rating: 5, ratingNote: "", contact: ["Er. Vivek Deshpande", "9881122334", "vivek@ssc.example"] },
  { name: "Unbrako Fasteners", categories: ["hardware"], supplies: "Anchor bolts, HSFG bolts, self-drilling screws", city: "Pune", state: "Maharashtra", gstin: "", pan: "", creditDays: 30, rating: null, ratingNote: "", contact: ["Sales", "9822334455"] },
];

const idOf = (i: number) => `vn_seed_${i + 1}`;

/** Demo supplier name (as typed in the demo data) → vendor id. */
export const SEED_VENDOR_IDS: Record<string, string> = Object.fromEntries(SPECS.map((s, i) => [s.name, idOf(i)]));

export function seedVendors(now: number): { vendors: Vendor[]; counter: number } {
  const at = new Date(now - 200 * 86_400_000).toISOString();
  const vendors = SPECS.map((s, i): Vendor => ({
    id: idOf(i),
    code: formatVendorCode(i + 1),
    name: s.name,
    categories: s.categories,
    supplies: s.supplies,
    contacts: [{ id: `vc_seed_${i + 1}`, name: s.contact[0], role: "sales", phone: s.contact[1], email: s.contact[2] ?? "", primary: true }],
    address: "",
    city: s.city,
    state: s.state,
    gstin: s.gstin,
    pan: s.pan,
    bank: s.bank ?? null,
    creditDays: s.creditDays,
    rating: s.rating,
    ratingNote: s.ratingNote,
    notes: "",
    documents: [],
    active: true,
    createdAt: at,
    createdBy: "u_admin",
    updatedAt: at,
  }));
  return { vendors, counter: vendors.length };
}
