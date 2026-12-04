import { authorize } from "@/lib/server/guard";
import { listUserImages } from "@/lib/server/images-store";
import { listUserUploads } from "@/lib/server/uploads-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The signed-in person's images: generated ones and uploaded photos/sketches. */
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (auth.response) return auth.response;
  const [generated, uploads] = await Promise.all([listUserImages(auth.session.u), listUserUploads(auth.session.u, "image")]);
  const items = [
    ...generated.map((g) => ({ id: g.id, source: "generated" as const, url: `/api/images/${g.id}`, name: g.prompt.slice(0, 80), createdAt: g.createdAt })),
    ...uploads.map((u) => ({ id: u.id, source: "upload" as const, url: `/api/uploads/${u.id}`, name: u.name, createdAt: u.createdAt })),
  ].sort((a, b) => b.createdAt - a.createdAt);
  return Response.json({ items: items.slice(0, 200) }, { headers: { "Cache-Control": "no-store" } });
}
