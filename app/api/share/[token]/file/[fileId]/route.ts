import { answerPublic, proofOf, PUBLIC_HEADERS, shareFiles } from "@/lib/share/server";
import { filesOf } from "@/lib/share/view";
import { FILES_BUCKET } from "@/lib/supabase/config";
import { adminDb } from "@/lib/supabase/server";

/** Seconds a file's own address works after it is asked for. */
const FILE_SECONDS = 60;

/** One file of a client link: a drawing, photo or report that the link shows now. ?save=1 downloads it. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string; fileId: string }> }) {
  return answerPublic(async () => {
    const { token, fileId } = await params;
    const opened = await shareFiles.open(token, proofOf(req));
    const file = opened.state === "ok" ? filesOf(opened.view).find((f) => f.id === fileId) : undefined;
    const notFound = () => Response.json({ state: "gone" }, { status: 404, headers: PUBLIC_HEADERS });
    if (!file) return notFound();
    const save = new URL(req.url).searchParams.has("save");
    const { data, error } = await adminDb().storage.from(FILES_BUCKET).createSignedUrl(file.id, FILE_SECONDS, save ? { download: file.name } : undefined);
    if (error) return notFound();
    return new Response(null, { status: 302, headers: { ...PUBLIC_HEADERS, Location: data.signedUrl } });
  });
}
