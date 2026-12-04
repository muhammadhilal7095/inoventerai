import { getRuntimeConfig, serverConfig } from "@/lib/server/config";
import { getOpenAI } from "@/lib/server/openai";
import { jsonError, toPublicError } from "@/lib/server/errors";
import { authorize } from "@/lib/server/guard";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { monthlyLimitResponse } from "@/lib/server/limits";
import { recordUsage, estimateTokens } from "@/lib/server/usage";
import { saveImage } from "@/lib/server/images-store";
import { storageFailureMessage } from "@/lib/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SIZES = new Set(["1024x1024", "1536x1024", "1024x1536"]);

/** Generates one image from a prompt and stores it for the requesting user. */
export async function POST(req: Request) {
  const auth = await authorize(req);
  if (auth.response) return auth.response;
  const { session } = auth;

  if (!serverConfig.imagesEnabled) {
    return jsonError({ status: 403, code: "images_disabled", message: "Image generation is turned off on this portal." });
  }
  const rc = await getRuntimeConfig();
  if (!rc.isConfigured) {
    return jsonError({ status: 503, code: "not_configured", message: "The AI service isn't set up yet. Please ask the admin to add an API key." });
  }
  // Images are slower and pricier than chat, so they get their own, tighter limit.
  const limit = rateLimit(session.r === "admin" ? `img:ip:${clientIp(req)}` : `img:user:${session.u}`, 6);
  if (!limit.ok) {
    return jsonError({ status: 429, code: "rate_limited", message: `You're creating images too quickly. Try again in ${limit.retryAfter}s.` });
  }
  const overLimit = await monthlyLimitResponse(session);
  if (overLimit) return overLimit;

  const body = (await req.json().catch(() => ({}))) as { prompt?: unknown; size?: unknown };
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) return jsonError({ status: 400, code: "invalid_request", message: "Describe the image you want to create." });
  if (prompt.length > 4000) return jsonError({ status: 400, code: "invalid_request", message: "The image description is too long (4,000 characters max)." });
  const size = typeof body.size === "string" && SIZES.has(body.size) ? body.size : "1024x1024";
  const model = serverConfig.imageModel;

  let b64: string | undefined;
  let usage: { input: number; output: number } | null = null;
  try {
    const res = await getOpenAI(rc.apiKey).images.generate(
      { model, prompt, size: size as "1024x1024", n: 1, output_format: "webp", output_compression: 90 },
      { signal: req.signal, timeout: 240_000, maxRetries: 1 },
    );
    b64 = res.data?.[0]?.b64_json ?? undefined;
    if (res.usage) usage = { input: res.usage.input_tokens, output: res.usage.output_tokens };
  } catch (err) {
    const pub = toPublicError(err);
    if (pub.code === "internal") console.error("[images] generation failed:", err);
    if (pub.code === "model_not_found") pub.message = `The image model "${model}" isn't available to this API key. Set OPENAI_IMAGE_MODEL to one your account can use.`;
    return jsonError(pub);
  }
  if (!b64) return jsonError({ status: 502, code: "no_image", message: "The AI service didn't return an image. Please try again." });

  void recordUsage(session.u, usage?.input ?? estimateTokens(prompt.length), usage?.output ?? 0, !usage);

  try {
    const meta = await saveImage(Buffer.from(b64, "base64"), { owner: session.u, prompt, size, model, ext: "webp" });
    return Response.json({ url: `/api/images/${meta.id}`, size, model }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[images] saving failed:", e);
    return jsonError({ status: 500, code: "storage", message: storageFailureMessage(e) });
  }
}
