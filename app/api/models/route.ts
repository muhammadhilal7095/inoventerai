import { serverConfig, getRuntimeConfig } from "@/lib/server/config";
import { getOpenAI } from "@/lib/server/openai";
import { jsonError, toPublicError } from "@/lib/server/errors";
import { authorize } from "@/lib/server/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cache: { at: number; key: string; ids: string[] } | null = null;
const TTL = 10 * 60 * 1000;

/** Text/chat models only — hide embeddings, audio, image, moderation, etc. */
function isChatModel(id: string): boolean {
  if (!/^(gpt-|o\d|chatgpt-)/.test(id)) return false;
  return !/(embedding|audio|realtime|transcribe|tts|image|search|moderation|instruct|whisper|dall-e|computer-use|sora)/.test(id);
}

export async function GET(req: Request) {
  const auth = await authorize(req, { admin: true });
  if (auth.response) return auth.response;

  const rc = await getRuntimeConfig();
  const allowed = serverConfig.allowedModels;
  const defaultModel = rc.defaultModel;

  // An explicit allow-list wins: no network call needed.
  if (allowed.length > 0) {
    const ids = Array.from(new Set(allowed));
    return Response.json({ models: ids, defaultModel, source: "allowlist" }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!rc.isConfigured) {
    return Response.json({ models: [defaultModel], defaultModel, source: "default" });
  }

  try {
    if (!cache || cache.key !== rc.apiKey || Date.now() - cache.at > TTL) {
      const ids: string[] = [];
      for await (const m of getOpenAI(rc.apiKey).models.list()) if (isChatModel(m.id)) ids.push(m.id);
      // Hide dated snapshots (e.g. gpt-5-2025-08-07) to keep the list short.
      const clean = ids.filter((id) => !/-\d{4}-\d{2}-\d{2}$/.test(id));
      clean.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      cache = { at: Date.now(), key: rc.apiKey, ids: clean };
    }
    const models = cache.ids.includes(defaultModel) ? cache.ids : [defaultModel, ...cache.ids];
    return Response.json({ models, defaultModel, source: "account" }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return jsonError(toPublicError(err));
  }
}
