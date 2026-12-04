"use client";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, HardDrive, Loader2, RefreshCw, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface StorageStatus {
  mode: "database" | "files";
  users?: number;
  fileCount?: number;
  bytes?: number;
  dir: string;
  fromEnv: boolean;
  writable: boolean;
  files: { name: string; bytes: number }[];
  error?: string;
}

/** Shows where users, settings and usage are saved, and whether the server can write there. */
export function StorageCard() {
  const [status, setStatus] = useState<StorageStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/storage", { cache: "no-store" });
      if (res.status === 401) window.location.href = "/login";
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Couldn't check storage.");
      setStatus(data);
      setFailed(null);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : "Couldn't check storage.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const ok = status?.writable;
  const db = status?.mode === "database";
  const mb = (b = 0) => (b < 1024 * 1024 ? `${Math.round(b / 1024)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
  return (
    <section className={cn("rounded-2xl border bg-bg p-4 sm:p-5", status && !ok ? "border-danger/50" : "border-border")}>
      <div className="flex items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 font-medium text-fg">
          <HardDrive className="h-4 w-4 text-accent" /> Data storage
        </h2>
        <button
          type="button"
          onClick={load}
          aria-label="Check storage again"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-muted hover:text-fg"
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
        </button>
      </div>

      {failed ? (
        <p className="mt-3 text-sm text-danger">{failed}</p>
      ) : !status ? (
        <div className="flex justify-center py-4">
          <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <div className={cn("flex items-start gap-3 rounded-xl p-3.5", ok ? "bg-accent-soft" : "bg-danger-soft")}>
            {ok ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />}
            <div className="min-w-0 text-sm">
              <p className="font-medium text-fg">
                {db ? (ok ? `Database connected (${status.dir.replace(" (DATABASE_URL)", "")})` : "Can't reach the database") : ok ? "Saving works" : "The server can't save data"}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                {db
                  ? ok
                    ? `Users, logins, the API key, token usage, images and uploads are stored in ${status.dir.replace(" (DATABASE_URL)", "")}, so redeploys never erase them.`
                    : status.error
                  : ok
                    ? "Users, the API key, settings and token usage are saved in:"
                    : status.error}
              </p>
              {db ? (
                ok && (
                  <p className="mt-1 text-xs text-fg-subtle">
                    {status.users} user{status.users === 1 ? "" : "s"} · {status.fileCount} image/file{status.fileCount === 1 ? "" : "s"} ({mb(status.bytes)})
                  </p>
                )
              ) : (
                <>
                  <code className="mt-1 block font-mono text-xs break-all text-fg">{status.dir}</code>
                  <p className="mt-1 text-xs text-fg-subtle">
                    {status.fromEnv ? "Set by DATA_DIR." : "Default folder (DATA_DIR is not set)."}
                    {status.files.length > 0 && ` Files: ${status.files.map((f) => f.name).join(", ")}.`}
                  </p>
                </>
              )}
            </div>
          </div>
          {db && !ok && (
            <div className="rounded-xl bg-bg-subtle p-3.5 text-xs leading-relaxed text-fg-muted">
              <p className="font-medium text-fg">How to fix</p>
              <ol className="mt-1 list-decimal space-y-1 pl-4">
                <li>Copy the connection string again from your database provider (Supabase: Project Settings → Database → Connection string → URI).</li>
                <li>Make sure the password in it is correct, then paste it into DATABASE_URL in your hosting panel and redeploy.</li>
              </ol>
            </div>
          )}
          {!db && !ok && (
            <div className="rounded-xl bg-bg-subtle p-3.5 text-xs leading-relaxed text-fg-muted">
              <p className="font-medium text-fg">How to fix</p>
              <ol className="mt-1 list-decimal space-y-1 pl-4">
                <li>In your hosting panel, open the app&apos;s Environment Variables.</li>
                <li>
                  Set <code className="font-mono">DATA_DIR</code> to a folder the app can write to, ideally outside the app folder so it survives
                  redeploys (your host&apos;s File Manager shows the full path, e.g. under your home folder).
                </li>
                <li>Redeploy, then press refresh here. It should say &quot;Saving works&quot;.</li>
              </ol>
            </div>
          )}
          {!db && ok && (
            <p className="rounded-xl border border-amber-400/40 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <b>Data is saved in files.</b> Many hosts erase the app folder on every redeploy, which deletes users and usage. Add a free
              PostgreSQL database (e.g. Supabase) and set <code className="font-mono">DATABASE_URL</code> to keep everything safe.
            </p>
          )}
          {!db && ok && !status.fromEnv && (
            <p className="text-xs leading-relaxed text-fg-subtle">
              Tip: on some hosts the app folder is replaced on every redeploy, which would erase users and usage. To be safe, set DATA_DIR to a
              folder outside the app folder.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
