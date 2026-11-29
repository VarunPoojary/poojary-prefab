import { isNearMatch, isValidEmail, isValidGstin, isValidPhone, normalizeCompanyName, normalizePhone } from "@/lib/crm/rules";
import { addDays } from "@/lib/projects/rules";
import type { ImportGroup, PastName, QuickVendorInput, Vendor, VendorDuplicate, VendorInput } from "./types";

/* Vendor rules: codes, validation, duplicates, payment due dates and grouping of typed names (unit-tested). */

/** VN-0001 */
export const formatVendorCode = (n: number) => `VN-${String(n).padStart(4, "0")}`;

export const isValidPan = (p: string) => /^[A-Z]{5}\d{4}[A-Z]$/.test((p || "").trim().toUpperCase());
export const isValidIfsc = (s: string) => /^[A-Z]{4}0[A-Z0-9]{6}$/.test((s || "").trim().toUpperCase());
/** A GSTIN carries the PAN in characters 3–12. */
export const panOfGstin = (g: string) => (isValidGstin(g) ? g.trim().toUpperCase().slice(2, 12) : "");

export const primaryContact = (v: Pick<Vendor, "contacts">) => v.contacts.find((c) => c.primary) ?? v.contacts[0] ?? null;

export function validateVendor(v: VendorInput, o: { categories: string[]; withMoney: boolean }): string[] {
  const issues: string[] = [];
  if (!v.name.trim()) issues.push("Enter the vendor name.");
  if (!v.categories.length) issues.push("Choose at least one category.");
  for (const c of v.categories) if (!o.categories.includes(c)) issues.push("Choose categories from the list.");
  v.contacts.forEach((c, i) => {
    const n = c.name.trim() || `Contact ${i + 1}`;
    if (!c.name.trim() && !c.phone.trim() && !c.email.trim()) return;
    if (!c.name.trim()) issues.push(`Enter the name of contact ${i + 1}.`);
    if (c.phone.trim() && !isValidPhone(c.phone)) issues.push(`${n}: enter a 10-digit mobile number.`);
    if (c.email.trim() && !isValidEmail(c.email)) issues.push(`${n}: the email address doesn't look right.`);
  });
  if (v.gstin.trim() && !isValidGstin(v.gstin)) issues.push("The GSTIN doesn't look right (15 characters, e.g. 27AABCP1234F1Z5).");
  if (o.withMoney) {
    if (v.pan.trim() && !isValidPan(v.pan)) issues.push("The PAN doesn't look right (e.g. AABCP1234F).");
    else if (v.pan.trim() && panOfGstin(v.gstin) && panOfGstin(v.gstin) !== v.pan.trim().toUpperCase()) issues.push("The PAN doesn't match the PAN inside the GSTIN.");
    const b = v.bank;
    if (b && (b.accountNumber.trim() || b.ifsc.trim() || b.accountName.trim() || b.bankName.trim())) {
      if (!/^\d{6,18}$/.test(b.accountNumber.replace(/\s/g, ""))) issues.push("The bank account number should be 6–18 digits.");
      if (!isValidIfsc(b.ifsc)) issues.push("The IFSC doesn't look right (11 characters, e.g. HDFC0001234).");
      if (!b.accountName.trim()) issues.push("Enter the name on the bank account.");
    }
  }
  if (v.creditDays !== null && (!Number.isInteger(v.creditDays) || v.creditDays < 0 || v.creditDays > 365)) issues.push("Credit days must be a whole number from 0 to 365.");
  if (v.rating !== null && (!Number.isInteger(v.rating) || v.rating < 1 || v.rating > 5)) issues.push("The rating is 1 to 5 stars.");
  return issues;
}

export function validateQuickVendor(v: QuickVendorInput, categories: string[]): string[] {
  const issues: string[] = [];
  if (!v.name.trim()) issues.push("Enter the vendor name.");
  if (!v.categories.length || v.categories.some((c) => !categories.includes(c))) issues.push("Choose at least one category.");
  if (v.phone.trim() && !isValidPhone(v.phone)) issues.push("Enter a 10-digit mobile number.");
  if (v.gstin.trim() && !isValidGstin(v.gstin)) issues.push("The GSTIN doesn't look right (15 characters).");
  return issues;
}

/** Same GSTIN or phone (must confirm), or a very similar name (a hint). */
export function findVendorDuplicates(input: { name: string; gstin: string; phones: string[] }, vendors: Vendor[], excludeId?: string): VendorDuplicate[] {
  const gst = input.gstin.trim().toUpperCase();
  const phones = new Set(input.phones.map(normalizePhone).filter(Boolean));
  const out: VendorDuplicate[] = [];
  for (const v of vendors) {
    if (v.id === excludeId) continue;
    const hit = (why: VendorDuplicate["why"], hard: boolean) => out.push({ vendorId: v.id, code: v.code, name: v.name, why, hard });
    if (gst && v.gstin.toUpperCase() === gst) hit("gstin", true);
    else if (phones.size && v.contacts.some((c) => phones.has(normalizePhone(c.phone)))) hit("phone", true);
    else if (input.name.trim() && isNearMatch(input.name, v.name)) hit("name", false);
  }
  return out;
}

/** When a bill is due: bill date + credit days (no terms: due on the bill date). */
export const vendorDueDate = (billDate: string, creditDays: number | null) => addDays(billDate, creditDays ?? 0);

/** Search text of a vendor. */
export function matchesVendor(v: Vendor, q: string): boolean {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const hay = [v.code, v.name, v.city, v.state, v.gstin, v.supplies, ...v.contacts.flatMap((c) => [c.name, c.phone, normalizePhone(c.phone), c.email])].join(" ").toLowerCase();
  return terms.every((t) => hay.includes(t));
}

/**
 * Groups names typed in past entries that are probably the same vendor ("JSW Steel Ltd." and "JSW steel"),
 * most used first. Each group is matched to an existing vendor with the same or a similar name.
 */
export function groupNames(names: PastName[], vendors: Pick<Vendor, "id" | "name">[]): ImportGroup[] {
  const sorted = [...names].filter((n) => n.name.trim()).sort((a, b) => b.purchases + b.expenses - (a.purchases + a.expenses) || a.name.localeCompare(b.name));
  const groups: { spellings: PastName[] }[] = [];
  for (const n of sorted) {
    const g = groups.find((x) => x.spellings.some((s) => normalizeCompanyName(s.name) === normalizeCompanyName(n.name) || isNearMatch(s.name, n.name)));
    if (g) g.spellings.push(n);
    else groups.push({ spellings: [n] });
  }
  return groups.map((g) => {
    const existing = vendors.find((v) => g.spellings.some((s) => normalizeCompanyName(s.name) === normalizeCompanyName(v.name))) ?? vendors.find((v) => g.spellings.some((s) => isNearMatch(s.name, v.name)));
    return { name: g.spellings[0].name.trim(), spellings: g.spellings, existingId: existing?.id ?? null };
  });
}

/** Same name for linking past entries: case and spaces don't matter. */
export const sameTypedName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();
