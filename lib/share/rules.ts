import type { NewShareLink, ShareLink, ShareLinkRow } from "./types";

export const EXPIRY_DAYS = [7, 30, 90, 180];
export const DEFAULT_DAYS = 30;
export const MIN_PASSWORD = 6;
export const MAX_PASSWORD = 100;
export const MAX_LABEL = 80;
/** Wrong passwords in a row before the link is locked for a while. */
export const MAX_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

export const sharePath = (token: string) => `/s/${token}`;

export function linkIssues(x: NewShareLink): string[] {
  const issues: string[] = [];
  if (!EXPIRY_DAYS.includes(x.days)) issues.push("Choose how long the link works.");
  if (x.label.trim().length > MAX_LABEL) issues.push(`Keep "For" under ${MAX_LABEL} characters.`);
  if (x.password && x.password.length < MIN_PASSWORD) issues.push(`Use at least ${MIN_PASSWORD} characters for the password.`);
  if (x.password.length > MAX_PASSWORD) issues.push(`Use at most ${MAX_PASSWORD} characters for the password.`);
  if (x.kind === "report" && !x.targetId) issues.push("Choose a report.");
  return issues;
}

export type LinkStatus = "active" | "expired" | "revoked";
export const linkStatus = (l: Pick<ShareLinkRow, "expiresAt" | "revokedAt">, now: number): LinkStatus => (l.revokedAt ? "revoked" : Date.parse(l.expiresAt) <= now ? "expired" : "active");

export const publicLink = (r: ShareLinkRow): ShareLink => ({
  id: r.id, projectId: r.projectId, kind: r.kind, targetId: r.targetId, label: r.label, options: r.options, expiresAt: r.expiresAt, revokedAt: r.revokedAt, createdBy: r.createdBy, createdAt: r.createdAt, views: r.views,
  lastViewedAt: r.lastViewedAt, hasPassword: !!r.passwordHash,
});
