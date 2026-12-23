import { answerPublic, PROOF_COOKIE, proofOf, PUBLIC_HEADERS, shareService } from "@/lib/share/server";

type Context = { params: Promise<{ token: string }> };

/** What a client link shows. No login: the token in the address is the key. */
export async function GET(req: Request, { params }: Context) {
  return answerPublic(async () => Response.json(await shareService.open((await params).token, proofOf(req), true), { headers: PUBLIC_HEADERS }));
}

/** { password } – on success a cookie for this link only, which page scripts can't read. */
export async function POST(req: Request, { params }: Context) {
  return answerPublic(async () => {
    const { token } = await params;
    const { password } = (await req.json().catch(() => ({}))) as { password?: unknown };
    const result = await shareService.unlock(token, password);
    if (result.state !== "ok") return Response.json(result, { headers: PUBLIC_HEADERS });
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    // A valid token only holds letters, digits, - and _, so it is safe in the path.
    return Response.json({ state: "ok" }, { headers: { ...PUBLIC_HEADERS, "Set-Cookie": `${PROOF_COOKIE}=${result.proof}; Path=/api/share/${token}; Max-Age=43200; HttpOnly; SameSite=Strict${secure}` } });
  });
}
