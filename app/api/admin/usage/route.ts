import { authorize } from "@/lib/server/guard";
import { listUsers } from "@/lib/server/users";
import { getMonthUsage, listMonths, monthKey } from "@/lib/server/usage";
import { adminUsername } from "@/lib/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface UsageRow {
  username: string;
  role: "admin" | "user";
  status: "active" | "disabled" | "deleted";
  input: number;
  output: number;
  total: number;
  requests: number;
  estimated: number;
  limit: number | null;
}

/** Token usage for one month: every user (even with zero usage) plus the admin. */
export async function GET(req: Request) {
  const auth = await authorize(req, { admin: true });
  if (auth.response) return auth.response;

  const url = new URL(req.url);
  const requested = url.searchParams.get("month") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : monthKey();

  const [usage, users, months] = await Promise.all([getMonthUsage(month), listUsers(), listMonths()]);
  const admin = adminUsername();
  const rows: UsageRow[] = [];
  const seen = new Set<string>();

  const push = (username: string, role: UsageRow["role"], status: UsageRow["status"], limit: number | null) => {
    const c = usage[username] ?? { input: 0, output: 0, requests: 0, estimated: 0 };
    rows.push({ username, role, status, input: c.input, output: c.output, total: c.input + c.output, requests: c.requests, estimated: c.estimated ?? 0, limit });
    seen.add(username);
  };
  push(admin, "admin", "active", null);
  for (const u of users) push(u.username, "user", u.active ? "active" : "disabled", u.monthlyTokenLimit ?? null);
  for (const name of Object.keys(usage)) if (!seen.has(name)) push(name, "user", "deleted", null);

  rows.sort((a, b) => b.total - a.total || a.username.localeCompare(b.username));
  const totals = rows.reduce((t, r) => ({ input: t.input + r.input, output: t.output + r.output, total: t.total + r.total, requests: t.requests + r.requests }), {
    input: 0,
    output: 0,
    total: 0,
    requests: 0,
  });
  return Response.json({ month, currentMonth: monthKey(), months, rows, totals }, { headers: { "Cache-Control": "no-store" } });
}
