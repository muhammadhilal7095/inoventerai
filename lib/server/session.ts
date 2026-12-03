/**
 * Signed session cookies. Runs in both the Node runtime and the proxy,
 * so it only uses Web Crypto APIs.
 */
export const SESSION_COOKIE = "portal_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export type Role = "admin" | "user";
export interface Session {
  /** username */
  u: string;
  r: Role;
  /** credential version — bumped on password reset to revoke old sessions */
  v: number;
  /** device-session id (users only): must match the user's single active session */
  sid?: string;
  exp: number;
}

export function adminPassword(): string {
  return (process.env.ADMIN_PASSWORD || process.env.PORTAL_PASSWORD || "").trim();
}

export function adminUsername(): string {
  return (process.env.ADMIN_USERNAME || "admin").trim().toLowerCase();
}

/** Sign-in is required once an admin password is configured. */
export function isAuthEnabled(): boolean {
  return adminPassword().length > 0;
}

/** Session used when auth is disabled (local, single-person use). */
export const OPEN_SESSION: Session = { u: "admin", r: "admin", v: 0, exp: Number.MAX_SAFE_INTEGER };

async function secretKey(): Promise<CryptoKey> {
  const secret = process.env.SESSION_SECRET?.trim() || `derived:${adminPassword()}:${process.env.OPENAI_API_KEY ?? ""}`;
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

function b64urlBytes(bytes: Uint8Array): string {
  let s = "";
  for (const byte of bytes) s += String.fromCharCode(byte);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(s: string): string {
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

async function sign(data: string): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", await secretKey(), new TextEncoder().encode(data));
  return b64urlBytes(new Uint8Array(sig));
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function createSessionToken(s: Omit<Session, "exp">): Promise<string> {
  const session: Session = { ...s, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS };
  const payload = b64urlBytes(new TextEncoder().encode(JSON.stringify(session)));
  return `v2.${payload}.${await sign(`v2.${payload}`)}`;
}

/** Verifies signature and expiry only. User existence is checked separately on the server. */
export async function verifySessionToken(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v2") return null;
  try {
    if (!safeEqual(await sign(`v2.${parts[1]}`), parts[2])) return null;
    const s = JSON.parse(b64urlDecode(parts[1])) as Session;
    if (typeof s.u !== "string" || (s.r !== "admin" && s.r !== "user") || typeof s.exp !== "number") return null;
    if (s.exp < Date.now() / 1000) return null;
    return s;
  } catch {
    return null;
  }
}

/** Constant-time comparison against the admin password. */
export function checkAdminPassword(input: string): boolean {
  const expected = adminPassword();
  if (!expected) return false;
  const a = new TextEncoder().encode(input);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}
