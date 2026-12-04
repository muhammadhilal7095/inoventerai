import "server-only";
import { cookies } from "next/headers";
import { isAuthEnabled, OPEN_SESSION, readCookie, SESSION_COOKIE, verifySessionToken, type Session } from "./session";
import { getUser, isSessionLive, touchDeviceSession } from "./users";
import { jsonError } from "./errors";

/** Full session check: signature, expiry, and (for users) that the account still exists and is active. */
export async function resolveSession(token: string | undefined): Promise<Session | null> {
  if (!isAuthEnabled()) return OPEN_SESSION;
  const s = await verifySessionToken(token);
  if (!s) return null;
  if (s.r === "admin") return s;
  const user = await getUser(s.u);
  if (!user || !user.active || user.version !== s.v) return null;
  // Single-device login: the token must belong to the user's one live device session.
  if (!s.sid || !isSessionLive(user.activeSession) || user.activeSession.id !== s.sid) return null;
  touchDeviceSession(user.username, s.sid);
  return s;
}

/** Session for server components / pages. */
export async function getPageSession(): Promise<Session | null> {
  return resolveSession((await cookies()).get(SESSION_COOKIE)?.value);
}

/**
 * Same-origin + auth guard for API routes.
 * Returns `{ session }` to proceed or `{ response }` to short-circuit with.
 */
export async function authorize(req: Request, opts: { admin?: boolean } = {}): Promise<{ session: Session; response?: never } | { response: Response; session?: never }> {
  const origin = req.headers.get("origin");
  if (origin && req.method !== "GET") {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      /* invalid origin */
    }
    if (!host || originHost !== host) {
      return { response: jsonError({ status: 403, code: "forbidden_origin", message: "Cross-origin requests are not allowed." }) };
    }
  }
  let session: Session | null;
  try {
    session = await resolveSession(readCookie(req, SESSION_COOKIE));
  } catch (e) {
    console.error("[auth] session check failed:", e);
    return { response: jsonError({ status: 503, code: "storage_unavailable", message: "The portal's database is unavailable right now. Please try again in a moment." }) };
  }
  if (!session) {
    return { response: jsonError({ status: 401, code: "unauthorized", message: "Please sign in to use the portal." }) };
  }
  if (opts.admin && session.r !== "admin") {
    return { response: jsonError({ status: 403, code: "forbidden", message: "Only the admin can do this." }) };
  }
  return { session };
}
