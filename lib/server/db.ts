import "server-only";
import { Pool as PgPool } from "pg";
import type { Pool as MyPool } from "mysql2/promise";

/**
 * Optional SQL storage: PostgreSQL (Supabase, Neon…) or MySQL / MariaDB (e.g. the database
 * included with your hosting plan). When DATABASE_URL is set, users, settings, usage, images and
 * uploads live in the database, so redeploys never lose them. Without it, files in DATA_DIR are used.
 *
 * Queries are written once with `?` placeholders; `dialect()` picks dialect-specific SQL where needed.
 */
export type Dialect = "pg" | "mysql";

export function isDbEnabled(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function dialect(): Dialect {
  return /^mysql2?:|^mariadb:/i.test(process.env.DATABASE_URL?.trim() ?? "") ? "mysql" : "pg";
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/** TLS: off for local servers, on for remote ones (managed providers require it); DATABASE_SSL overrides. */
function wantTls(url: string): false | { rejectUnauthorized: boolean } {
  const mode = process.env.DATABASE_SSL?.trim().toLowerCase();
  if (mode === "off" || mode === "false" || mode === "disable") return false;
  if (mode === "verify") return { rejectUnauthorized: true };
  if (mode === "on" || mode === "true" || mode === "require") return { rejectUnauthorized: false };
  const host = hostOf(url);
  if (/sslmode=disable/.test(url) || ["localhost", "127.0.0.1", "::1", ""].includes(host)) return false;
  // Shared-hosting MySQL usually has no TLS; managed Postgres requires it.
  return dialect() === "mysql" ? false : { rejectUnauthorized: false };
}

const g = globalThis as unknown as { __invPg?: PgPool; __invMy?: MyPool; __invSchema?: Promise<void> };

function pg(): PgPool {
  if (!g.__invPg) {
    const url = process.env.DATABASE_URL!.trim();
    g.__invPg = new PgPool({
      // node-postgres treats sslmode in the URL as strict verification; the ssl option below decides instead.
      connectionString: url.replace(/([?&])sslmode=[^&]*&?/g, "$1").replace(/[?&]$/, ""),
      ssl: wantTls(url),
      max: Number.parseInt(process.env.DATABASE_POOL_SIZE ?? "", 10) || 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
    });
    g.__invPg.on("error", (e) => console.error("[db] idle client error:", e.message));
  }
  return g.__invPg;
}

async function my(): Promise<MyPool> {
  if (!g.__invMy) {
    const mysql = await import("mysql2/promise");
    const url = process.env.DATABASE_URL!.trim().replace(/^mariadb:/i, "mysql:").replace(/^mysql2:/i, "mysql:");
    const ssl = wantTls(url);
    g.__invMy = mysql.createPool({
      uri: url,
      ...(ssl ? { ssl } : {}),
      connectionLimit: Number.parseInt(process.env.DATABASE_POOL_SIZE ?? "", 10) || 5,
      connectTimeout: 15_000,
      charset: "utf8mb4",
      supportBigNumbers: true,
      bigNumberStrings: false,
      dateStrings: true,
    });
  }
  return g.__invMy;
}

export interface ExecResult<T> {
  rows: T[];
  affected: number;
}

/** Runs SQL written with `?` placeholders on the configured database (no schema wait). */
export async function rawExec<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<ExecResult<T>> {
  if (dialect() === "mysql") {
    const [res] = await (await my()).query(text, params);
    if (Array.isArray(res)) return { rows: res as T[], affected: res.length };
    return { rows: [], affected: (res as { affectedRows?: number }).affectedRows ?? 0 };
  }
  let i = 0;
  const r = await pg().query(text.replace(/\?/g, () => `$${++i}`), params);
  return { rows: r.rows as T[], affected: r.rowCount ?? 0 };
}

export async function rawQuery<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await rawExec<T>(text, params)).rows;
}

export async function exec<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<ExecResult<T>> {
  await ensureSchema();
  return rawExec<T>(text, params);
}

export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await exec<T>(text, params)).rows;
}

