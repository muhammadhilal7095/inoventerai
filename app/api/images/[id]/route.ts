import { authorize } from "@/lib/server/guard";
import { jsonError } from "@/lib/server/errors";
import { readImage } from "@/lib/server/images-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Serves a generated image to its owner (or the admin). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authorize(req);
  if (auth.response) return auth.response;
  const { id } = await ctx.params;
  const img = await readImage(id);
  if (!img || (img.meta.owner !== auth.session.u && auth.session.r !== "admin")) {
    return jsonError({ status: 404, code: "not_found", message: "Image not found." });
  }
  const download = new URL(req.url).searchParams.has("download");
  return new Response(new Uint8Array(img.data), {
    headers: {
      "Content-Type": img.mime,
      "Content-Length": String(img.data.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      ...(download ? { "Content-Disposition": `attachment; filename="inoventra-ai-${id.slice(0, 8)}.webp"` } : {}),
    },
  });
}
