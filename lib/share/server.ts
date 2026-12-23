/* Share links on the server (Route Handlers only): table share_links, records read with the service-role key. */
import { HttpError, adminDb, type Caller } from "@/lib/supabase/server";
import { SHARE_LINKS_TABLE, RECORDS_TABLE } from "@/lib/supabase/config";
import { readRecord } from "@/lib/supabase/server";
import { PROJECTS_KEY } from "@/lib/projects/local-repo";
import type { Project } from "@/lib/projects/types";
import { memoryStorage } from "@/lib/storage";
import { VALUE_ROW_ID } from "@/lib/supabase/collections";
import { ShareService, type LinkStore } from "./service";
import type { SharedView, ShareLinkRow } from "./types";
import { buildView, SHARE_COLLECTIONS, SHARE_SETTINGS } from "./view";

const COLUMNS: Record<keyof ShareLinkRow, string> = {
  id: "id", projectId: "project_id", kind: "kind", targetId: "target_id", label: "label", tokenHash: "token_hash", passwordHash: "password_hash", options: "options", expiresAt: "expires_at", revokedAt: "revoked_at",
  createdBy: "created_by", createdAt: "created_at", views: "views", lastViewedAt: "last_viewed_at", failedAttempts: "failed_attempts", lockedUntil: "locked_until",
};
const toDb = (row: Partial<ShareLinkRow>) => Object.fromEntries(Object.entries(row).map(([k, v]) => [COLUMNS[k as keyof ShareLinkRow], v]));
const fromDb = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(COLUMNS).map(([k, c]) => [k, r[c]])) as unknown as ShareLinkRow;

function check(error: { code?: string; message: string } | null) {
  if (!error) return;
  // Table missing: the migration was not run yet.
  if (error.code === "42P01" || error.code === "PGRST205") throw new HttpError(503, "setup", "Client links are not set up yet. Run supabase/migrations/20261223000000_share_links.sql in the Supabase SQL editor.");
  throw new Error(error.message);
}
const table = () => adminDb().from(SHARE_LINKS_TABLE);

const store: LinkStore = {
  async byHash(tokenHash) {
    const { data, error } = await table().select("*").eq("token_hash", tokenHash).maybeSingle();
    check(error);
    return data ? fromDb(data) : null;
  },
  async list(projectId) {
    const { data, error } = await table().select("*").eq("project_id", projectId).order("created_at", { ascending: false }).limit(500);
    check(error);
    return (data ?? []).map(fromDb);
  },
  async add(row) {
    const { error } = await table().insert(toDb(row));
    check(error);
  },
  async update(id, change, ifFailedAttempts) {
    let query = table().update(toDb(change)).eq("id", id);
    if (ifFailedAttempts !== undefined) query = query.eq("failed_attempts", ifFailedAttempts);
    const { data, error } = await query.select("id");
    check(error);
    return !!data?.length;
  },
};

/** The records of one project that a view needs. Employees, salaries, quotations and expenses are never read. */
async function projectRecords(projectId: string) {
  const data = memoryStorage();
  await Promise.all([
    ...SHARE_COLLECTIONS.map(async ({ key, projectField }) => {
      const rows: unknown[] = [];
      for (let from = 0; ; from += 1000) {
        const query = adminDb().from(RECORDS_TABLE).select("data").eq("collection", key);
        const { data: page, error } = await (projectField === "id" ? query.eq("id", projectId) : query.eq("data->>projectId", projectId)).order("pos").order("id").range(from, from + 999);
        check(error);
        rows.push(...(page ?? []).map((r) => r.data));
        if (!page || page.length < 1000) break;
      }
      data.setItem(key, JSON.stringify(rows));
    }),
    readRecord(SHARE_SETTINGS, VALUE_ROW_ID).then((s) => s && data.setItem(SHARE_SETTINGS, JSON.stringify(s))),
  ]);
  return data;
}

/** A page of photos asks for many files at once. The link itself is checked every time; only what it shows is kept, for a moment. */
const KEEP_MS = 30_000;
const recent = new Map<string, { until: number; view: Promise<SharedView | null> }>();
const loadView = async (link: ShareLinkRow) => buildView(await projectRecords(link.projectId), link);

function recentView(link: ShareLinkRow) {
  const now = Date.now();
  for (const [id, x] of recent) if (x.until <= now) recent.delete(id);
  const hit = recent.get(link.id);
  if (hit) return hit.view;
  const view = loadView(link);
  recent.set(link.id, { until: now + KEEP_MS, view });
  view.catch(() => recent.delete(link.id));
  return view;
}

export const shareLinks = store;
export const shareService = new ShareService({ store, view: loadView });
export const shareFiles = new ShareService({ store, view: recentView });

/** Admin, or the manager of this project. */
export async function requireProjectManager(caller: Caller, projectId: unknown): Promise<string> {
  if (typeof projectId !== "string" || !projectId) throw new HttpError(400, "invalid", "projectId is required.");
  const project = await readRecord<Project>(PROJECTS_KEY, projectId);
  if (!project || (caller.login.role !== "admin" && project.projectManagerId !== caller.employeeId)) throw new HttpError(403, "forbidden", "Only Admin and the project manager can share this project.");
  return projectId;
}

/** Answers of the public routes: never stored, never listed by search engines, and no details when something fails. */
export const PUBLIC_HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
export async function answerPublic(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    console.error("Share link:", e instanceof Error ? e.message : e);
    return Response.json({ state: "error" }, { status: 500, headers: PUBLIC_HEADERS });
  }
}

export const PROOF_COOKIE = "pppl_share";
export const proofOf = (req: Request) => req.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(`${PROOF_COOKIE}=`))?.slice(PROOF_COOKIE.length + 1) ?? null;