const PG_SCHEMA = [
  `create table if not exists app_users (
    username text primary key, password_hash text not null, salt text not null, active boolean not null default true,
    version integer not null default 1, created_at bigint not null, last_login_at bigint, monthly_token_limit bigint,
    session_id text, session_device text, session_created_at bigint, session_last_seen_at bigint, session_expires_at bigint)`,
  `create table if not exists app_settings (key text primary key, value text not null, updated_at bigint not null)`,
  `create table if not exists app_usage (
    month text not null, username text not null, input bigint not null default 0, output bigint not null default 0,
    requests integer not null default 0, estimated integer not null default 0, primary key (month, username))`,
  `create table if not exists app_files (
    id text primary key, store text not null, owner text not null, meta text not null, data bytea not null, created_at bigint not null)`,
  `create index if not exists app_files_owner_idx on app_files (owner, store, created_at)`,
];

const MYSQL_SCHEMA = [
  `create table if not exists app_users (
    username varchar(64) not null primary key, password_hash varchar(255) not null, salt varchar(64) not null,
    active tinyint(1) not null default 1, version int not null default 1, created_at bigint not null, last_login_at bigint null,
    monthly_token_limit bigint null, session_id varchar(64) null, session_device varchar(255) null, session_created_at bigint null,
    session_last_seen_at bigint null, session_expires_at bigint null) character set utf8mb4`,
  "create table if not exists app_settings (`key` varchar(64) not null primary key, value text not null, updated_at bigint not null) character set utf8mb4",
  `create table if not exists app_usage (
    month varchar(7) not null, username varchar(64) not null, input bigint not null default 0, output bigint not null default 0,
    requests int not null default 0, estimated int not null default 0, primary key (month, username)) character set utf8mb4`,
  `create table if not exists app_files (
    id varchar(64) not null primary key, store varchar(16) not null, owner varchar(64) not null, meta text not null,
    data longblob not null, created_at bigint not null, index app_files_owner_idx (owner, store, created_at)) character set utf8mb4`,
];

/** Creates tables on first use (idempotent), then imports any existing file data once. */
export function ensureSchema(): Promise<void> {
  if (!g.__invSchema) {
    g.__invSchema = (async () => {
      for (const stmt of dialect() === "mysql" ? MYSQL_SCHEMA : PG_SCHEMA) await rawExec(stmt);
      const { importFilesOnce } = await import("./db-import");
      await importFilesOnce();
    })().catch((e) => {
      g.__invSchema = undefined; // retry on the next request
      throw e;
    });
  }
  return g.__invSchema;
}

/** `key` is reserved in MySQL; quote it per dialect. */
export const KEY_COL = () => (dialect() === "mysql" ? "`key`" : "key");

/** "insert, or do nothing if the key exists". */
export const insertIgnore = (rest: string) => (dialect() === "mysql" ? `insert ignore into ${rest}` : `insert into ${rest} on conflict do nothing`);

/** Connection check for the Admin portal. */
export async function dbHealth(): Promise<{ ok: boolean; kind: string; error?: string; users?: number; files?: number; bytes?: number }> {
  const kind = dialect() === "mysql" ? "MySQL" : "PostgreSQL";
  try {
    const [u] = await q<{ n: number | string }>("select count(*) as n from app_users");
    const [f] = await q<{ n: number | string; b: number | string | null }>(
      dialect() === "mysql"
        ? "select count(*) as n, coalesce(sum(length(data)),0) as b from app_files"
        : "select count(*) as n, coalesce(sum(octet_length(data)),0) as b from app_files",
    );
    return { ok: true, kind, users: Number(u.n), files: Number(f.n), bytes: Number(f.b ?? 0) };
  } catch (e) {
    const err = e as { code?: string; message?: string };
    const msg =
      err.code === "28P01" || err.code === "ER_ACCESS_DENIED_ERROR"
        ? "The database rejected the username or password in DATABASE_URL."
        : err.code === "ER_BAD_DB_ERROR" || err.code === "3D000"
          ? "The database name in DATABASE_URL doesn't exist."
          : err.code === "ENOTFOUND"
            ? "The database host in DATABASE_URL couldn't be found."
            : err.code === "ECONNREFUSED" || err.code === "ETIMEDOUT"
              ? "Couldn't connect to the database (connection refused or timed out)."
              : `Database error${err.code ? ` (${err.code})` : ""}: ${String(err.message ?? "").slice(0, 160)}`;
    return { ok: false, kind, error: msg };
  }
}
