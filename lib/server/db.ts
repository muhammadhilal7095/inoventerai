import "server-only";
import { Pool, type PoolClient, type QueryResultRow } from "pg";

/**
 * Optional PostgreSQL storage (Supabase, Neon, Railway, any Postgres).
 * When DATABASE_URL is set, users, settings, usage, images and uploads live in the
 * database, so redeploys and restarts never lose them. Without it, files in DATA_DIR are used.
 */
export function isDbEnabled(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

function sslOption(url: string): false | { rejectUnauthorized: boolean } {
  const mode = process.env.DATABASE_SSL?.trim().toLowerCase();
  if (mode === "off" || mode === "false" || mode === "disable") return false;
  if (mode === "verify") return { rejectUnauthorized: true };
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    /* use default */
  }
  if (/sslmode=disable/.test(url) || host === "localhost" || host === "127.0.0.1" || host === "::1") return false;
  // Managed Postgres (Supabase, Neon…) requires TLS; their chains aren't always in Node's CA store.
  return { rejectUnauthorized: false };
}

const g = globalThis as unknown as { __inoventraPool?: Pool; __inoventraSchema?: Promise<void> };

function pool(): Pool {
  if (!g.__inoventraPool) {
    const url = process.env.DATABASE_URL!.trim();
    g.__inoventraPool = new Pool({
      // node-postgres treats sslmode in the URL as strict verification; the ssl option below decides instead.
      connectionString: url.replace(/([?&])sslmode=[^&]*&?/g, "$1").replace(/[?&]$/, ""),
      ssl: sslOption(url),
      max: Number.parseInt(process.env.DATABASE_POOL_SIZE ?? "", 10) || 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
    });
    g.__inoventraPool.on("error", (e) => console.error("[db] idle client error:", e.message));
  }
  return g.__inoventraPool;
}

const SCHEMA = `
create table if not exists app_users (
  username text primary key,
  password_hash text not null,
  salt text not null,
  active boolean not null default true,
  version integer not null default 1,
  created_at bigint not null,
  last_login_at bigint,
  monthly_token_limit bigint,
  session_id text,
  session_device text,
  session_created_at bigint,
  session_last_seen_at bigint,
  session_expires_at bigint
);
create table if not exists app_settings (
  key text primary key,
  value text not null,
  updated_at bigint not null
);
create table if not exists app_usage (
  month text not null,
  username text not null,
  input bigint not null default 0,
  output bigint not null default 0,
  requests integer not null default 0,
  estimated integer not null default 0,
  primary key (month, username)
);
create table if not exists app_files (
  id text primary key,
  store text not null,
  owner text not null,
  meta jsonb not null,
  data bytea not null,
  created_at bigint not null
);
create index if not exists app_files_owner_idx on app_files (owner, store, created_at desc);
`;

/** Creates tables on first use (idempotent), then imports any existing file data once. */
export function ensureSchema(): Promise<void> {
  if (!g.__inoventraSchema) {
    g.__inoventraSchema = (async () => {
      await pool().query(SCHEMA);
      const { importFilesOnce } = await import("./db-import");
      await importFilesOnce();
    })().catch((e) => {
      g.__inoventraSchema = undefined; // retry on the next request
      throw e;
    });
  }
  return g.__inoventraSchema;
}

/** Query without waiting for schema setup (only for the setup/import code itself). */
export async function rawQuery<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await pool().query<T>(text, params)).rows;
}

export async function q<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  return (await pool().query<T>(text, params)).rows;
}

/** Runs fn inside a transaction. */
export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const c = await pool().connect();
  try {
    await c.query("begin");
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Connection check for the Admin portal. */
export async function dbHealth(): Promise<{ ok: boolean; error?: string; users?: number; files?: number; bytes?: number }> {
  try {
    const [u] = await q<{ n: string }>("select count(*)::text as n from app_users");
    const [f] = await q<{ n: string; b: string }>("select count(*)::text as n, coalesce(sum(octet_length(data)),0)::text as b from app_files");
    return { ok: true, users: Number(u.n), files: Number(f.n), bytes: Number(f.b) };
  } catch (e) {
    const err = e as { code?: string; message?: string };
    const msg =
      err.code === "28P01"
        ? "The database rejected the username or password in DATABASE_URL."
        : err.code === "ENOTFOUND"
          ? "The database host in DATABASE_URL couldn't be found."
          : err.code === "ECONNREFUSED" || err.code === "ETIMEDOUT"
            ? "Couldn't connect to the database (connection refused or timed out)."
            : `Database error${err.code ? ` (${err.code})` : ""}: ${String(err.message ?? "").slice(0, 160)}`;
    return { ok: false, error: msg };
  }
}
