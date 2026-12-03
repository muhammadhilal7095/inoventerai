"use client";
import { useState } from "react";
import { Loader2, Lock, User } from "lucide-react";
import { LogoMark, Wordmark } from "@/components/Logo";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      if (res.ok) {
        window.location.href = "/";
        return;
      }
      const data = await res.json().catch(() => ({}));
      setError(data?.error?.message ?? "Sign-in failed.");
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg-subtle px-4">
      <form onSubmit={submit} className="animate-pop w-full max-w-sm rounded-3xl border border-border bg-bg-elevated p-7 shadow-float">
        <div className="mb-6 flex flex-col items-center text-center">
          <LogoMark size={56} />
          <Wordmark height={16} className="mt-5" />
          <h1 className="mt-4 text-xl font-semibold text-fg">Welcome to Inoventra AI</h1>
          <p className="mt-1 text-sm text-fg-muted">Sign in with your username and password.</p>
        </div>
        <label htmlFor="username" className="sr-only">
          Username
        </label>
        <div className="relative mb-3">
          <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
          <input
            id="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Username"
            className="h-12 w-full rounded-xl border border-border bg-bg pr-3 pl-10 text-base text-fg placeholder:text-fg-subtle focus:border-accent focus:ring-4 focus:ring-[var(--ring)] focus:outline-none"
          />
        </div>
        <label htmlFor="password" className="sr-only">
          Password
        </label>
        <div className="relative">
          <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="h-12 w-full rounded-xl border border-border bg-bg pr-3 pl-10 text-base text-fg placeholder:text-fg-subtle focus:border-accent focus:ring-4 focus:ring-[var(--ring)] focus:outline-none"
          />
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={loading || !username.trim() || !password}
          className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-50"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          Sign in
        </button>
      </form>
    </main>
  );
}
