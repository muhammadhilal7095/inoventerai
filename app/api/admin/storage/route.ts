import { authorize } from "@/lib/server/guard";
import { checkStorage } from "@/lib/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin-only: where data is stored and whether the app can write there. */
export async function GET(req: Request) {
  const auth = await authorize(req, { admin: true });
  if (auth.response) return auth.response;
  return Response.json(await checkStorage(), { headers: { "Cache-Control": "no-store" } });
}
