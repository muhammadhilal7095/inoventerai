import { cookies } from "next/headers";
import {
  adminUsername,
  checkAdminPassword,
  createSessionToken,
  isAuthEnabled,
  readCookie,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  verifySessionToken,
} from "@/lib/server/session";
import { describeDevice, endDeviceSession, startDeviceSession, UserError, verifyUser } from "@/lib/server/users";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { jsonError } from "@/lib/server/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isAuthEnabled()) return Response.json({ ok: true, role: "admin" });

  const limit = rateLimit(`auth:${clientIp(req)}`, 10);
  if (!limit.ok) {
    return jsonError({ status: 429, code: "rate_limited", message: `Too many attempts. Try again in ${limit.retryAfter}s.` });
  }
  const body = (await req.json().catch(() => ({}))) as { username?: unknown; password?: unknown };
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase().slice(0, 64) : "";
  const password = typeof body.password === "string" ? body.password.slice(0, 500) : "";
  if (!username || !password) {
    return jsonError({ status: 400, code: "missing_fields", message: "Enter your username and password." });
  }

  let token: string | null = null;
  let role: "admin" | "user" = "user";
  if (username === adminUsername()) {
    // The admin may sign in on several devices.
    if (checkAdminPassword(password)) {
      token = await createSessionToken({ u: username, r: "admin", v: 0 });
      role = "admin";
    }
  } else {
    let user: Awaited<ReturnType<typeof verifyUser>> = null;
    try {
      user = await verifyUser(username, password);
    } catch (e) {
      console.error("[auth] user lookup failed:", e);
      return jsonError({ status: 503, code: "storage_unavailable", message: "Sign-in is temporarily unavailable (the database can't be reached). Please try again shortly." });
    }
    if (user) {
      // Single-device rule: re-signing in on the same device (its current cookie) is allowed.
      const existing = await verifySessionToken(readCookie(req, SESSION_COOKIE));
      const sameDeviceSid = existing && existing.r === "user" && existing.u === user.username ? existing.sid : undefined;
      try {
        const sid = await startDeviceSession(user.username, describeDevice(req.headers.get("user-agent")), SESSION_TTL_SECONDS * 1000, sameDeviceSid);
        token = await createSessionToken({ u: user.username, r: "user", v: user.version, sid });
      } catch (e) {
        if (e instanceof UserError) return jsonError({ status: e.status, code: "already_signed_in", message: e.message });
        console.error("[auth] starting the device session failed:", e);
        return jsonError({ status: 503, code: "storage_unavailable", message: "Sign-in is temporarily unavailable (the database can't be reached). Please try again shortly." });
      }
    }
  }
  if (!token) {
    return jsonError({ status: 401, code: "invalid_credentials", message: "Incorrect username or password, or the account is disabled." });
  }

  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && !process.env.ALLOW_HTTP_COOKIES,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return Response.json({ ok: true, role });
}

/** Sign out: also frees the user's device slot so they can sign in elsewhere. */
export async function DELETE(req: Request) {
  const session = await verifySessionToken(readCookie(req, SESSION_COOKIE));
  if (session?.r === "user" && session.sid) {
    await endDeviceSession(session.u, session.sid).catch((e) => console.error("[auth] sign-out cleanup failed:", e));
  }
  (await cookies()).delete(SESSION_COOKIE);
  return Response.json({ ok: true });
}
