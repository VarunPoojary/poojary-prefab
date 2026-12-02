import type { Paise } from "@/lib/paise";

/** name@bank, e.g. ramesh.k@okhdfcbank or 9876543210@ybl. */
const UPI_ID = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/;

export const isValidUpiId = (id: string) => UPI_ID.test(id.trim());

/** Paise → "1234.50" (UPI wants rupees with two decimals). */
export const upiAmount = (paise: Paise) => (paise / 100).toFixed(2);

const NOTE_MAX = 50;

/**
 * A standard UPI payment link. On a phone it opens the UPI app chooser (GPay, PhonePe, Paytm…)
 * with payee, amount and note filled in; as a QR code any UPI app can scan it.
 */
export function upiPayLink({ upiId, name, amountPaise, note }: { upiId: string; name: string; amountPaise: Paise; note: string }): string {
  const tn = note.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX).trim();
  const params: [string, string][] = [
    ["pa", upiId.trim()],
    ["pn", name.trim()],
    ["am", upiAmount(amountPaise)],
    ["cu", "INR"],
  ];
  if (tn) params.push(["tn", tn]);
  return `upi://pay?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}
