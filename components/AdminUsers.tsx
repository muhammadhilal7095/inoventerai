"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Check, Copy, KeyRound, Loader2, LogOut, MonitorSmartphone, PlugZap, RefreshCw, ShieldCheck, Trash2, UserPlus, Users, Wand2 } from "lucide-react";
import { ApiConnectionCard } from "./ApiConnectionCard";
import { TokenUsage } from "./TokenUsage";
import { StorageCard } from "./StorageCard";
import { cn, copyText, formatTime } from "@/lib/utils";
import { LogoMark } from "./Logo";
import { ToastProvider, useToast } from "./Toast";

interface PublicUser {
  username: string;
  active: boolean;
  createdAt: number;
  lastLoginAt?: number;
  monthlyTokenLimit?: number;
  activeDevice?: { device: string; since: number; lastSeenAt: number };
}

function ago(ts: number): string {
  const m = Math.floor((Date.now() - ts) / 60_000);
  if (m < 5) return "active now";
  if (m < 60) return `active ${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `active ${h} h ago`;
  return `active ${Math.floor(h / 24)} d ago`;
}

const LIMIT_PRESETS = [
  { label: "50K", value: 50_000 },
  { label: "200K", value: 200_000 },
  { label: "1M", value: 1_000_000 },
  { label: "5M", value: 5_000_000 },
];

/** "1,000,000" / "1m" / "200k" → number; "" → null; invalid → NaN */
function parseLimit(raw: string): number | null {
  const t = raw.trim().toLowerCase().replace(/[,\s_]/g, "");
  if (!t) return null;
  const m = /^(\d+(?:\.\d+)?)([km]?)$/.exec(t);
  if (!m) return NaN;
  const n = Math.round(Number(m[1]) * (m[2] === "m" ? 1_000_000 : m[2] === "k" ? 1_000 : 1));
  return n >= 1 ? n : NaN;
}

function randomPassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

const inputCls =
  "h-11 w-full rounded-xl border border-border bg-bg px-3.5 text-base text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-4 focus:ring-[var(--ring)] sm:text-sm";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.location.href = "/login";
  if (!res.ok) throw new Error(data?.error?.message ?? `Request failed (${res.status}).`);
  return data as T;
}

/** Shows freshly created credentials once, with a copy button. */
function CredentialCard({ username, password, limit, onClose }: { username: string; password: string; limit?: number | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text =
    `Inoventra AI login\nWebsite: ${typeof window !== "undefined" ? window.location.origin : ""}\nUsername: ${username}\nPassword: ${password}` +
    (limit ? `\nMonthly limit: ${limit.toLocaleString("en-US")} tokens` : "");
  return (
    <div className="animate-pop rounded-2xl border border-accent/40 bg-accent-soft p-4">
      <p className="text-sm font-medium text-fg">Share these login details with the user</p>
      <p className="mt-0.5 text-xs text-fg-muted">The password is shown only once. Copy it now.</p>
      <pre className="mt-3 overflow-x-auto rounded-xl border border-border bg-bg p-3 font-mono text-sm leading-relaxed text-fg">{text}</pre>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={async () => {
            if (await copyText(text)) {
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }
          }}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg hover:bg-accent-hover"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? "Copied" : "Copy login details"}
        </button>
        <button type="button" onClick={onClose} className="h-10 rounded-xl px-4 text-sm font-medium text-fg-muted hover:bg-bg-muted hover:text-fg">
          Done
        </button>
      </div>
    </div>
  );
}

function UserRow({ user, onChanged, onCredentials }: { user: PublicUser; onChanged: () => void; onCredentials: (u: string, p: string) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function run(kind: string, fn: () => Promise<unknown>, success: string) {
    setBusy(kind);
    try {
      await fn();
      toast(success, "success");
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Something went wrong.", "error");
    } finally {
      setBusy(null);
    }
  }
  const url = `/api/admin/users/${encodeURIComponent(user.username)}`;

  return (
    <li className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium text-fg">{user.username}</span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-medium",
              user.active ? "bg-accent-soft text-accent" : "bg-bg-muted text-fg-subtle",
            )}
          >
            {user.active ? "Active" : "Disabled"}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-fg-subtle">
          {user.monthlyTokenLimit ? `Limit ${user.monthlyTokenLimit.toLocaleString("en-US")} tokens/month` : "No token limit"} · Added {formatTime(user.createdAt)} ·{" "}
          {user.lastLoginAt ? `Last sign-in ${formatTime(user.lastLoginAt)}` : "Never signed in"}
        </p>
        <p className={cn("mt-1 flex items-center gap-1.5 text-xs", user.activeDevice ? "text-fg-muted" : "text-fg-subtle")}>
          <MonitorSmartphone className={cn("h-3.5 w-3.5 shrink-0", user.activeDevice && "text-success")} />
          {user.activeDevice ? (
            <span>
              Signed in on <b className="font-medium text-fg">{user.activeDevice.device}</b> · {ago(user.activeDevice.lastSeenAt)}
            </span>
          ) : (
            <span>Not signed in on any device</span>
          )}
        </p>
      </div>
      {confirmDelete ? (
        <div className="flex items-center gap-2">
          <span className="text-sm text-fg">Delete {user.username}?</span>
          <button
            type="button"
            onClick={() => run("delete", () => api(url, { method: "DELETE" }), "User deleted")}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-danger px-3 text-sm font-medium text-white"
          >
            {busy === "delete" && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Delete
          </button>
          <button type="button" onClick={() => setConfirmDelete(false)} className="h-9 rounded-lg px-3 text-sm font-medium text-fg-muted hover:bg-bg-muted">
            Cancel
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {user.activeDevice && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() =>
                run("signout", () => api(url, { method: "PATCH", body: JSON.stringify({ signOutDevice: true }) }), `${user.username} signed out. They can sign in on a new device now.`)
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium text-fg hover:bg-bg-muted disabled:opacity-50"
            >
              {busy === "signout" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />} Sign out device
            </button>
          )}
          <button
            type="button"
            disabled={!!busy}
            onClick={() => {
              const password = randomPassword();
              run(
                "reset",
                async () => {
                  await api(url, { method: "PATCH", body: JSON.stringify({ password }) });
                  onCredentials(user.username, password);
                },
                "Password reset",
              );
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium text-fg hover:bg-bg-muted disabled:opacity-50"
          >
            {busy === "reset" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />} Reset password
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() =>
              run(
                "toggle",
                () => api(url, { method: "PATCH", body: JSON.stringify({ active: !user.active }) }),
                user.active ? "User disabled" : "User enabled",
              )
            }
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium text-fg hover:bg-bg-muted disabled:opacity-50"
          >
            {busy === "toggle" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {user.active ? "Disable" : "Enable"}
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => setConfirmDelete(true)}
            aria-label={`Delete ${user.username}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-danger/40 px-3 text-sm font-medium text-danger hover:bg-danger-soft disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      )}
    </li>
  );
}

