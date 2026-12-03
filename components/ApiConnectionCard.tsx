"use client";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Eye, EyeOff, KeyRound, Loader2, PlugZap, Trash2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface ApiConfig {
  keySource: "admin" | "env" | "none";
  maskedKey: string;
  envKeyPresent: boolean;
  defaultModel: string;
  envDefaultModel: string;
  allowedModels: string[];
}

const inputCls =
  "h-11 w-full rounded-xl border border-border bg-bg px-3.5 text-base text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-4 focus:ring-[var(--ring)] sm:text-sm";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" }, cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.location.href = "/login";
  if (!res.ok) throw new Error(data?.error?.message ?? `Request failed (${res.status}).`);
  return data as T;
}

/**
 * Admin control for the OpenAI connection: set / replace / remove the API key,
 * pick the default model (used by all users) and run a live test.
 */
export function ApiConnectionCard({ onChange, compact }: { onChange?: () => void; compact?: boolean }) {
  const [cfg, setCfg] = useState<ApiConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [keyMsg, setKeyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [modelSaving, setModelSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadModels = useCallback(async () => {
    try {
      const data = await call<{ models: string[] }>("/api/models");
      setModels(data.models ?? []);
    } catch {
      setModels([]);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await call<ApiConfig>("/api/admin/api-config");
      setCfg(data);
      setLoadError(null);
      if (data.keySource !== "none") loadModels();
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't load API settings.");
    }
  }, [loadModels]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveKey(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setKeyMsg(null);
    try {
      const data = await call<ApiConfig>("/api/admin/api-config", { method: "PUT", body: JSON.stringify({ apiKey: keyInput.trim() }) });
      setCfg(data);
      setKeyInput("");
      setEditing(false);
      setShowKey(false);
      setKeyMsg({ ok: true, text: "API key verified and saved. The portal is ready to use." });
      setTestMsg(null);
      loadModels();
      onChange?.();
    } catch (err) {
      setKeyMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't save the key." });
    } finally {
      setSaving(false);
    }
  }

  async function removeKey() {
    setSaving(true);
    try {
      const data = await call<ApiConfig>("/api/admin/api-config", { method: "DELETE" });
      setCfg(data);
      setConfirmRemove(false);
      setKeyMsg({
        ok: true,
        text: data.keySource === "env" ? "Saved key removed. Now using the key from .env.local." : "API key removed. The AI won't work until you add one.",
      });
      setTestMsg(null);
      if (data.keySource === "none") setModels([]);
      else loadModels();
      onChange?.();
    } catch (err) {
      setKeyMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't remove the key." });
    } finally {
      setSaving(false);
    }
  }

  async function saveModel(model: string) {
    setModelSaving(true);
    try {
      const data = await call<ApiConfig>("/api/admin/api-config", { method: "PUT", body: JSON.stringify({ defaultModel: model }) });
      setCfg(data);
      onChange?.();
    } catch (err) {
      setTestMsg({ ok: false, text: err instanceof Error ? err.message : "Couldn't save the model." });
    } finally {
      setModelSaving(false);
    }
  }

  async function runTest() {
    setTesting(true);
    setTestMsg(null);
    try {
      const data = await call<{ model: string; latencyMs: number; reply: string }>("/api/health", { method: "POST", body: "{}" });
      const t = data.latencyMs < 1000 ? `${data.latencyMs} ms` : `${(data.latencyMs / 1000).toFixed(1)}s`;
      setTestMsg({ ok: true, text: `Connected. ${data.model} replied in ${t}: "${data.reply.slice(0, 80)}"` });
    } catch (err) {
      setTestMsg({ ok: false, text: err instanceof Error ? err.message : "Test failed." });
    } finally {
      setTesting(false);
    }
  }

  if (loadError) return <p className="text-sm text-danger">{loadError}</p>;
  if (!cfg) {
    return (
      <div className="flex justify-center py-6">
        <Loader2 className="h-5 w-5 animate-spin text-fg-subtle" />
      </div>
    );
  }

  const connected = cfg.keySource !== "none";
  const showForm = editing || !connected;
  const modelOptions = Array.from(new Set([cfg.defaultModel, ...models]));

  return (
    <div className="space-y-5">
      {/* Status */}
      <div className={cn("flex items-start gap-3 rounded-xl p-3.5", connected ? "bg-accent-soft" : "bg-danger-soft")}>
        {connected ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-fg">{connected ? "API key connected" : "No API key connected"}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
            {connected ? (
              <>
                <code className="font-mono">{cfg.maskedKey}</code> ·{" "}
                {cfg.keySource === "admin" ? "saved in the admin portal" : "from the .env.local file"}
              </>
            ) : (
              "Add your OpenAI API key below so you and your users can get AI answers."
            )}
          </p>
        </div>
      </div>

      {/* Key form */}
      {showForm ? (
        <form onSubmit={saveKey} className="space-y-2">
          <label htmlFor="api-key" className="block text-sm font-medium text-fg">
            {connected ? "New OpenAI API key" : "OpenAI API key"}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <KeyRound className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
              <input
                id="api-key"
                type={showKey ? "text" : "password"}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="sk-..."
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="none"
                className={cn(inputCls, "pr-11 pl-10 font-mono")}
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? "Hide key" : "Show key"}
                className="absolute top-1/2 right-1 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-muted hover:text-fg"
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving || keyInput.trim().length < 20}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-50 sm:flex-none"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {saving ? "Verifying…" : "Save & verify"}
              </button>
              {connected && (
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setKeyInput("");
                  }}
                  className="h-11 rounded-xl px-3 text-sm font-medium text-fg-muted hover:bg-bg-muted hover:text-fg"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
          <p className="text-xs leading-relaxed text-fg-subtle">
            Get a key at{" "}
            <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-accent hover:underline">
              platform.openai.com/api-keys <ExternalLink className="h-3 w-3" />
            </a>
            . It&apos;s checked with OpenAI, then stored only on the server and never shown again.
          </p>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setEditing(true);
              setKeyMsg(null);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border px-3.5 text-sm font-medium text-fg hover:bg-bg-muted"
          >
            <KeyRound className="h-4 w-4" /> Change API key
          </button>
          <button
            type="button"
            onClick={runTest}
            disabled={testing}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-3.5 text-sm font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-50"
          >
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}
            {testing ? "Testing…" : "Test connection"}
          </button>
          {cfg.keySource === "admin" &&
            (confirmRemove ? (
              <span className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={removeKey}
                  disabled={saving}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-danger px-3.5 text-sm font-medium text-white disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />} Yes, remove
                </button>
                <button type="button" onClick={() => setConfirmRemove(false)} className="h-10 rounded-xl px-3 text-sm font-medium text-fg-muted hover:bg-bg-muted">
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmRemove(true)}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-danger/40 px-3.5 text-sm font-medium text-danger hover:bg-danger-soft"
              >
                <Trash2 className="h-4 w-4" /> Remove key
              </button>
            ))}
        </div>
      )}

      {keyMsg && (
        <p role="status" className={cn("rounded-lg px-3 py-2 text-sm", keyMsg.ok ? "bg-accent-soft text-fg" : "bg-danger-soft text-fg")}>
          {keyMsg.ok ? "✓ " : "✕ "}
          {keyMsg.text}
        </p>
      )}
      {testMsg && (
        <p role="status" className={cn("rounded-lg px-3 py-2 text-sm [overflow-wrap:anywhere]", testMsg.ok ? "bg-accent-soft text-fg" : "bg-danger-soft text-fg")}>
          {testMsg.ok ? "✓ " : "✕ "}
          {testMsg.text}
        </p>
      )}

      {/* Default model */}
      {connected && (
        <div className="space-y-2">
          <label htmlFor="default-model" className="flex items-center gap-2 text-sm font-medium text-fg">
            Default model {modelSaving && <Loader2 className="h-3.5 w-3.5 animate-spin text-fg-subtle" />}
          </label>
          <select
            id="default-model"
            value={cfg.defaultModel}
            disabled={modelSaving}
            onChange={(e) => saveModel(e.target.value)}
            className={cn(inputCls, "appearance-none bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-10")}
            style={{
              backgroundImage:
                "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%238a8a99' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
            }}
          >
            {modelOptions.map((m) => (
              <option key={m} value={m}>
                {m}
                {m === cfg.envDefaultModel ? " (from .env)" : ""}
              </option>
            ))}
          </select>
          {!compact && (
            <p className="text-xs leading-relaxed text-fg-subtle">
              All users get answers from this model. You can still pick a different one for yourself in Settings → AI.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
