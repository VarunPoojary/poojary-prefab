import { hashPassword, verifyPassword } from "@/lib/auth/crypto";
import { ValidationError } from "@/lib/crm/types";
import { hashToken, isToken, makeProof, newToken, sameText } from "./crypto";
import { linkIssues, LOCK_MINUTES, MAX_ATTEMPTS, linkStatus } from "./rules";
import type { NewShareLink, Opened, SharedView, ShareLinkRow, Unlocked } from "./types";

/** Where links are kept: the table share_links on the server, or this browser in the demo. */
export interface LinkStore {
  byHash(tokenHash: string): Promise<ShareLinkRow | null>;
  list(projectId: string): Promise<ShareLinkRow[]>;
  add(row: ShareLinkRow): Promise<void>;
  /** Changes the link, if its failed attempts are still what the caller read. false: they are not. */
  update(id: string, change: Partial<Pick<ShareLinkRow, "revokedAt" | "views" | "lastViewedAt" | "failedAttempts" | "lockedUntil">>, ifFailedAttempts?: number): Promise<boolean>;
}
export interface ShareServiceOptions {
  store: LinkStore;
  view: (link: ShareLinkRow) => Promise<SharedView | null>;
  now?: () => number;
  /** Lower in tests only. */
  passwordRounds?: number;
}

/** Makes and opens share links. The same on the server and in the demo. Who may make them is checked by the caller. */
export class ShareService {
  private readonly now: () => number;
  constructor(private readonly o: ShareServiceOptions) {
    this.now = o.now ?? (() => Date.now());
  }
  private iso(at = this.now()) {
    return new Date(at).toISOString();
  }

  async create(projectId: string, by: string, input: NewShareLink): Promise<{ row: ShareLinkRow; token: string }> {
    const issues = linkIssues(input);
    if (issues.length) throw new ValidationError(issues);
    const token = newToken();
    const { drawings, photos, snags } = input.options;
    const row: ShareLinkRow = {
      id: `sl_${crypto.randomUUID()}`, projectId, kind: input.kind, targetId: input.kind === "report" ? input.targetId : null, label: input.label.trim(), tokenHash: await hashToken(token),
      passwordHash: input.password ? await hashPassword(input.password, this.o.passwordRounds ?? 600_000) : null, options: { drawings: !!drawings, photos: !!photos, snags: !!snags },
      expiresAt: this.iso(this.now() + input.days * 86_400_000), revokedAt: null, createdBy: by, createdAt: this.iso(), views: 0, lastViewedAt: null, failedAttempts: 0, lockedUntil: null,
    };
    if (!(await this.o.view(row))) throw new ValidationError([input.kind === "report" ? "This report was deleted." : "This project was not found."]);
    await this.o.store.add(row);
    return { row, token };
  }

  async revoke(projectId: string, id: string) {
    const row = (await this.o.store.list(projectId)).find((r) => r.id === id);
    if (row && !row.revokedAt) await this.o.store.update(id, { revokedAt: this.iso() });
  }

  /** The link, if it still works. */
  private async find(token: unknown): Promise<ShareLinkRow | null> {
    if (!isToken(token)) return null;
    const row = await this.o.store.byHash(await hashToken(token));
    return row && linkStatus(row, this.now()) === "active" ? row : null;
  }
  private async allowed(row: ShareLinkRow, proof: string | null | undefined) {
    return !row.passwordHash || (!!proof && sameText(proof, await makeProof(row.tokenHash, row.passwordHash)));
  }

  /** What the link shows. `count`: a visit, not a check for one of its files. */
  async open(token: unknown, proof: string | null | undefined, count = false): Promise<Opened> {
    const row = await this.find(token);
    if (!row) return { state: "gone" };
    if (!(await this.allowed(row, proof))) return { state: "locked" };
    const view = await this.o.view(row);
    if (!view) return { state: "gone" };
    if (count) await this.o.store.update(row.id, { views: row.views + 1, lastViewedAt: this.iso() }).catch(() => undefined);
    return { state: "ok", view };
  }

  async unlock(token: unknown, password: unknown): Promise<Unlocked> {
    for (let i = 0; i < 5; i++) {
      const row = await this.find(token);
      if (!row) return { state: "gone" };
      if (!row.passwordHash) return { state: "ok", proof: "" };
      if (row.lockedUntil && Date.parse(row.lockedUntil) > this.now()) return { state: "wait", until: row.lockedUntil };
      // The try is counted before the password is checked, so many tries at the same moment can't get past the limit.
      const failed = (row.lockedUntil ? 0 : row.failedAttempts) + 1;
      const lockedUntil = failed >= MAX_ATTEMPTS ? this.iso(this.now() + LOCK_MINUTES * 60_000) : null;
      if (!(await this.o.store.update(row.id, { failedAttempts: failed, lockedUntil }, row.failedAttempts))) continue;
      const right = typeof password === "string" && password.length <= 200 && (await verifyPassword(password, row.passwordHash));
      if (!right) return lockedUntil ? { state: "wait", until: lockedUntil } : { state: "wrong" };
      await this.o.store.update(row.id, { failedAttempts: 0, lockedUntil: null });
      return { state: "ok", proof: await makeProof(row.tokenHash, row.passwordHash) };
    }
    return { state: "wait", until: this.iso(this.now() + 60_000) };
  }
}
