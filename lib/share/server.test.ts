import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Opened, ShareLink } from "./types";

/* The real routes and the real Supabase client, against a stand-in for the database that answers over fetch. */

type Row = Record<string, unknown>;
const URL_ = "https://db.test";
let links: Row[] | null;
let records: { collection: string; id: string; data: Row }[];
const asked: string[] = [];

const field = (row: Row, column: string) => (column.startsWith("data->>") ? (row.data as Row)[column.slice(7)] : row[column]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
async function database(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  const url = new URL(req.url);
  asked.push(`${req.method} ${url.pathname}${url.search}`);
  // Every call from the server carries the service-role key.
  expect(req.headers.get("apikey")).toBe("service-key");
  if (url.pathname === "/auth/v1/user") {
    const employee = req.headers.get("authorization")?.replace("Bearer token-", "");
    return json({ id: "auth", aud: "authenticated", app_metadata: { employee_id: employee } });
  }
  if (url.pathname.startsWith("/storage/v1/object/sign/files/")) return json({ signedURL: `/object/sign/files/${url.pathname.split("/").at(-1)}?token=x` });
  const table = url.pathname.split("/").at(-1);
  if (table === "share_links" && !links) return json({ code: "PGRST205", message: "not found" }, 404);
  const rows: Row[] = table === "share_links" ? links! : records;
  if (req.method === "POST") {
    rows.push({ ...((await req.json()) as Row) });
    return new Response(null, { status: 201 });
  }
  const filters = [...url.searchParams].filter(([, v]) => v.startsWith("eq."));
  const hit = rows.filter((r) => filters.every(([k, v]) => String(field(r, k)) === v.slice(3)));
  if (req.method === "PATCH") {
    const change = (await req.json()) as Row;
    hit.forEach((r) => Object.assign(r, change));
  }
  const single = req.headers.get("accept")?.includes("vnd.pgrst.object");
  return single ? (hit[0] ? json(hit[0]) : json({ code: "PGRST116", message: "0 rows", details: "The result contains 0 rows" }, 406)) : json(url.searchParams.get("offset") && url.searchParams.get("offset") !== "0" ? [] : hit);
}

let manage: (r: Request) => Promise<Response>;
let share: typeof import("@/app/api/share/[token]/route");
let file: typeof import("@/app/api/share/[token]/file/[fileId]/route");
beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.stubGlobal("fetch", database);
  ({ POST: manage } = await import("@/app/api/share-links/route"));
  share = await import("@/app/api/share/[token]/route");
  file = await import("@/app/api/share/[token]/file/[fileId]/route");
});
beforeEach(() => {
  asked.length = 0;
  links = [];
  const login = (id: string, role: string) => ({ collection: "pppl.logins.v1", id, data: { employeeId: id, role, enabled: true } });
  const project = (id: string, projectManagerId: string) => ({ collection: "pppl.projects.v1", id, data: { id, name: "Shed", status: "active", projectManagerId, team: [], stages: [], documents: [], size: {}, money: { valueBasic: 987654 }, plannedCompletion: "2027-01-31" } });
  records = [
    login("u_admin", "admin"), login("u_pm", "staff"), login("u_site", "staff"), project("p1", "u_pm"), project("p2", "u_site"),
    { collection: "pppl.reports.v1", id: "rep_1", data: { id: "rep_1", projectId: "p1", number: 1, from: "2026-12-01", to: "2026-12-07", fileId: "file_report", size: 5, deletedAt: null } },
  ];
});
afterEach(() => vi.restoreAllMocks());

const call = async (who: string, body: Row) => {
  const res = await manage(new Request("https://app.test/api/share-links", { method: "POST", headers: who ? { authorization: `Bearer token-${who}` } : {}, body: JSON.stringify(body) }));
  return { status: res.status, body: (await res.json()) as { links: ShareLink[]; link: ShareLink; token: string; message: string } };
};
const link = (o: Row = {}) => ({ kind: "report", targetId: "rep_1", label: "", days: 7, password: "", options: {}, ...o });
const at = (token: string, more = "") => `https://app.test/api/share/${token}${more}`;
const open = async (token: string, cookie = "") => {
  const res = await share.GET(new Request(at(token), { headers: { cookie } }), { params: Promise.resolve({ token }) });
  return { res, body: (await res.json()) as Opened };
};
const getFile = (token: string, fileId: string, cookie = "") => file.GET(new Request(at(token, `/file/${fileId}`), { headers: { cookie } }), { params: Promise.resolve({ token, fileId }) });

