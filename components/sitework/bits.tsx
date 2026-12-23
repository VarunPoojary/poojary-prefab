import { ValidationError } from "@/lib/crm/types";

export const select = "h-10 max-w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900";
export const issuesOf = (e: unknown) => (e instanceof ValidationError ? e.issues : [e instanceof Error ? e.message : String(e)]);
export const count = (n: number) => n.toLocaleString("en-IN");
export const tonnes = (kg: number) => `${(kg / 1000).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MT`;

/** Small whole-number box for lists of pieces. */
export function CountInput({ label, value, max, onChange }: { label: string; value: number | null; max?: number; onChange: (v: number | null) => void }) {
  const wrong = value !== null && max !== undefined && value > max;
  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={label}
      aria-invalid={wrong}
      value={value ?? ""}
      onChange={(e) => {
        const text = e.target.value.trim();
        if (/^\d{0,7}$/.test(text)) onChange(text === "" ? null : Number(text));
      }}
      className={`h-10 w-20 shrink-0 rounded-lg border bg-white px-2 text-right text-base tabular-nums text-slate-900 outline-none focus:ring-3 focus:ring-red-700/10 sm:text-sm ${wrong ? "border-red-600" : "border-slate-300 focus:border-red-700"}`}
    />
  );
}
