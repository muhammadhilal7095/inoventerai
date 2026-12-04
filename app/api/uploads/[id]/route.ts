import { authorize } from "@/lib/server/guard";
import { jsonError } from "@/lib/server/errors";
import { readUpload } from "@/lib/server/uploads-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Serves an attachment to its owner (or the admin). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authorize(req);
  if (auth.response) return auth.response;
  const { id } = await ctx.params;
  const up = await readUpload(id);
  if (!up || (up.meta.owner !== auth.session.u && auth.session.r !== "admin")) {
    return jsonError({ status: 404, code: "not_found", message: "File not found." });
  }
  const inline = up.meta.kind === "image" || up.meta.kind === "pdf";
  return new Response(new Uint8Array(up.data), {
    headers: {
      "Content-Type": up.meta.mime,
      "Content-Length": String(up.data.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${encodeURIComponent(up.meta.name)}"`,
      // Never let an uploaded file run scripts in the portal's origin.
      "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    },
  });
}
