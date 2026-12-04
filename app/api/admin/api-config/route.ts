import OpenAI from "openai";
import { authorize } from "@/lib/server/guard";
import { jsonError } from "@/lib/server/errors";
import { getRuntimeConfig, maskKey, serverConfig } from "@/lib/server/config";
import { createOpenAI } from "@/lib/server/openai";
import { updateStoredSettings } from "@/lib/server/settings-store";
import { storageFailureMessage } from "@/lib/server/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODEL_RE = /^[A-Za-z0-9._:\-/]{1,100}$/;

async function snapshot() {
  const rc = await getRuntimeConfig();
  return {
    keySource: rc.keySource,
    maskedKey: maskKey(rc.apiKey),
    envKeyPresent: Boolean(serverConfig.envApiKey),
    defaultModel: rc.defaultModel,
    envDefaultModel: serverConfig.envDefaultModel,
    allowedModels: serverConfig.allowedModels,
  };
}

function storageError(e: unknown) {
  console.error("[admin] saving settings failed:", e);
  return jsonError({ status: 500, code: "storage", message: storageFailureMessage(e) });
}

/** Never returns the key itself, only a masked form. */
export async function GET(req: Request) {
  const auth = await authorize(req, { admin: true });
  if (auth.response) return auth.response;
  return Response.json(await snapshot(), { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(req: Request) {
  const auth = await authorize(req, { admin: true });
  if (auth.response) return auth.response;
  const body = (await req.json().catch(() => ({}))) as { apiKey?: unknown; defaultModel?: unknown };
  const patch: { openaiApiKey?: string; defaultModel?: string | null } = {};

  if (body.apiKey !== undefined) {
    const key = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (!/^sk-[A-Za-z0-9_\-]{16,300}$/.test(key)) {
      return jsonError({ status: 400, code: "invalid_key", message: "That doesn't look like an OpenAI API key. It should start with \"sk-\"." });
    }
    // Verify with OpenAI before saving so a typo can't break the portal.
    try {
      await createOpenAI(key).models.list();
    } catch (e) {
      if (e instanceof OpenAI.AuthenticationError) {
        return jsonError({ status: 400, code: "key_rejected", message: "OpenAI rejected this key. Check that it's copied correctly and still active." });
      }
      if (e instanceof OpenAI.PermissionDeniedError) {
        return jsonError({ status: 400, code: "key_permission", message: "This key doesn't have permission to list models. Use a key with full or \"Models: read\" access." });
      }
      if (e instanceof OpenAI.APIConnectionError) {
        return jsonError({ status: 502, code: "connection", message: "Couldn't reach OpenAI to verify the key. Check the server's internet connection." });
      }
      if (!(e instanceof OpenAI.RateLimitError)) {
        console.error("[admin] key verification failed:", e);
        return jsonError({ status: 502, code: "verify_failed", message: "Couldn't verify the key with OpenAI. Please try again." });
      }
      // Rate-limited means the key itself is valid; save it.
    }
    patch.openaiApiKey = key;
  }

  if (body.defaultModel !== undefined) {
    const model = typeof body.defaultModel === "string" ? body.defaultModel.trim() : "";
    if (model && !MODEL_RE.test(model)) return jsonError({ status: 400, code: "invalid_model", message: "Invalid model name." });
    const allowed = serverConfig.allowedModels;
    if (model && allowed.length && !allowed.includes(model)) {
      return jsonError({ status: 400, code: "model_not_allowed", message: "That model isn't in OPENAI_ALLOWED_MODELS." });
    }
    patch.defaultModel = model || null;
  }

  if (!Object.keys(patch).length) return jsonError({ status: 400, code: "invalid_request", message: "Nothing to update." });
  try {
    await updateStoredSettings(patch);
  } catch (e) {
    return storageError(e);
  }
  return Response.json(await snapshot());
}

/** Removes the key saved in the portal (falls back to OPENAI_API_KEY from the environment, if any). */
export async function DELETE(req: Request) {
  const auth = await authorize(req, { admin: true });
  if (auth.response) return auth.response;
  try {
    await updateStoredSettings({ openaiApiKey: null });
  } catch (e) {
    return storageError(e);
  }
  return Response.json(await snapshot());
}
