import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { adminUsername } from "./session";

/**
 * File-backed user store (data/users.json). Passwords are hashed with scrypt.
 * Needs a writable disk: your own computer, a VPS, Railway/Render/Fly with a volume.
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

const DATA_DIR = process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data");
const FILE = path.join(DATA_DIR, "users.json");
export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;

// In-memory cache, validated against the file's mtime. Next.js may load this module
// separately for pages and API routes, so the file is the single source of truth.
let cache: { users: StoredUser[]; mtimeMs: number } | null = null;
let queue: Promise<unknown> = Promise.resolve();

function hash(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password, Buffer.from(salt, "hex"), 64, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

async function read(): Promise<StoredUser[]> {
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

async function write(users: StoredUser[]) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.${randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ users }, null, 2), { mode: 0o600 });
  await fs.rename(tmp, FILE);
  cache = { users, mtimeMs: (await fs.stat(FILE)).mtimeMs };
}

/** Serialize writes so concurrent admin actions can't clobber each other. */
function mutate<T>(fn: (users: StoredUser[]) => Promise<{ users: StoredUser[]; result: T }>): Promise<T> {
  const run = queue.then(async () => {
    const { users, result } = await fn([...(await read())]);
    await write(users);
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

const toPublic = (u: StoredUser): PublicUser => ({
  username: u.username,
  active: u.active,
  createdAt: u.createdAt,
  lastLoginAt: u.lastLoginAt,
  monthlyTokenLimit: u.monthlyTokenLimit,
  activeDevice: isSessionLive(u.activeSession)
    ? { device: u.activeSession!.device, since: u.activeSession!.createdAt, lastSeenAt: u.activeSession!.lastSeenAt }
    : undefined,
});

export function isSessionLive(s: DeviceSession | undefined): s is DeviceSession {
  return Boolean(s && s.expiresAt > Date.now());
}

export function normalizeUsername(name: string): string {
  return name.trim().toLowerCase();
}

function validatePassword(password: string) {
  if (password.length < 6) throw new UserError("Password must be at least 6 characters.");
  if (password.length > 200) throw new UserError("Password is too long.");
}

export async function listUsers(): Promise<PublicUser[]> {
  return (await read()).map(toPublic).sort((a, b) => b.createdAt - a.createdAt);
}

export async function getUser(username: string): Promise<StoredUser | undefined> {
  return (await read()).find((u) => u.username === normalizeUsername(username));
}

function validateLimit(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 10_000_000_000) throw new UserError("Monthly limit must be a whole number of tokens (or empty for unlimited).");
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
  return mutate(async (users) => {
    if (users.some((u) => u.username === username)) throw new UserError("A user with that username already exists.", 409);
    const user: StoredUser = { username, passwordHash, salt, active: true, version: 1, createdAt: Date.now() };
    if (monthlyTokenLimit != null) user.monthlyTokenLimit = monthlyTokenLimit;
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
  return mutate(async (users) => {
    const i = users.findIndex((u) => u.username === username);
    if (i < 0) throw new UserError("User not found.", 404);
    const u = { ...users[i] };
    // Password change, disabling, or an explicit reset all free the user's device slot.
    if (newHash || patch.active === false || patch.signOutDevice) delete u.activeSession;
    if (newHash) {
      Object.assign(u, newHash);
      u.version += 1; // signs out existing sessions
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
  mutate(async (users) => ({
    users: users.map((u) => (u.username === user.username ? { ...u, lastLoginAt: Date.now() } : u)),
    result: undefined,
  })).catch(() => {});
  return user;
}

/**
 * Claims the user's single device slot. Throws (409) if another device holds a live session,
 * unless `replaceSid` proves the request comes from that same device.
 */
export async function startDeviceSession(usernameRaw: string, device: string, ttlMs: number, replaceSid?: string): Promise<string> {
  const username = normalizeUsername(usernameRaw);
  const id = randomBytes(18).toString("base64url");
  return mutate(async (users) => {
    const i = users.findIndex((u) => u.username === username);
    if (i < 0) throw new UserError("User not found.", 404);
    const current = users[i].activeSession;
    if (isSessionLive(current) && current.id !== replaceSid) {
      throw new UserError(
        `This account is already signed in on another device (${current.device}). Sign out there first, or ask the admin to sign that device out.`,
        409,
      );
    }
    const now = Date.now();
    users[i] = { ...users[i], activeSession: { id, device, createdAt: now, lastSeenAt: now, expiresAt: now + ttlMs } };
    return { users, result: id };
  });
}

/** Frees the device slot if `sid` still owns it (normal sign-out). */
export async function endDeviceSession(usernameRaw: string, sid: string): Promise<void> {
  const username = normalizeUsername(usernameRaw);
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
