import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { DATA_DIR } from "./storage";
import { dialect, isDbEnabled, KEY_COL, q } from "./db";

/**
 * Admin-managed server settings (API key, default model). Values here override the matching
 * environment variables. Stored in PostgreSQL when DATABASE_URL is set, else DATA_DIR/settings.json.
 */
export interface StoredSettings {
  openaiApiKey?: string;
  defaultModel?: string;
  updatedAt?: number;
}

const FILE = path.join(DATA_DIR, "settings.json");
const KEYS = ["openaiApiKey", "defaultModel"] as const;

let cache: { data: StoredSettings; mtimeMs: number } | null = null;
let queue: Promise<unknown> = Promise.resolve();

export async function readSettingsFile(): Promise<StoredSettings> {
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

export async function getStoredSettings(): Promise<StoredSettings> {
  if (isDbEnabled()) {
    const rows = await q<{ key: string; value: string; updated_at: string | number }>(`select ${KEY_COL()}, value, updated_at from app_settings`);
    const out: StoredSettings = {};
    for (const r of rows) {
      if ((KEYS as readonly string[]).includes(r.key)) out[r.key as (typeof KEYS)[number]] = r.value;
      out.updatedAt = Math.max(out.updatedAt ?? 0, Number(r.updated_at));
    }
    return out;
  }
  return readSettingsFile();
}

/** `null` removes a value (falls back to the environment variable). */
export async function updateStoredSettings(patch: { openaiApiKey?: string | null; defaultModel?: string | null }): Promise<StoredSettings> {
  if (isDbEnabled()) {
    const now = Date.now();
    for (const [k, v] of Object.entries(patch) as [(typeof KEYS)[number], string | null | undefined][]) {
      if (v === undefined) continue;
      if (v === null || v === "") await q(`delete from app_settings where ${KEY_COL()} = ?`, [k]);
      else
        await q(
          dialect() === "mysql"
            ? "insert into app_settings (`key`, value, updated_at) values (?, ?, ?) on duplicate key update value = values(value), updated_at = values(updated_at)"
            : "insert into app_settings (key, value, updated_at) values (?, ?, ?) on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at",
          [k, v, now],
        );
    }
    return getStoredSettings();
  }
  const run = queue.then(async () => {
    const next: StoredSettings = { ...(await readSettingsFile()) };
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
