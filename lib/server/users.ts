import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { DATA_DIR } from "./storage";
import { adminUsername } from "./session";
import { isDbEnabled, q } from "./db";

/**
 * User accounts. Stored in PostgreSQL when DATABASE_URL is set (survives redeploys),
 * otherwise in DATA_DIR/users.json. Passwords are hashed with scrypt.
 */
export interface StoredUser {
  username: string;
  passwordHash: string;
  salt: string;
  active: boolean;
  version: number;
  createdAt: number;
  lastLoginAt?: number;
  /** Max input+output tokens per calendar month. Undefined = unlimited. */
  monthlyTokenLimit?: number;
  /** The one device this user is signed in on (single-device login). */
  activeSession?: DeviceSession;
}

export interface DeviceSession {
  id: string;
  device: string;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
}

export interface PublicUser {
  username: string;
  active: boolean;
  createdAt: number;
  lastLoginAt?: number;
  monthlyTokenLimit?: number;
  activeDevice?: { device: string; since: number; lastSeenAt: number };
}

export class UserError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const ALREADY_SIGNED_IN = (device: string) =>
  `This account is already signed in on another device (${device}). Sign out there first, or ask the admin to sign that device out.`;

function hash(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password, Buffer.from(salt, "hex"), 64, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export function isSessionLive(s: DeviceSession | undefined): s is DeviceSession {
  return Boolean(s && s.expiresAt > Date.now());
}

const toPublic = (u: StoredUser): PublicUser => ({
  username: u.username,
  active: u.active,
  createdAt: u.createdAt,
  lastLoginAt: u.lastLoginAt,
  monthlyTokenLimit: u.monthlyTokenLimit,
  activeDevice: isSessionLive(u.activeSession)
    ? { device: u.activeSession.device, since: u.activeSession.createdAt, lastSeenAt: u.activeSession.lastSeenAt }
    : undefined,
});

export function normalizeUsername(name: string): string {
  return name.trim().toLowerCase();
}

function validatePassword(password: string) {
  if (password.length < 6) throw new UserError("Password must be at least 6 characters.");
  if (password.length > 200) throw new UserError("Password is too long.");
}

function validateLimit(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 10_000_000_000) throw new UserError("Monthly limit must be a whole number of tokens (or empty for unlimited).");
}

// ─── File backend ───────────────────────────────────────────────────────────
const FILE = path.join(DATA_DIR, "users.json");
// In-memory cache, validated against the file's mtime. Next.js may load this module
// separately for pages and API routes, so the file is the single source of truth.
let cache: { users: StoredUser[]; mtimeMs: number } | null = null;
let queue: Promise<unknown> = Promise.resolve();

export async function readUsersFile(): Promise<StoredUser[]> {
  try {
    const { mtimeMs } = await fs.stat(FILE);
    if (cache && cache.mtimeMs === mtimeMs) return cache.users;
    const data = JSON.parse(await fs.readFile(FILE, "utf8"));
    cache = { users: Array.isArray(data?.users) ? data.users : [], mtimeMs };
    return cache.users;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      cache = null;
      return [];
    }
    throw e;
  }
}

async function writeFile(users: StoredUser[]) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.${randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ users }, null, 2), { mode: 0o600 });
  await fs.rename(tmp, FILE);
  cache = { users, mtimeMs: (await fs.stat(FILE)).mtimeMs };
}

