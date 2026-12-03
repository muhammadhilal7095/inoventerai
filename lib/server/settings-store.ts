import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

/**
 * Admin-managed server settings (data/settings.json, file mode 600).
 * Values here override the matching environment variables.
 */
export interface StoredSettings {
  openaiApiKey?: string;
  defaultModel?: string;
  updatedAt?: number;
}

const DATA_DIR = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
const FILE = path.join(DATA_DIR, "settings.json");

let cache: { data: StoredSettings; mtimeMs: number } | null = null;
let queue: Promise<unknown> = Promise.resolve();

export async function getStoredSettings(): Promise<StoredSettings> {
  try {
    const { mtimeMs } = await fs.stat(FILE);
    if (cache && cache.mtimeMs === mtimeMs) return cache.data;
    const parsed = JSON.parse(await fs.readFile(FILE, "utf8"));
    const data: StoredSettings = parsed && typeof parsed === "object" ? parsed : {};
    cache = { data, mtimeMs };
    return data;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      cache = null;
      return {};
    }
    throw e;
  }
}

/** `null` removes a value (falls back to the environment variable). */
export function updateStoredSettings(patch: { openaiApiKey?: string | null; defaultModel?: string | null }): Promise<StoredSettings> {
  const run = queue.then(async () => {
    const next: StoredSettings = { ...(await getStoredSettings()) };
    for (const [k, v] of Object.entries(patch) as [keyof typeof patch, string | null | undefined][]) {
      if (v === undefined) continue;
      if (v === null || v === "") delete next[k];
      else next[k] = v;
    }
    next.updatedAt = Date.now();
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${FILE}.${randomBytes(4).toString("hex")}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    await fs.rename(tmp, FILE);
    cache = { data: next, mtimeMs: (await fs.stat(FILE)).mtimeMs };
    return next;
  });
  queue = run.catch(() => {});
  return run;
}
