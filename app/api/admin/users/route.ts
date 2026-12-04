import { authorize } from "@/lib/server/guard";
import { jsonError } from "@/lib/server/errors";
import { storageFailureMessage } from "@/lib/server/storage";
import { createUser, listUsers, UserError } from "@/lib/server/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await authorize(req, { admin: true });
  if (auth.response) return auth.response;
  return Response.json({ users: await listUsers() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const auth = await authorize(req, { admin: true });
  if (auth.response) return auth.response;
  const body = (await req.json().catch(() => ({}))) as { username?: unknown; password?: unknown; monthlyTokenLimit?: unknown };
  if (typeof body.username !== "string" || typeof body.password !== "string") {
    return jsonError({ status: 400, code: "invalid_request", message: "Username and password are required." });
  }
  try {
    const limit = typeof body.monthlyTokenLimit === "number" ? body.monthlyTokenLimit : null;
    const user = await createUser(body.username, body.password, limit);
    return Response.json({ user }, { status: 201 });
  } catch (e) {
    if (e instanceof UserError) return jsonError({ status: e.status, code: "user_error", message: e.message });
    console.error("[admin] create user failed:", e);
    return jsonError({ status: 500, code: "storage", message: storageFailureMessage(e) });
  }
}
