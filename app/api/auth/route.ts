import { cookies } from "next/headers";
import { adminUsername, checkAdminPassword, createSessionToken, isAuthEnabled, SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/server/session";
import { verifyUser } from "@/lib/server/users";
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
    if (checkAdminPassword(password)) {
      token = await createSessionToken({ u: username, r: "admin", v: 0 });
      role = "admin";
    }
  } else {
    const user = await verifyUser(username, password);
    if (user) token = await createSessionToken({ u: user.username, r: "user", v: user.version });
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

export async function DELETE() {
  (await cookies()).delete(SESSION_COOKIE);
  return Response.json({ ok: true });
}