function AdminUsersInner({ authEnabled, adminName }: { authEnabled: boolean; adminName: string }) {
  const toast = useToast();
  const [users, setUsers] = useState<PublicUser[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState(() => randomPassword());
  const [limitInput, setLimitInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<{ username: string; password: string; limit?: number | null } | null>(null);
  const [usageSignal, setUsageSignal] = useState(0);

  const load = useCallback(async () => {
    try {
      const data = await api<{ users: PublicUser[] }>("/api/admin/users");
      setUsers(data.users);
      setLoadError(null);
      setUsageSignal((n) => n + 1);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load users.");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function addUser(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const name = username.trim().toLowerCase();
      const limit = parseLimit(limitInput);
      if (Number.isNaN(limit)) throw new Error("Enter the token limit as a number (e.g. 500000, 200k or 1m), or leave it empty for unlimited.");
      await api("/api/admin/users", { method: "POST", body: JSON.stringify({ username: name, password, monthlyTokenLimit: limit }) });
      setCredentials({ username: name, password, limit });
      setUsername("");
      setPassword(randomPassword());
      setLimitInput("");
      toast("User added", "success");
      load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Couldn't add user.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-dvh bg-bg-subtle">
      <header className="safe-top border-b border-border bg-bg">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
          <Link href="/" className="-ml-2 inline-flex h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium text-fg-muted hover:bg-bg-muted hover:text-fg">
            <ArrowLeft className="h-4 w-4" /> Back to chat
          </Link>
          <div className="flex-1" />
          <LogoMark size={28} />
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:py-10">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-fg">
            <ShieldCheck className="h-6 w-6 text-accent" /> Admin portal
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
            Connect your OpenAI API key, see how many tokens each user uses per month, and manage who can use the portal. Users only see a simple screen with a prompt box and the AI&apos;s
            answer: no settings, model choice or chat history.
          </p>
        </div>

        {!authEnabled && (
          <div role="alert" className="flex gap-3 rounded-2xl border border-amber-400/50 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-medium">Sign-in is turned off</p>
              <p className="mt-1 leading-relaxed">
                Set <code className="font-mono">ADMIN_PASSWORD</code> in <code className="font-mono">.env.local</code> and restart the server. Until then,
                anyone who opens the portal gets full admin access, and the users below can&apos;t sign in.
              </p>
            </div>
          </div>
        )}

        <StorageCard />

        <section id="api" className="rounded-2xl border border-border bg-bg p-4 sm:p-5">
          <h2 className="mb-4 flex items-center gap-2 font-medium text-fg">
            <PlugZap className="h-4 w-4 text-accent" /> API connection
          </h2>
          <ApiConnectionCard />
        </section>

        <TokenUsage refreshSignal={usageSignal} />

        <h2 className="flex items-center gap-2 pt-2 text-lg font-semibold text-fg">
          <Users className="h-5 w-5 text-accent" /> Users
        </h2>

        <section className="rounded-2xl border border-border bg-bg p-4 sm:p-5">
          <h2 className="flex items-center gap-2 font-medium text-fg">
            <UserPlus className="h-4 w-4 text-accent" /> Add a user
          </h2>
          <form onSubmit={addUser} className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="new-username" className="text-sm font-medium text-fg">
                Username
              </label>
              <input
                id="new-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. ali"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={32}
                className={inputCls}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="new-password" className="text-sm font-medium text-fg">
                Password
              </label>
              <div className="relative">
                <input
                  id="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  spellCheck={false}
                  maxLength={200}
                  className={cn(inputCls, "pr-11 font-mono")}
                />
                <button
                  type="button"
                  onClick={() => setPassword(randomPassword())}
                  aria-label="Generate a new password"
                  data-tip="Generate password"
                  data-tip-pos="top"
                  className="absolute top-1/2 right-1 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-muted hover:text-fg"
                >
                  <Wand2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="new-limit" className="text-sm font-medium text-fg">
                Monthly token limit
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  id="new-limit"
                  value={limitInput}
                  onChange={(e) => setLimitInput(e.target.value)}
                  inputMode="numeric"
                  placeholder="Unlimited"
                  autoComplete="off"
                  aria-describedby="limit-hint"
                  className={cn(inputCls, "sm:max-w-[220px]", Number.isNaN(parseLimit(limitInput)) && "border-danger focus:border-danger")}
                />
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick limits">
                  {LIMIT_PRESETS.map((p) => {
                    const selected = parseLimit(limitInput) === p.value;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setLimitInput(p.value.toLocaleString("en-US"))}
                        className={cn(
                          "h-9 rounded-lg border px-3 text-sm font-medium transition-colors",
                          selected ? "border-accent bg-accent-soft text-accent" : "border-border text-fg-muted hover:bg-bg-muted hover:text-fg",
                        )}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    aria-pressed={!limitInput.trim()}
                    onClick={() => setLimitInput("")}
                    className={cn(
                      "h-9 rounded-lg border px-3 text-sm font-medium transition-colors",
                      !limitInput.trim() ? "border-accent bg-accent-soft text-accent" : "border-border text-fg-muted hover:bg-bg-muted hover:text-fg",
                    )}
                  >
                    Unlimited
                  </button>
                </div>
              </div>
              <p id="limit-hint" className="text-xs text-fg-subtle">
                {(() => {
                  const n = parseLimit(limitInput);
                  if (n === null) return "No limit: this user can use as many tokens as they like.";
                  if (Number.isNaN(n)) return "Enter a number like 500000, 200k or 1m.";
                  return `${n.toLocaleString("en-US")} tokens per month (input + output). About ${Math.round(n / 1000).toLocaleString("en-US")} average-length answers. Resets on the 1st.`;
                })()}
              </p>
            </div>

            <div className="flex flex-col-reverse gap-3 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-fg-subtle">3–32 characters: letters, numbers, dot, dash or underscore. Password at least 6 characters.</p>
              <button
                type="submit"
                disabled={saving || username.trim().length < 3 || password.length < 6 || Number.isNaN(parseLimit(limitInput))}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Add user
              </button>
            </div>
          </form>
          {formError && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {formError}
            </p>
          )}
        </section>

        {credentials && <CredentialCard {...credentials} onClose={() => setCredentials(null)} />}

        <section className="overflow-hidden rounded-2xl border border-border bg-bg">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="font-medium text-fg">
              Users {users && <span className="text-fg-subtle">({users.length})</span>}
            </h2>
            <button
              type="button"
              onClick={load}
              aria-label="Refresh list"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-muted hover:text-fg"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
          {loadError ? (
            <p className="px-4 py-8 text-center text-sm text-danger">{loadError}</p>
          ) : users === null ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
            </div>
          ) : users.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-fg-subtle">No users yet. Add your first user above.</p>
          ) : (
            <ul className="divide-y divide-border">
              {users.map((u) => (
                <UserRow key={u.username} user={u} onChanged={load} onCredentials={(username, password) => setCredentials({ username, password })} />
              ))}
            </ul>
          )}
        </section>

        <p className="text-center text-xs text-fg-subtle">
          You&apos;re signed in as <b className="font-medium text-fg-muted">{adminName}</b> (admin).
        </p>
      </main>
    </div>
  );
}

export function AdminUsers(props: { authEnabled: boolean; adminName: string }) {
  return (
    <ToastProvider>
      <AdminUsersInner {...props} />
    </ToastProvider>
  );
}
