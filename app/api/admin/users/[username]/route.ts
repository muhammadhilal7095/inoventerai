import { authorize } from "@/lib/server/guard";
import { jsonError } from "@/lib/server/errors";
import { storageFailureMessage } from "@/lib/server/storage";
import { deleteUser, updateUser, UserError } from "@/lib/server/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ username: string }> };

function fail(e: unknown) {
  if (e instanceof UserError) return jsonError({ status: e.status, code: "user_error", message: e.message });
  console.error("[admin] user update failed:", e);
  return jsonError({ status: 500, code: "storage", message: storageFailureMessage(e) });
}

export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await authorize(req, { admin: true });
  if (auth.response) return auth.response;
  const { username } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { password?: unknown; active?: unknown; monthlyTokenLimit?: unknown; signOutDevice?: unknown };
  const patch: { password?: string; active?: boolean; monthlyTokenLimit?: number | null; signOutDevice?: boolean } = {};
  if (body.signOutDevice === true) patch.signOutDevice = true;
  if (body.monthlyTokenLimit === null || typeof body.monthlyTokenLimit === "number") patch.monthlyTokenLimit = body.monthlyTokenLimit;
  if (typeof body.password === "string") patch.password = body.password;
  if (typeof body.active === "boolean") patch.active = body.active;
  if (!Object.keys(patch).length) return jsonError({ status: 400, code: "invalid_request", message: "Nothing to update." });
  try {
    return Response.json({ user: await updateUser(decodeURIComponent(username), patch) });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await authorize(req, { admin: true });
  if (auth.response) return auth.response;
  const { username } = await ctx.params;
  try {
    await deleteUser(decodeURIComponent(username));
    return Response.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
