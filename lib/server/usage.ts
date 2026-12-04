import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./storage";
import { dialect, isDbEnabled, q } from "./db";
import { randomBytes } from "node:crypto";

/**
 * Monthly token usage per username, stored in data/usage.json:
 *   { "months": { "2026-12": { "ali": { input, output, requests, estimated } } } }
 * Months are calendar months in UTC.
 */
export interface UsageCounter {
  input: number;
  output: number;
  requests: number;
  /** How many of the requests used an estimate (stopped/interrupted answers). */
  estimated: number;
}
interface UsageFile {
  months: Record<string, Record<string, UsageCounter>>;
}

const FILE = path.join(DATA_DIR, "usage.json");

let cache: { data: UsageFile; mtimeMs: number } | null = null;
let queue: Promise<unknown> = Promise.resolve();

export function monthKey(d = new Date()): string {
  return d.toISOString().slice(0, 7);
}

export async function readUsageFile(): Promise<UsageFile> {
  try {
    const { mtimeMs } = await fs.stat(FILE);
    if (cache && cache.mtimeMs === mtimeMs) return cache.data;
    const parsed = JSON.parse(await fs.readFile(FILE, "utf8"));
    const data: UsageFile = { months: parsed?.months && typeof parsed.months === "object" ? parsed.months : {} };
    cache = { data, mtimeMs };
    return data;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { months: {} };
    throw e;
  }
}

/** Adds one request's tokens. Failures are logged, never thrown (usage must not break chat). */
export function recordUsage(username: string, input: number, output: number, estimated = false): Promise<void> {
  if (isDbEnabled()) {
    return q(
      dialect() === "mysql"
        ? `insert into app_usage (month, username, input, output, requests, estimated) values (?, ?, ?, ?, 1, ?)
           on duplicate key update input = input + values(input), output = output + values(output),
             requests = requests + 1, estimated = estimated + values(estimated)`
        : `insert into app_usage (month, username, input, output, requests, estimated) values (?, ?, ?, ?, 1, ?)
           on conflict (month, username) do update set input = app_usage.input + excluded.input, output = app_usage.output + excluded.output,
             requests = app_usage.requests + 1, estimated = app_usage.estimated + excluded.estimated`,
      [monthKey(), username, Math.max(0, Math.round(input)), Math.max(0, Math.round(output)), estimated ? 1 : 0],
    )
      .then(() => undefined)
      .catch((e) => console.error("[usage] couldn't record usage:", e));
  }
  const run = queue.then(async () => {
    const data = await readUsageFile();
    const month = monthKey();
    const months = { ...data.months, [month]: { ...(data.months[month] ?? {}) } };
    const prev = months[month][username] ?? { input: 0, output: 0, requests: 0, estimated: 0 };
    months[month][username] = {
      input: prev.input + Math.max(0, Math.round(input)),
      output: prev.output + Math.max(0, Math.round(output)),
      requests: prev.requests + 1,
      estimated: (prev.estimated ?? 0) + (estimated ? 1 : 0),
    };
    const next = { months };
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = `${FILE}.${randomBytes(4).toString("hex")}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    await fs.rename(tmp, FILE);
    cache = { data: next, mtimeMs: (await fs.stat(FILE)).mtimeMs };
  });
  queue = run.catch(() => {});
  return run.catch((e) => console.error("[usage] couldn't record usage:", e));
}

export async function getMonthUsage(month = monthKey()): Promise<Record<string, UsageCounter>> {
  if (isDbEnabled()) {
    const rows = await q<{ username: string; input: string | number; output: string | number; requests: number; estimated: number }>(
      "select username, input, output, requests, estimated from app_usage where month = ?",
      [month],
    );
    return Object.fromEntries(
      rows.map((r) => [r.username, { input: Number(r.input), output: Number(r.output), requests: Number(r.requests), estimated: Number(r.estimated) }]),
    );
  }
  return (await readUsageFile()).months[month] ?? {};
}

export async function getUserMonthTotal(username: string, month = monthKey()): Promise<number> {
  const c = (await getMonthUsage(month))[username];
  return c ? c.input + c.output : 0;
}

export async function listMonths(): Promise<string[]> {
  const months = new Set(
    isDbEnabled() ? (await q<{ month: string }>("select distinct month from app_usage")).map((r) => r.month) : Object.keys((await readUsageFile()).months),
  );
  months.add(monthKey());
  return [...months].sort().reverse();
}

/** Rough token estimate (~4 characters per token) for answers without an exact count. */
export function estimateTokens(chars: number): number {
  return Math.ceil(chars / 4);
}
