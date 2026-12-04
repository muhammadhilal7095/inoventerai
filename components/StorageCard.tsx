"use client";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, HardDrive, Loader2, RefreshCw, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface StorageStatus {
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
              <p className="font-medium text-fg">{ok ? "Saving works" : "The server can't save data"}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                {ok ? "Users, the API key, settings and token usage are saved in:" : status.error}
              </p>
              <code className="mt-1 block font-mono text-xs break-all text-fg">{status.dir}</code>
              <p className="mt-1 text-xs text-fg-subtle">
                {status.fromEnv ? "Set by DATA_DIR." : "Default folder (DATA_DIR is not set)."}
                {status.files.length > 0 && ` Files: ${status.files.map((f) => f.name).join(", ")}.`}
              </p>
            </div>
          </div>
          {!ok && (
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
          {ok && !status.fromEnv && (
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
