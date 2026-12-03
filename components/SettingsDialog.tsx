"use client";
import { useEffect, useState } from "react";
import {
  Bot,
  CheckCircle2,
  Download,
  Loader2,
  Monitor,
  Moon,
  Palette,
  PlugZap,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  XCircle,
  MessagesSquare,
} from "lucide-react";
import type { HealthInfo, Settings, ThemePreference } from "@/lib/types";
import { DEFAULT_SETTINGS } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { Modal } from "./Modal";
import { ApiConnectionCard } from "./ApiConnectionCard";

export type SettingsTab = "ai" | "api" | "appearance" | "chat";

interface Props {
  open: boolean;
  onClose: () => void;
  tab: SettingsTab;
  onTabChange: (t: SettingsTab) => void;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  health: HealthInfo | null;
  healthError: string | null;
  models: string[];
  modelsError: string | null;
  conversationCount: number;
  messageCount: number;
  onClearAll: () => void;
  onExport: () => void;
  /** Called after the admin changes the API key or default model. */
  onServerChange?: () => void;
}

const TABS: { id: SettingsTab; label: string; icon: typeof Bot }[] = [
  { id: "ai", label: "AI", icon: Bot },
  { id: "api", label: "API", icon: PlugZap },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "chat", label: "Chat", icon: MessagesSquare },
];

function Field({ label, hint, children, htmlFor }: { label: string; hint?: React.ReactNode; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-2">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-fg">
        {label}
      </label>
      {children}
      {hint && <p className="text-xs leading-relaxed text-fg-subtle">{hint}</p>}
    </div>
  );
}

function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-medium text-fg">{label}</span>
        {description && <span className="mt-0.5 block text-xs leading-relaxed text-fg-subtle">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn("relative mt-0.5 inline-flex h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-accent" : "bg-border-strong")}
      >
        <span className={cn("absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform", checked && "translate-x-5")} />
      </button>
    </label>
  );
}

const inputCls =
  "w-full rounded-xl border border-border bg-bg px-3.5 text-base text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-4 focus:ring-[var(--ring)] sm:text-sm";

