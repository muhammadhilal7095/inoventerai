import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { rawQuery } from "./db";
import { DATA_DIR } from "./storage";
import { readUsersFile } from "./users";
import { readSettingsFile } from "./settings-store";
import { readUsageFile } from "./usage";

const MARKER = "__imported_from_files";

/**
 * One-time move of existing file data (DATA_DIR/*.json, images, uploads) into PostgreSQL,
 * the first time the app connects to an empty database. Safe to call on every start.
 */
export async function importFilesOnce(): Promise<void> {
  const done = await rawQuery("select 1 from app_settings where key = $1", [MARKER]);
  if (done.length) return;
  const now = Date.now();
  let imported = { users: 0, settings: 0, usage: 0, files: 0 };

  try {
    const [{ n }] = await rawQuery<{ n: string }>("select count(*)::text as n from app_users");
    if (Number(n) === 0) {
      for (const u of await readUsersFile().catch(() => [])) {
        await rawQuery(
          `insert into app_users (username, password_hash, salt, active, version, created_at, last_login_at, monthly_token_limit)
           values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (username) do nothing`,
          [u.username, u.passwordHash, u.salt, u.active, u.version, u.createdAt, u.lastLoginAt ?? null, u.monthlyTokenLimit ?? null],
        );
        imported.users++;
      }
    }

    const settings = await readSettingsFile().catch(() => ({}) as Record<string, unknown>);
    for (const key of ["openaiApiKey", "defaultModel"] as const) {
      const v = (settings as Record<string, unknown>)[key];
      if (typeof v === "string" && v) {
        await rawQuery("insert into app_settings (key, value, updated_at) values ($1, $2, $3) on conflict (key) do nothing", [key, v, now]);
        imported.settings++;
      }
    }

    const usage = await readUsageFile().catch(() => ({ months: {} }));
    for (const [month, users] of Object.entries(usage.months)) {
      for (const [username, c] of Object.entries(users)) {
        await rawQuery(
          `insert into app_usage (month, username, input, output, requests, estimated) values ($1, $2, $3, $4, $5, $6)
           on conflict (month, username) do nothing`,
          [month, username, c.input, c.output, c.requests, c.estimated ?? 0],
        );
        imported.usage++;
      }
    }

    for (const store of ["images", "uploads"] as const) {
      const dir = path.join(DATA_DIR, store);
      let names: string[] = [];
      try {
        names = (await fs.readdir(dir)).filter((x) => x.endsWith(".json"));
      } catch {
        continue;
      }
      for (const name of names) {
        try {
          const meta = JSON.parse(await fs.readFile(path.join(dir, name), "utf8"));
          const data = await fs.readFile(path.join(dir, `${meta.id}.${meta.ext}`));
          await rawQuery(
            "insert into app_files (id, store, owner, meta, data, created_at) values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing",
            [meta.id, store, meta.owner, JSON.stringify(meta), data, meta.createdAt ?? now],
          );
          imported.files++;
        } catch {
          /* skip unreadable file */
        }
      }
    }
  } catch (e) {
    console.error("[db] importing file data failed (continuing with the database as is):", e);
    imported = { users: 0, settings: 0, usage: 0, files: 0 };
  }

  await rawQuery("insert into app_settings (key, value, updated_at) values ($1, $2, $3) on conflict (key) do nothing", [
    MARKER,
    JSON.stringify(imported),
    now,
  ]);
  if (imported.users || imported.settings || imported.usage || imported.files) console.log("[db] imported existing file data:", imported);
}
