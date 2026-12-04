import "server-only";
import type { Session } from "./session";
import { getUser } from "./users";
import { getUserMonthTotal } from "./usage";
import { jsonError } from "./errors";

/** Returns a 429 response if a (non-admin) user has used up their monthly token limit. */
export async function monthlyLimitResponse(session: Session): Promise<Response | null> {
  if (session.r === "admin") return null;
  const limit = (await getUser(session.u))?.monthlyTokenLimit;
  if (limit && (await getUserMonthTotal(session.u)) >= limit) {
    return jsonError({
      status: 429,
      code: "monthly_limit",
      message: `You've reached your monthly limit of ${limit.toLocaleString("en-US")} tokens. It resets at the start of next month. Ask the admin if you need more.`,
    });
  }
  return null;
}