describe("share links on the server", () => {
  it("lets only Admin and the project's own manager make links", async () => {
    expect((await call("", { action: "list", projectId: "p1" })).status).toBe(401);
    for (const who of ["u_site", "u_none"]) expect((await call(who, { action: "create", projectId: "p1", link: link() })).status).toBe(403);
    // Manager of p1, but not of p2.
    expect((await call("u_pm", { action: "create", projectId: "p2", link: link() })).status).toBe(403);
    expect(links).toHaveLength(0);
    const { status, body } = await call("u_pm", { action: "create", projectId: "p1", link: link() });
    expect(status).toBe(200);
    expect(links![0]).toMatchObject({ project_id: "p1", kind: "report", target_id: "rep_1", created_by: "u_pm", revoked_at: null });
    expect(JSON.stringify(links)).not.toContain(body.token);
    expect(JSON.stringify(body.link)).not.toMatch(/hash|failed/i);
    // A report of another project can't be shared through this one.
    expect((await call("u_admin", { action: "create", projectId: "p2", link: link() })).status).toBe(400);
  });

  it("opens the report and its file only, until it is stopped", async () => {
    const { token, link: made } = (await call("u_admin", { action: "create", projectId: "p1", link: link() })).body;
    const { res, body } = await open(token);
    expect(body).toMatchObject({ state: "ok", view: { kind: "report", number: 1 } });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(links![0]).toMatchObject({ views: 1 });
    const pdf = await getFile(token, "file_report");
    expect(pdf.status).toBe(302);
    expect(pdf.headers.get("location")).toContain(`${URL_}/storage/v1/object/sign/files/file_report`);
    expect((await getFile(token, "file_other")).status).toBe(404);
    await call("u_admin", { action: "revoke", projectId: "p2", id: made.id });
    expect((await open(token)).body.state).toBe("ok");
    await call("u_admin", { action: "revoke", projectId: "p1", id: made.id });
    expect((await open(token)).body).toEqual({ state: "gone" });
    // Not even while what the link showed is still in memory.
    expect((await getFile(token, "file_report")).status).toBe(404);
  });

  it("asks for the password and remembers it in a cookie for this link", async () => {
    const { token } = (await call("u_admin", { action: "create", projectId: "p1", link: link({ kind: "project", targetId: null, password: "gable-90" }) })).body;
    expect((await open(token)).body).toEqual({ state: "locked" });
    const unlock = (password: string) => share.POST(new Request(at(token), { method: "POST", body: JSON.stringify({ password }) }), { params: Promise.resolve({ token }) });
    const wrong = await unlock("nope-90");
    expect(await wrong.json()).toEqual({ state: "wrong" });
    expect(wrong.headers.get("set-cookie")).toBeNull();
    expect(links![0]).toMatchObject({ failed_attempts: 1 });
    const cookie = (await unlock("gable-90")).headers.get("set-cookie")!;
    expect(cookie).toMatch(new RegExp(`Path=/api/share/${token}; Max-Age=43200; HttpOnly; SameSite=Strict`));
    expect(links![0]).toMatchObject({ failed_attempts: 0 });
    const { body } = await open(token, cookie.split(";")[0]);
    expect(body).toMatchObject({ state: "ok", view: { kind: "project", name: "Shed" } });
    expect(JSON.stringify(body)).not.toMatch(/987654|u_pm/);
    // Only the project's own records were read, never people, pay or sales.
    expect(asked.filter((a) => a.includes("app_records") && /employee|payroll|expense|quotation|client/.test(a) && !/pppl\.employees\.v1&id=eq\.u_admin/.test(a))).toEqual([]);
  });

  it("says what to do when the table is missing, but not to the public", async () => {
    links = null;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { status, body } = await call("u_admin", { action: "list", projectId: "p1" });
    expect(status).toBe(503);
    expect(body.message).toMatch(/20261223000000_share_links\.sql/);
    const { res, body: shown } = await open("a".repeat(43));
    expect(res.status).toBe(500);
    expect(shown).toEqual({ state: "error" });
  });
});
