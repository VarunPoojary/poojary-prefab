import type { Unlocked } from "./types";

export function unlockMessage(r: Pick<Unlocked, "state"> & { until?: string }, now = Date.now()): string | null {
  if (r.state === "ok") return null;
  if (r.state === "wrong") return "That password is not right.";
  if (r.state === "wait") {
    const minutes = Math.max(1, Math.ceil((Date.parse(r.until ?? "") - now) / 60_000) || 1);
    return `Too many wrong passwords. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
  }
  return "This link does not work any more.";
}
