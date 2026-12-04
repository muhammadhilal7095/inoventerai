import { serverConfig, getRuntimeConfig, isModelAllowed } from "@/lib/server/config";
import { getOpenAI } from "@/lib/server/openai";
import { jsonError, toPublicError } from "@/lib/server/errors";
import { authorize } from "@/lib/server/guard";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { isAuthEnabled } from "@/lib/server/session";
import type { HealthInfo } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public, non-sensitive server configuration. Never returns the key. */
export async function GET(req: Request) {
  const auth = await authorize(req);
  if (auth.response) return auth.response;
  const rc = await getRuntimeConfig();
  const info: HealthInfo = {
    configured: rc.isConfigured,
    keySource: rc.keySource,
    defaultModel: rc.defaultModel,
    allowedModels: serverConfig.allowedModels,
    authEnabled: isAuthEnabled(),
    rateLimitPerMinute: serverConfig.rateLimitPerMinute,
    imagesEnabled: serverConfig.imagesEnabled,
    username: auth.session.u,
    role: auth.session.r,
  };
  return Response.json(info, { headers: { "Cache-Control": "no-store" } });
}

/** Live connection test: sends a tiny request to the selected model. */
export async function POST(req: Request) {
  const auth = await authorize(req, { admin: true });
  if (auth.response) return auth.response;

  const rc = await getRuntimeConfig();
  if (!rc.isConfigured) {
    return jsonError({ status: 503, code: "not_configured", message: "No OpenAI API key is set. Add one first." });
  }
  const limit = rateLimit(`test:${clientIp(req)}`, 6);
  if (!limit.ok) {
    return jsonError({ status: 429, code: "rate_limited", message: `Too many tests. Try again in ${limit.retryAfter}s.` });
  }

  let model = rc.defaultModel;
  try {
    const body = (await req.json().catch(() => ({}))) as { model?: unknown };
    if (typeof body.model === "string" && /^[A-Za-z0-9._:\-/]{1,100}$/.test(body.model)) model = body.model;
  } catch {
    /* use default */
  }
  if (!isModelAllowed(model, rc.defaultModel)) {
    return jsonError({ status: 400, code: "model_not_allowed", message: `The model "${model}" isn't enabled on this server.` });
  }

  const started = Date.now();
  try {
    const res = await getOpenAI(rc.apiKey).responses.create(
      { model, input: "Reply with exactly: Connection OK", max_output_tokens: 64, store: false },
      { timeout: 45_000, maxRetries: 0 },
    );
    return Response.json(
      { ok: true, model: res.model ?? model, latencyMs: Date.now() - started, reply: (res.output_text || "").slice(0, 200) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    const pub = toPublicError(err);
    if (pub.code === "internal") console.error("[health] test failed:", err);
    return jsonError(pub);
  }
}
