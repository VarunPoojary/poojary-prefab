import type { Problem, Result } from "./measure";

/** Indian grouping, like the rest of the app. */
export const formatNumber = (value: number, maxDecimals = 0) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: maxDecimals }).format(value);
const metres = (mm: number, decimals = 2) => `${formatNumber(mm / 1000, decimals)} m`;
const SQFT_PER_SQM = 1 / (0.3048 * 0.3048);

/** Main reading and a second line. Millimetres lead for lengths; area shows sq ft as well. */
export function describe(result: Result | Problem): { main: string; extra?: string } {
  if (typeof result === "string") return { main: "–", extra: result === "crossed" ? "The outline crosses itself. Move a corner." : result === "noScale" ? "Scale not set" : undefined };
  switch (result.kind) {
    case "distance":
      return { main: `${formatNumber(result.mm)} mm`, extra: result.mm >= 1000 ? metres(result.mm, 3) : undefined };
    case "area":
      return { main: `${formatNumber(result.sqM, 2)} m²`, extra: `${formatNumber(result.sqM * SQFT_PER_SQM)} sq ft, perimeter ${metres(result.perimeterMm)}` };
    case "slope":
      return result.run === null
        ? { main: `${formatNumber(result.degrees, 1)}°`, extra: "Level or upright" }
        : { main: `1:${formatNumber(result.run, 1)}`, extra: `${formatNumber(result.degrees, 2)}°` };
    case "angle":
      return { main: `${formatNumber(result.degrees, 1)}°` };
  }
}
