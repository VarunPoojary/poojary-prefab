import { ValidationError } from "@/lib/crm/types";
import { publicLink } from "@/lib/share/rules";
import { requireProjectManager, shareLinks, shareService } from "@/lib/share/server";
import type { NewShareLink } from "@/lib/share/types";
import { HttpError, handle, requireCaller } from "@/lib/supabase/server";

/**
 * POST /api/share-links  (Admin and the project's manager; Authorization: Bearer <access token>)
 *   { action: "list", projectId }           – the project's links, without their addresses
 *   { action: "create", projectId, link }   – a new link; its token is returned this once
 *   { action: "revoke", projectId, id }     – the link stops working at once
 */
export async function POST(req: Request) {
  return handle(async () => {
    const caller = await requireCaller(req);
    const body = (await req.json()) as { action?: string; projectId?: string; id?: string; link?: Partial<NewShareLink> };
    const projectId = await requireProjectManager(caller, body.projectId);
    if (body.action === "list") return Response.json({ links: (await shareLinks.list(projectId)).map(publicLink) });
    if (body.action === "revoke") {
      if (typeof body.id !== "string") throw new HttpError(400, "invalid", "id is required.");
      await shareService.revoke(projectId, body.id);
      return Response.json({ ok: true });
    }
    if (body.action === "create") {
      const x = body.link ?? {};
      const link: NewShareLink = {
        kind: x.kind === "report" ? "report" : "project",
        targetId: typeof x.targetId === "string" ? x.targetId : null,
        label: typeof x.label === "string" ? x.label : "",
        days: Number(x.days),
        password: typeof x.password === "string" ? x.password : "",
        options: { drawings: x.options?.drawings === true, photos: x.options?.photos === true, snags: x.options?.snags === true },
      };
      try {
        const { row, token } = await shareService.create(projectId, caller.employeeId, link);
        return Response.json({ link: publicLink(row), token }, { headers: { "Cache-Control": "no-store" } });
      } catch (e) {
        if (e instanceof ValidationError) throw new HttpError(400, "invalid", e.issues.join(" "));
        throw e;
      }
    }
    throw new HttpError(400, "invalid", "Unknown action.");
  });
}
