import { getRuntimeConfig } from "@/lib/server/config";
import { jsonError } from "@/lib/server/errors";
import { authorize } from "@/lib/server/guard";
import { monthlyLimitResponse } from "@/lib/server/limits";
import { createImage, isPublicError } from "@/lib/server/image-tool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Generates one image from a prompt and stores it for the requesting user. */
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (auth.response) return auth.response;
  const rc = await getRuntimeConfig();
  if (!rc.isConfigured) {
    return jsonError({ status: 503, code: "not_configured", message: "The AI service isn't set up yet. Please ask the admin to add an API key." });
  }
  const overLimit = await monthlyLimitResponse(auth.session);
  if (overLimit) return overLimit;

  const body = (await req.json().catch(() => ({}))) as { prompt?: unknown; size?: unknown };
  const prompt = typeof body.prompt === "string" ? body.prompt : "";
  if (prompt.length > 4000) return jsonError({ status: 400, code: "invalid_request", message: "The image description is too long (4,000 characters max)." });
  try {
    const img = await createImage(auth.session, req, rc.apiKey, prompt, typeof body.size === "string" ? body.size : "1024x1024", req.signal);
    return Response.json(img, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (isPublicError(e)) return jsonError(e);
    console.error("[images] unexpected error:", e);
    return jsonError({ status: 500, code: "internal", message: "Couldn't create the image. Please try again." });
  }
}
