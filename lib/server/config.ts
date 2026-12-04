import "server-only";
import { getStoredSettings } from "./settings-store";

function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function int(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function usableKey(key: string | undefined): string {
  const k = key?.trim() ?? "";
  return k && !k.startsWith("sk-your") ? k : "";
}

/** Static settings that only come from environment variables. */
export const serverConfig = {
  get envApiKey() {
    return usableKey(process.env.OPENAI_API_KEY);
  },
  get envDefaultModel() {
    return process.env.OPENAI_MODEL?.trim() || "gpt-5.5";
  },
  get allowedModels() {
    return list(process.env.OPENAI_ALLOWED_MODELS);
  },
  get baseURL() {
    return process.env.OPENAI_BASE_URL?.trim() || undefined;
  },
  get timeoutMs() {
    return int(process.env.OPENAI_TIMEOUT_MS, 120_000);
  },
  /** Image model; IMAGE_GENERATION=off turns the feature off. */
  get imageModel() {
    return process.env.OPENAI_IMAGE_MODEL?.trim() || "gpt-image-2";
  },
  get imagesEnabled() {
    return !/^(off|false|0|no)$/i.test(process.env.IMAGE_GENERATION?.trim() ?? "");
  },
  get rateLimitPerMinute() {
    return int(process.env.RATE_LIMIT_PER_MINUTE, 20);
  },
};

/** Admin-saved default wins, unless an allow-list exists and it isn't on it. */
function pickDefaultModel(saved: string | undefined): string {
  const allowed = serverConfig.allowedModels;
  const env = serverConfig.envDefaultModel;
  const s = saved?.trim();
  if (s && (allowed.length === 0 || allowed.includes(s))) return s;
  if (allowed.length && !allowed.includes(env)) return allowed[0];
  return env;
}

export type KeySource = "admin" | "env" | "none";

export interface RuntimeConfig {
  apiKey: string;
  keySource: KeySource;
  defaultModel: string;
  isConfigured: boolean;
}

/** Effective config: values saved in the admin portal win over environment variables. */
export async function getRuntimeConfig(): Promise<RuntimeConfig> {
  let stored: Awaited<ReturnType<typeof getStoredSettings>> = {};
  try {
    stored = await getStoredSettings();
  } catch (e) {
    console.error("[config] couldn't read data/settings.json:", e);
  }
  const adminKey = usableKey(stored.openaiApiKey);
  const apiKey = adminKey || serverConfig.envApiKey;
  return {
    apiKey,
    keySource: adminKey ? "admin" : apiKey ? "env" : "none",
    defaultModel: pickDefaultModel(stored.defaultModel),
    isConfigured: apiKey.length > 0,
  };
}

export function maskKey(key: string): string {
  if (!key) return "";
  return key.length <= 12 ? "••••" : `${key.slice(0, 7)}…${key.slice(-4)}`;
}

/** Whether the given model may be used by clients. */
export function isModelAllowed(model: string, defaultModel: string): boolean {
  const allowed = serverConfig.allowedModels;
  if (allowed.length === 0) return true;
  return allowed.includes(model);
}
