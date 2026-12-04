import { authorize } from "@/lib/server/guard";
import { jsonError } from "@/lib/server/errors";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { cleanName, detectKind, saveUpload, UPLOAD_LIMITS } from "@/lib/server/uploads-store";
import { storageFailureMessage } from "@/lib/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MB = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/** Upload one attachment (multipart field "file"). */
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (auth.response) return auth.response;
  const { session } = auth;
  const limit = rateLimit(session.r === "admin" ? `up:ip:${clientIp(req)}` : `up:user:${session.u}`, 40);
  if (!limit.ok) return jsonError({ status: 429, code: "rate_limited", message: `Too many uploads. Try again in ${limit.retryAfter}s.` });

  let file: File | null = null;
  try {
    const form = await req.formData();
    const f = form.get("file");
    if (f instanceof File) file = f;
  } catch {
    /* fall through */
  }
  if (!file) return jsonError({ status: 400, code: "no_file", message: "No file was received." });
  if (file.size > UPLOAD_LIMITS.pdf) return jsonError({ status: 413, code: "too_large", message: `That file is too big (max ${MB(UPLOAD_LIMITS.pdf)}).` });

  const data = Buffer.from(await file.arrayBuffer());
  const name = cleanName(file.name || "file");
  const det = detectKind(name, data);
  if (!det) {
    return jsonError({
      status: 415,
      code: "unsupported",
      message: `"${name}" isn't supported. You can add photos (PNG, JPG, WebP, GIF), PDFs, and text or code files.`,
    });
  }
  if (data.length > UPLOAD_LIMITS[det.kind]) {
    return jsonError({ status: 413, code: "too_large", message: `That ${det.kind === "text" ? "text file" : det.kind} is too big (max ${MB(UPLOAD_LIMITS[det.kind])}).` });
  }
  try {
    const meta = await saveUpload(data, { owner: session.u, kind: det.kind, mime: det.mime, ext: det.ext, name });
    return Response.json(
      { id: meta.id, kind: meta.kind, name: meta.name, size: meta.size, url: `/api/uploads/${meta.id}` },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    console.error("[uploads] save failed:", e);
    return jsonError({ status: 500, code: "storage", message: storageFailureMessage(e) });
  }
}
