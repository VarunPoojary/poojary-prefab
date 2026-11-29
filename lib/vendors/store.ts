import { StorageFullError } from "@/lib/data/types";
import { appStorage, type KeyValueStorage } from "@/lib/storage";
import { formatVendorCode } from "./rules";
import { seedVendors } from "./seed";
import type { Vendor } from "./types";

export const VENDORS_KEY = "pppl.vendors.v1";
export const VENDOR_COUNTER_KEY = "pppl.vendor-counter.v1";

/**
 * Raw access to the vendor list in storage. Shared by the vendor repository and by the inventory and expense
 * repositories (to link a purchase or expense to a vendor); screens never use it directly.
 */
export class VendorStore {
  constructor(
    private readonly storage: () => KeyValueStorage = appStorage,
    private readonly seed = true,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private ensure() {
    const s = this.storage();
    if (s.getItem(VENDORS_KEY) !== null) return;
    const data = this.seed ? seedVendors(this.now()) : { vendors: [], counter: 0 };
    this.write(VENDORS_KEY, data.vendors);
    this.write(VENDOR_COUNTER_KEY, data.counter);
  }

  private write(key: string, value: unknown) {
    try {
      this.storage().setItem(key, JSON.stringify(value));
    } catch (e) {
      if (e instanceof Error && /quota/i.test(e.name + e.message)) throw new StorageFullError();
      throw e;
    }
  }

  all(): Vendor[] {
    this.ensure();
    try {
      const v = JSON.parse(this.storage().getItem(VENDORS_KEY) ?? "[]");
      return Array.isArray(v) ? (v as Vendor[]) : [];
    } catch {
      return [];
    }
  }
  find(id: string | null | undefined): Vendor | undefined {
    return id ? this.all().find((v) => v.id === id) : undefined;
  }
  save(list: Vendor[]) {
    this.write(VENDORS_KEY, list);
  }
  nextCode(): string {
    this.ensure();
    let n = 0;
    try {
      n = Number(JSON.parse(this.storage().getItem(VENDOR_COUNTER_KEY) ?? "0")) || 0;
    } catch {
      n = 0;
    }
    // Never reuse a code, even if the counter was lost.
    const highest = Math.max(0, ...this.all().map((v) => Number(v.code.replace(/\D/g, "")) || 0));
    const next = Math.max(n, highest) + 1;
    this.write(VENDOR_COUNTER_KEY, next);
    return formatVendorCode(next);
  }
  clear() {
    this.storage().removeItem(VENDORS_KEY);
    this.storage().removeItem(VENDOR_COUNTER_KEY);
  }
}