/** Serialize writes so concurrent admin actions can't clobber each other. */
function mutate<T>(fn: (users: StoredUser[]) => Promise<{ users: StoredUser[]; result: T }>): Promise<T> {
  const run = queue.then(async () => {
    const { users, result } = await fn([...(await readUsersFile())]);
    await writeFile(users);
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

// ─── Database backend ───────────────────────────────────────────────────────
interface UserRow {
  username: string;
  password_hash: string;
  salt: string;
  active: boolean;
  version: number;
  created_at: string;
  last_login_at: string | null;
  monthly_token_limit: string | null;
  session_id: string | null;
  session_device: string | null;
  session_created_at: string | null;
  session_last_seen_at: string | null;
  session_expires_at: string | null;
}

const num = (v: string | null) => (v == null ? undefined : Number(v));

function fromRow(r: UserRow): StoredUser {
  return {
    username: r.username,
    passwordHash: r.password_hash,
    salt: r.salt,
    active: r.active,
    version: r.version,
    createdAt: Number(r.created_at),
    lastLoginAt: num(r.last_login_at),
    monthlyTokenLimit: num(r.monthly_token_limit),
    activeSession: r.session_id
      ? {
          id: r.session_id,
          device: r.session_device ?? "unknown device",
          createdAt: Number(r.session_created_at),
          lastSeenAt: Number(r.session_last_seen_at),
          expiresAt: Number(r.session_expires_at),
        }
      : undefined,
  };
}

const CLEAR_SESSION = "session_id = null, session_device = null, session_created_at = null, session_last_seen_at = null, session_expires_at = null";

// ─── Public API ─────────────────────────────────────────────────────────────
export async function listUsers(): Promise<PublicUser[]> {
  if (isDbEnabled()) return (await q<UserRow>("select * from app_users order by created_at desc")).map((r) => toPublic(fromRow(r)));
  return (await readUsersFile()).map(toPublic).sort((a, b) => b.createdAt - a.createdAt);
}

export async function getUser(username: string): Promise<StoredUser | undefined> {
  const name = normalizeUsername(username);
  if (isDbEnabled()) {
    const [r] = await q<UserRow>("select * from app_users where username = $1", [name]);
    return r ? fromRow(r) : undefined;
  }
  return (await readUsersFile()).find((u) => u.username === name);
}

export async function createUser(usernameRaw: string, password: string, monthlyTokenLimit?: number | null): Promise<PublicUser> {
  const username = normalizeUsername(usernameRaw);
  if (monthlyTokenLimit != null) validateLimit(monthlyTokenLimit);
  if (!USERNAME_RE.test(username)) {
    throw new UserError("Username must be 3–32 characters: letters, numbers, dot, dash or underscore.");
  }
  if (username === adminUsername()) throw new UserError("That username is reserved for the admin.");
  validatePassword(password);
  const salt = randomBytes(16).toString("hex");
  const passwordHash = (await hash(password, salt)).toString("hex");
  const user: StoredUser = { username, passwordHash, salt, active: true, version: 1, createdAt: Date.now() };
  if (monthlyTokenLimit != null) user.monthlyTokenLimit = monthlyTokenLimit;

  if (isDbEnabled()) {
    const rows = await q(
      `insert into app_users (username, password_hash, salt, active, version, created_at, monthly_token_limit)
       values ($1, $2, $3, true, 1, $4, $5) on conflict (username) do nothing returning username`,
      [username, passwordHash, salt, user.createdAt, user.monthlyTokenLimit ?? null],
    );
    if (!rows.length) throw new UserError("A user with that username already exists.", 409);
    return toPublic(user);
  }
  return mutate(async (users) => {
    if (users.some((u) => u.username === username)) throw new UserError("A user with that username already exists.", 409);
    return { users: [...users, user], result: toPublic(user) };
  });
}

export async function updateUser(
  usernameRaw: string,
  patch: { password?: string; active?: boolean; monthlyTokenLimit?: number | null; signOutDevice?: boolean },
): Promise<PublicUser> {
  const username = normalizeUsername(usernameRaw);
  if (patch.monthlyTokenLimit != null) validateLimit(patch.monthlyTokenLimit);
  let newHash: { salt: string; passwordHash: string } | null = null;
  if (patch.password !== undefined) {
    validatePassword(patch.password);
    const salt = randomBytes(16).toString("hex");
    newHash = { salt, passwordHash: (await hash(patch.password, salt)).toString("hex") };
  }
  // Password change, disabling, or an explicit reset all free the user's device slot.
  const clearSession = Boolean(newHash || patch.active === false || patch.signOutDevice);

  if (isDbEnabled()) {
    const sets: string[] = [];
    const params: unknown[] = [username];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      sets.push(sql.replace("?", `$${params.length}`));
    };
    if (newHash) {
      add("password_hash = ?", newHash.passwordHash);
      add("salt = ?", newHash.salt);
      sets.push("version = version + 1"); // signs out existing sessions
    }
    if (patch.active !== undefined) add("active = ?", patch.active);
    if (patch.monthlyTokenLimit !== undefined) add("monthly_token_limit = ?", patch.monthlyTokenLimit);
    if (clearSession) sets.push(CLEAR_SESSION);
    const sql = sets.length
      ? `update app_users set ${sets.join(", ")} where username = $1 returning *`
      : "select * from app_users where username = $1";
    const [r] = await q<UserRow>(sql, params);
    if (!r) throw new UserError("User not found.", 404);
    return toPublic(fromRow(r));
  }
  return mutate(async (users) => {
    const i = users.findIndex((u) => u.username === username);
    if (i < 0) throw new UserError("User not found.", 404);
    const u = { ...users[i] };
    if (clearSession) delete u.activeSession;
    if (newHash) {
      Object.assign(u, newHash);
      u.version += 1;
    }
    if (patch.active !== undefined) u.active = patch.active;
    if (patch.monthlyTokenLimit === null) delete u.monthlyTokenLimit;
    else if (patch.monthlyTokenLimit !== undefined) u.monthlyTokenLimit = patch.monthlyTokenLimit;
    users[i] = u;
    return { users, result: toPublic(u) };
  });
}

export async function deleteUser(usernameRaw: string): Promise<void> {
  const username = normalizeUsername(usernameRaw);
  if (isDbEnabled()) {
    const rows = await q("delete from app_users where username = $1 returning username", [username]);
    if (!rows.length) throw new UserError("User not found.", 404);
    return;
  }
  return mutate(async (users) => {
    if (!users.some((u) => u.username === username)) throw new UserError("User not found.", 404);
    return { users: users.filter((u) => u.username !== username), result: undefined };
  });
}

const DUMMY_SALT = randomBytes(16).toString("hex");

/** Returns the user if the credentials are valid and the account is active. */
export async function verifyUser(usernameRaw: string, password: string): Promise<StoredUser | null> {
  const user = await getUser(usernameRaw);
  const computed = await hash(password, user?.salt ?? DUMMY_SALT); // same cost whether or not the user exists
  if (!user) return null;
  const expected = Buffer.from(user.passwordHash, "hex");
  if (expected.length !== computed.length || !timingSafeEqual(expected, computed)) return null;
  if (!user.active) return null;
  const now = Date.now();
  if (isDbEnabled()) {
    q("update app_users set last_login_at = $2 where username = $1", [user.username, now]).catch(() => {});
  } else {
    mutate(async (users) => ({
      users: users.map((u) => (u.username === user.username ? { ...u, lastLoginAt: now } : u)),
      result: undefined,
    })).catch(() => {});
  }
  return user;
}

/**
 * Claims the user's single device slot. Throws (409) if another device holds a live session,
 * unless `replaceSid` proves the request comes from that same device.
 */
export async function startDeviceSession(usernameRaw: string, device: string, ttlMs: number, replaceSid?: string): Promise<string> {
  const username = normalizeUsername(usernameRaw);
  const id = randomBytes(18).toString("base64url");
  const now = Date.now();

  if (isDbEnabled()) {
    // One atomic statement: two devices signing in at the same moment can't both win.
    const rows = await q(
      `update app_users
          set session_id = $2, session_device = $3, session_created_at = $4, session_last_seen_at = $4, session_expires_at = $5
        where username = $1
          and (session_id is null or session_expires_at is null or session_expires_at <= $4 or session_id = $6)
        returning username`,
      [username, id, device, now, now + ttlMs, replaceSid ?? ""],
    );
    if (rows.length) return id;
    const current = await getUser(username);
    if (!current) throw new UserError("User not found.", 404);
    throw new UserError(ALREADY_SIGNED_IN(current.activeSession?.device ?? "another device"), 409);
  }
  return mutate(async (users) => {
    const i = users.findIndex((u) => u.username === username);
    if (i < 0) throw new UserError("User not found.", 404);
    const current = users[i].activeSession;
    if (isSessionLive(current) && current.id !== replaceSid) throw new UserError(ALREADY_SIGNED_IN(current.device), 409);
    users[i] = { ...users[i], activeSession: { id, device, createdAt: now, lastSeenAt: now, expiresAt: now + ttlMs } };
    return { users, result: id };
  });
}

/** Frees the device slot if `sid` still owns it (normal sign-out). */
export async function endDeviceSession(usernameRaw: string, sid: string): Promise<void> {
  const username = normalizeUsername(usernameRaw);
  if (isDbEnabled()) {
    await q(`update app_users set ${CLEAR_SESSION} where username = $1 and session_id = $2`, [username, sid]);
    return;
  }
  await mutate(async (users) => ({
    users: users.map((u) => {
      if (u.username !== username || u.activeSession?.id !== sid) return u;
      const { activeSession: _drop, ...rest } = u;
      void _drop;
      return rest;
    }),
    result: undefined,
  }));
}

const lastTouch = new Map<string, number>();
/** Records activity at most every 5 minutes per session (cheap "last active" display). */
export function touchDeviceSession(usernameRaw: string, sid: string): void {
  const now = Date.now();
  if (now - (lastTouch.get(sid) ?? 0) < 5 * 60_000) return;
  lastTouch.set(sid, now);
  const username = normalizeUsername(usernameRaw);
  if (isDbEnabled()) {
    q("update app_users set session_last_seen_at = $3 where username = $1 and session_id = $2", [username, sid, now]).catch(() => {});
    return;
  }
  mutate(async (users) => ({
    users: users.map((u) =>
      u.username === username && u.activeSession?.id === sid ? { ...u, activeSession: { ...u.activeSession, lastSeenAt: now } } : u,
    ),
    result: undefined,
  })).catch(() => {});
}

/** "Chrome on Windows", "Safari on iPhone", … from a User-Agent header. */
export function describeDevice(ua: string | null): string {
  const s = ua ?? "";
  const os = /iPhone/.test(s)
    ? "iPhone"
    : /iPad/.test(s)
      ? "iPad"
      : /Android/.test(s)
        ? "Android"
        : /Windows/.test(s)
          ? "Windows"
          : /Mac OS X|Macintosh/.test(s)
            ? "Mac"
            : /CrOS/.test(s)
              ? "Chromebook"
              : /Linux/.test(s)
                ? "Linux"
                : "unknown device";
  const browser = /Edg\//.test(s)
    ? "Edge"
    : /OPR\/|Opera/.test(s)
      ? "Opera"
      : /SamsungBrowser/.test(s)
        ? "Samsung Internet"
        : /Firefox|FxiOS/.test(s)
          ? "Firefox"
          : /Chrome|CriOS/.test(s)
            ? "Chrome"
            : /Safari/.test(s)
              ? "Safari"
              : "Browser";
  return `${browser} on ${os}`;
}