function ApiTab({ health, models, modelsError, onServerChange }: Pick<Props, "health" | "models" | "modelsError"> & { onServerChange?: () => void }) {
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-border p-4">
        <h3 className="mb-3 text-sm font-medium text-fg">API connection</h3>
        <ApiConnectionCard compact onChange={onServerChange} />
      </div>

      <div>
        <h3 className="mb-2 text-sm font-medium text-fg">Model availability</h3>
        {modelsError ? (
          <p className="text-sm text-danger">{modelsError}</p>
        ) : models.length === 0 ? (
          <p className="text-sm text-fg-subtle">{health?.configured ? "Loading models…" : "Connect an API key to see models."}</p>
        ) : (
          <>
            <p className="mb-2 text-xs text-fg-subtle">
              {health?.allowedModels.length ? "Models enabled by the server allow-list:" : "Chat models available to your API key:"}
            </p>
            <div className="thin-scroll flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {models.map((m) => (
                <span key={m} className="rounded-full border border-border bg-bg-subtle px-2.5 py-1 font-mono text-xs text-fg-muted">
                  {m}
                </span>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="rounded-2xl bg-bg-subtle p-4">
        <h3 className="mb-2 flex items-center gap-2 text-sm font-medium text-fg">
          <ShieldCheck className="h-4 w-4 text-success" /> How your key is protected
        </h3>
        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-fg-muted">
          <li>The key is stored only on the server and is never sent back to any browser. Only a masked form is shown.</li>
          <li>Users can&apos;t see or change it. Only the admin can.</li>
          <li>A key saved here overrides OPENAI_API_KEY in .env.local. Remove it to fall back to the file.</li>
          <li>Access protection: {health?.authEnabled ? "on (sign-in required)." : "off. Set ADMIN_PASSWORD before sharing the portal."}</li>
        </ul>
      </div>
    </div>
  );
}

export function SettingsDialog(props: Props) {
  const { settings, onChange, tab } = props;
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => {
    if (!props.open) setConfirmClear(false);
  }, [props.open]);

  const modelOptions = props.models.length ? props.models : props.health ? [props.health.defaultModel] : [];
  const reasoning = /^(o\d|gpt-([5-9]|\d{2}))/i.test(settings.model || props.health?.defaultModel || "") && !/chat-latest/.test(settings.model);

  return (
    <Modal open={props.open} onClose={props.onClose} title="Settings" sheet className="sm:max-w-2xl">
      <div className="flex h-full flex-col sm:flex-row">
        <div className="border-b border-border sm:w-44 sm:shrink-0 sm:border-r sm:border-b-0">
          <div className="thin-scroll flex gap-1 overflow-x-auto p-2 sm:flex-col sm:p-3" role="tablist" aria-label="Settings sections">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => props.onTabChange(id)}
                className={cn(
                  "flex h-10 shrink-0 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors",
                  tab === id ? "bg-bg-muted text-fg" : "text-fg-muted hover:bg-bg-muted/60 hover:text-fg",
                )}
              >
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-w-0 flex-1 p-5 sm:min-h-[460px]" role="tabpanel">
          {tab === "ai" && (
            <div className="space-y-6">
              <Field
                label="Model"
                htmlFor="model"
                hint={
                  props.health?.allowedModels.length
                    ? "Only models enabled by the server administrator are listed."
                    : "Models are loaded from your OpenAI account."
                }
              >
                <select
                  id="model"
                  value={settings.model}
                  onChange={(e) => onChange({ model: e.target.value })}
                  className={cn(inputCls, "h-11 appearance-none bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-10")}
                  style={{
                    backgroundImage:
                      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%238a8a99' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
                  }}
                >
                  <option value="">Server default{props.health ? ` (${props.health.defaultModel})` : ""}</option>
                  {modelOptions.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  {settings.model && !modelOptions.includes(settings.model) && <option value={settings.model}>{settings.model}</option>}
                </select>
              </Field>

              <Field
                label="Default system instructions"
                htmlFor="system"
                hint="Tells the AI how to behave in every chat, e.g. tone, language or role. Leave empty for the built-in default."
              >
                <textarea
                  id="system"
                  rows={4}
                  maxLength={8000}
                  value={settings.systemPrompt}
                  onChange={(e) => onChange({ systemPrompt: e.target.value })}
                  placeholder="e.g. You are a friendly expert. Keep answers concise and use simple language."
                  className={cn(inputCls, "thin-scroll resize-y py-2.5 leading-relaxed")}
                />
              </Field>

              <div className="space-y-3">
                <Toggle
                  checked={settings.useTemperature}
                  onChange={(v) => onChange({ useTemperature: v })}
                  label="Custom temperature"
                  description={
                    reasoning
                      ? "The selected model is a reasoning model and ignores temperature. This applies to models that support it."
                      : "Lower is more focused and predictable; higher is more creative."
                  }
                />
                {settings.useTemperature && (
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.1}
                      value={settings.temperature}
                      onChange={(e) => onChange({ temperature: Number(e.target.value) })}
                      aria-label="Temperature"
                      className="h-2 flex-1 accent-[var(--accent)]"
                    />
                    <span className="w-10 text-right font-mono text-sm text-fg tabular-nums">{settings.temperature.toFixed(1)}</span>
                  </div>
                )}
              </div>

              <Field label="Maximum output tokens" htmlFor="maxtok" hint="Limits response length. 0 lets the model decide. Reasoning models also count their thinking toward this limit.">
                <input
                  id="maxtok"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={128000}
                  step={256}
                  value={settings.maxOutputTokens}
                  onChange={(e) => {
                    const n = Math.max(0, Math.min(128000, Math.floor(Number(e.target.value) || 0)));
                    onChange({ maxOutputTokens: n });
                  }}
                  className={cn(inputCls, "h-11")}
                />
              </Field>

              <Toggle
                checked={settings.stream}
                onChange={(v) => onChange({ stream: v })}
                label="Stream responses"
                description="Show the answer word by word as it's generated. Turn off to receive the full answer at once."
              />
            </div>
          )}

          {tab === "api" && (
            <ApiTab health={props.health} models={props.models} modelsError={props.modelsError} onServerChange={props.onServerChange} />
          )}

          {tab === "appearance" && (
            <div className="space-y-3">
              <h3 className="text-sm font-medium text-fg">Theme</h3>
              <div className="grid grid-cols-3 gap-2.5">
                {(
                  [
                    { v: "light", label: "Light", icon: Sun },
                    { v: "dark", label: "Dark", icon: Moon },
                    { v: "system", label: "System", icon: Monitor },
                  ] as { v: ThemePreference; label: string; icon: typeof Sun }[]
                ).map(({ v, label, icon: Icon }) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={settings.theme === v}
                    onClick={() => onChange({ theme: v })}
                    className={cn(
                      "flex flex-col items-center gap-2 rounded-2xl border-2 p-4 text-sm font-medium transition-colors",
                      settings.theme === v ? "border-accent bg-accent-soft text-fg" : "border-border text-fg-muted hover:border-border-strong",
                    )}
                  >
                    <Icon className="h-5 w-5" />
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-fg-subtle">System follows your device&apos;s light/dark setting.</p>
            </div>
          )}

          {tab === "chat" && (
            <div className="space-y-6">
              <Toggle
                checked={settings.enterToSend}
                onChange={(v) => onChange({ enterToSend: v })}
                label="Press Enter to send"
                description="When off, use Ctrl/⌘ + Enter to send. On phones, Enter always adds a new line; tap the send button."
              />

              <div className="rounded-2xl border border-border p-4">
                <h3 className="text-sm font-medium text-fg">Chat history</h3>
                <p className="mt-1 text-xs leading-relaxed text-fg-subtle">
                  {props.conversationCount} conversation{props.conversationCount === 1 ? "" : "s"} · {props.messageCount} message
                  {props.messageCount === 1 ? "" : "s"}, saved privately in this browser.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={props.onExport}
                    disabled={props.conversationCount === 0}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-border px-3.5 text-sm font-medium text-fg hover:bg-bg-muted disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" /> Export as JSON
                  </button>
                  {confirmClear ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          props.onClearAll();
                          setConfirmClear(false);
                        }}
                        className="inline-flex h-10 items-center gap-2 rounded-xl bg-danger px-3.5 text-sm font-medium text-white"
                      >
                        <Trash2 className="h-4 w-4" /> Yes, delete all
                      </button>
                      <button type="button" onClick={() => setConfirmClear(false)} className="h-10 rounded-xl px-3 text-sm font-medium text-fg-muted hover:bg-bg-muted">
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      disabled={props.conversationCount === 0}
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-danger/40 px-3.5 text-sm font-medium text-danger hover:bg-danger-soft disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" /> Clear all conversations
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onChange({ ...DEFAULT_SETTINGS, theme: settings.theme })}
                className="inline-flex h-10 items-center gap-2 rounded-xl px-1 text-sm font-medium text-fg-muted hover:text-fg"
              >
                <RotateCcw className="h-4 w-4" /> Reset AI & chat settings to defaults
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
