import type { BuildingGrid } from "@/lib/building/grid";

/** " of 7.5 m" when all spacings are the same (to the mm). A length that does not divide evenly shows its real spacing here. */
const each = (lines: { at: number }[]) => {
  const gaps = lines.slice(1).map((l, i) => l.at - lines[i].at);
  return Math.max(...gaps) - Math.min(...gaps) <= 1 ? ` of ${gaps[0] / 1000} m` : "";
};

/** The building in plan, to scale, with its grid lines and labels. */
export function GridPlan({ grid }: { grid: BuildingGrid }) {
  const { lengthMm: L, widthMm: W, frames, rows, bays } = grid;
  const u = Math.max(L, W) / 60; // Keeps text and lines the same size for any building.
  // Labels that would touch are left out; the first and last always show.
  const shown = <T extends { at: number }>(lines: T[]) => {
    let last = -Infinity;
    return lines.filter((l, i) => {
      const end = i === lines.length - 1;
      if (!end && (l.at - last < 3 * u || lines[lines.length - 1].at - l.at < 3 * u)) return false;
      last = l.at;
      return true;
    });
  };
  return (
    <figure>
      <svg viewBox={`${-6 * u} ${-6 * u} ${L + 8 * u} ${W + 8 * u}`} className="mx-auto block max-h-64 w-full text-slate-700" role="img" aria-label={`Plan with frames 1 to ${frames.length} and rows A to ${rows[rows.length - 1].label}`}>
        <g stroke="currentColor" strokeOpacity={0.5} strokeWidth={0.12 * u} strokeDasharray={`${0.9 * u} ${0.4 * u}`}>
          {frames.map((f) => (
            <line key={f.label} x1={f.at} x2={f.at} y1={-3 * u} y2={W} />
          ))}
          {rows.map((r) => (
            <line key={r.label} y1={r.at} y2={r.at} x1={-3 * u} x2={L} />
          ))}
        </g>
        <rect width={L} height={W} fill="none" stroke="currentColor" strokeWidth={0.3 * u} />
        <g fontSize={1.8 * u} textAnchor="middle" fill="currentColor">
          {shown(frames).map((f) => (
            <text key={f.label} x={f.at} y={-3.7 * u}>
              {f.label}
            </text>
          ))}
          {shown(rows).map((r) => (
            <text key={r.label} x={-4.5 * u} y={r.at + 0.6 * u}>
              {r.label}
            </text>
          ))}
        </g>
      </svg>
      <figcaption className="mt-1 text-center text-xs text-slate-500">
        {frames.length} frames, {bays.length} {bays.length === 1 ? "bay" : "bays"}
        {each(frames)}. Rows A to {rows[rows.length - 1].label}, {rows.length - 1} {rows.length === 2 ? "space" : "spaces"}
        {each(rows)}.
      </figcaption>
    </figure>
  );
}
