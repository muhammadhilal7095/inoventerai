"use client";
import { useCallback, useEffect, useState } from "react";
import { BarChart3, Gauge, Loader2, Pencil, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "./Toast";

interface Row {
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
interface UsageData {
  month: string;
  currentMonth: string;
  months: string[];
  rows: Row[];
  totals: { input: number; output: number; total: number; requests: number };
}

const fmt = (n: number) => n.toLocaleString("en-US");
function short(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(n);
}
function monthLabel(m: string): string {
  return new Date(`${m}-01T00:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

function LimitCell({ row, onSaved, editable }: { row: Row; onSaved: () => void; editable: boolean }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(row.limit ? String(row.limit) : "");
  const [saving, setSaving] = useState(false);

  if (row.role === "admin") return <span className="text-xs text-fg-subtle">Unlimited (admin)</span>;
  if (row.status === "deleted") return <span className="text-xs text-fg-subtle">Deleted user</span>;

  async function save(limit: number | null) {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(row.username)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthlyTokenLimit: limit }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message ?? "Couldn't save the limit.");
      toast(limit ? `Limit for ${row.username} set to ${fmt(limit)} tokens` : `${row.username} is now unlimited`, "success");
      setEditing(false);
      onSaved();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save the limit.", "error");
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(value.replace(/[,\s_]/g, ""));
          if (!value.trim()) save(null);
          else if (Number.isInteger(n) && n > 0) save(n);
          else toast("Enter a whole number of tokens, or leave empty for unlimited.", "error");
        }}
        className="flex flex-wrap items-center gap-1.5"
      >
        <input
          autoFocus
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
          placeholder="e.g. 500000"
          aria-label={`Monthly token limit for ${row.username}`}
          className="h-9 w-32 rounded-lg border border-border bg-bg px-2.5 text-base text-fg focus:border-accent focus:outline-none sm:text-sm"
        />
        <button type="submit" disabled={saving} className="inline-flex h-9 items-center gap-1 rounded-lg bg-accent px-3 text-sm font-medium text-accent-fg disabled:opacity-50">
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Save
        </button>
        {row.limit && (
          <button type="button" disabled={saving} onClick={() => save(null)} className="h-9 rounded-lg px-2 text-sm font-medium text-fg-muted hover:bg-bg-muted">
            Unlimited
          </button>
        )}
        <button type="button" onClick={() => setEditing(false)} className="h-9 rounded-lg px-2 text-sm text-fg-subtle hover:bg-bg-muted">
          Cancel
        </button>
      </form>
    );
  }

  const pct = row.limit ? Math.min(100, (row.total / row.limit) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        {row.limit ? (
          <>
            <div className="flex justify-between gap-2 text-xs">
              <span className={cn("font-medium", pct >= 100 ? "text-danger" : pct >= 80 ? "text-amber-600 dark:text-amber-400" : "text-fg-muted")}>
                {pct >= 100 ? "Limit reached" : `${Math.round(pct)}% used`}
              </span>
              <span className="text-fg-subtle">of {short(row.limit)}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg-muted">
              <div
                className={cn("h-full rounded-full", pct >= 100 ? "bg-danger" : pct >= 80 ? "bg-amber-500" : "bg-accent")}
                style={{ width: `${Math.max(pct, 2)}%` }}
              />
            </div>
          </>
        ) : (
          <span className="text-xs text-fg-subtle">No limit</span>
        )}
      </div>
      {editable && (
        <button
          type="button"
          onClick={() => {
            setValue(row.limit ? String(row.limit) : "");
            setEditing(true);
          }}
          aria-label={`Set monthly limit for ${row.username}`}
          data-tip="Set monthly limit"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-muted hover:text-fg"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function TokenUsage({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const [month, setMonth] = useState<string>("");
  const [data, setData] = useState<UsageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (m: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/usage${m ? `?month=${m}` : ""}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) window.location.href = "/login";
      if (!res.ok) throw new Error(json?.error?.message ?? "Couldn't load usage.");
      setData(json);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load usage.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(month);
  }, [month, load, refreshSignal]);

  const isCurrent = data && data.month === data.currentMonth;
  const activeUsers = data?.rows.filter((r) => r.requests > 0).length ?? 0;
  const anyEstimated = data?.rows.some((r) => r.estimated > 0);

  return (
    <section className="rounded-2xl border border-border bg-bg">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <h2 className="flex flex-1 items-center gap-2 font-medium text-fg">
          <BarChart3 className="h-4 w-4 text-accent" /> Token usage
        </h2>
        <label htmlFor="usage-month" className="sr-only">
          Month
        </label>
        <select
          id="usage-month"
          value={data?.month ?? month}
          onChange={(e) => setMonth(e.target.value)}
          className="h-9 rounded-lg border border-border bg-bg px-2.5 text-base text-fg focus:border-accent focus:outline-none sm:text-sm"
        >
          {(data?.months ?? []).map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
              {data && m === data.currentMonth ? " (this month)" : ""}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => load(month)}
          aria-label="Refresh usage"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-muted hover:text-fg"
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
        </button>
      </div>

      {error ? (
        <p className="px-4 py-8 text-center text-sm text-danger">{error}</p>
      ) : !data ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
        </div>
      ) : (
        <>
          {/* Summary */}
          <div className="grid grid-cols-3 divide-x divide-border border-b border-border">
            {[
              { label: "Total tokens", value: data.totals.total, sub: `${short(data.totals.input)} in · ${short(data.totals.output)} out` },
              { label: "Requests", value: data.totals.requests, sub: isCurrent ? "this month" : monthLabel(data.month) },
              { label: "Active users", value: activeUsers, sub: `of ${data.rows.filter((r) => r.status !== "deleted").length}` },
            ].map((s) => (
              <div key={s.label} className="px-3 py-3.5 sm:px-4">
                <p className="text-xs text-fg-subtle">{s.label}</p>
                <p className="mt-0.5 text-lg font-semibold text-fg tabular-nums sm:text-xl" title={fmt(s.value)}>
                  {s.label === "Total tokens" ? short(s.value) : fmt(s.value)}
                </p>
                <p className="truncate text-xs text-fg-subtle">{s.sub}</p>
              </div>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-fg-subtle">
                  <th className="px-4 py-2.5 font-medium">User</th>
                  <th className="px-3 py-2.5 text-right font-medium">Requests</th>
                  <th className="px-3 py-2.5 text-right font-medium">Input</th>
                  <th className="px-3 py-2.5 text-right font-medium">Output</th>
                  <th className="px-3 py-2.5 text-right font-medium">Total</th>
                  <th className="w-60 px-4 py-2.5 font-medium">Monthly limit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.rows.map((r) => (
                  <tr key={r.username} className={cn(r.status !== "active" && "text-fg-subtle")}>
                    <td className="px-4 py-3">
                      <span className="font-medium text-fg">{r.username}</span>
                      {r.role === "admin" && <span className="ml-2 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent uppercase">Admin</span>}
                      {r.status === "disabled" && <span className="ml-2 text-xs">(disabled)</span>}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{fmt(r.requests)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{fmt(r.input)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{fmt(r.output)}</td>
                    <td className="px-3 py-3 text-right font-semibold text-fg tabular-nums">{fmt(r.total)}</td>
                    <td className="px-4 py-3">
                      <LimitCell row={r} editable={!!isCurrent} onSaved={() => load(month)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="divide-y divide-border md:hidden">
            {data.rows.map((r) => (
              <li key={r.username} className="space-y-2.5 px-4 py-3.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium text-fg">
                    {r.username}
                    {r.role === "admin" && <span className="ml-2 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent uppercase">Admin</span>}
                    {r.status === "disabled" && <span className="ml-2 text-xs font-normal text-fg-subtle">(disabled)</span>}
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-fg tabular-nums">{fmt(r.total)} tokens</span>
                </div>
                <p className="text-xs text-fg-subtle tabular-nums">
                  {fmt(r.requests)} {r.requests === 1 ? "request" : "requests"} · {fmt(r.input)} in · {fmt(r.output)} out
                </p>
                <LimitCell row={r} editable={!!isCurrent} onSaved={() => load(month)} />
              </li>
            ))}
          </ul>

          <div className="space-y-1 border-t border-border px-4 py-3 text-xs leading-relaxed text-fg-subtle">
            <p className="flex items-start gap-1.5">
              <Gauge className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Tokens = input (prompt + chat history + instructions) + output (answer, including the model&apos;s reasoning). Counts come from OpenAI
              and reset on the 1st of each month (UTC). Limits apply to users only, and you can change them for the current month.
            </p>
            {anyEstimated && <p>Some answers were stopped before finishing, so their tokens are estimated (≈ 4 characters per token).</p>}
          </div>
        </>
      )}
    </section>
  );
}
