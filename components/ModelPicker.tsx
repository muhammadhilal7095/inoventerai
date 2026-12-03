"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, RefreshCw, Search, Settings2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** Short, plain-language hint for well-known model families. */
export function describeModel(id: string): string {
  const m = id.toLowerCase();
  if (/-pro\b|-pro-/.test(m)) return "Deepest reasoning · slower, higher cost";
  if (/nano/.test(m)) return "Fastest · lowest cost";
  if (/mini/.test(m)) return "Fast · affordable for everyday tasks";
  if (/codex/.test(m)) return "Tuned for coding tasks";
  if (/chat-latest/.test(m)) return "Latest conversational model";
  if (/^o\d/.test(m)) return "Reasoning model · good for hard problems";
  if (/^gpt-6/.test(m)) return "Newest generation · top quality";
  if (/^gpt-5/.test(m)) return "Smart all-rounder · best quality";
  if (/^gpt-4o/.test(m)) return "Fast multimodal model";
  if (/^gpt-4/.test(m)) return "Previous generation";
  return "";
}

interface Props {
  /** "" means "use the server default". */
  value: string;
  defaultModel: string;
  models: string[];
  error: string | null;
  onChange: (model: string) => void;
  onRetry: () => void;
  onMoreSettings: () => void;
  align?: "left" | "center";
}

export function ModelPicker({ value, defaultModel, models, error, onChange, onRetry, onMoreSettings, align = "left" }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const current = value || defaultModel;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    document.addEventListener("keydown", onKey, true);
    if (models.length > 8) setTimeout(() => searchRef.current?.focus(), 30);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, models.length]);

  const list = useMemo(() => {
    const all = Array.from(new Set([defaultModel, ...models, ...(value ? [value] : [])])).filter(Boolean);
    const q = query.trim().toLowerCase();
    return q ? all.filter((m) => m.toLowerCase().includes(q)) : all;
  }, [models, defaultModel, value, query]);

  function pick(model: string) {
    onChange(model === defaultModel ? "" : model);
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Model: ${current}. Change model`}
        className="inline-flex h-10 max-w-[60vw] items-center gap-1 rounded-xl px-3 text-[17px] font-medium text-fg hover:bg-bg-muted sm:max-w-none"
      >
        <span className="truncate">{current || "Choose model"}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 text-fg-subtle transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div
          className={cn(
            "animate-pop absolute top-full z-40 mt-1.5 w-[min(340px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-border bg-bg-elevated shadow-float",
            align === "center" ? "left-1/2 -translate-x-1/2" : "left-0",
          )}
        >
          <div className="border-b border-border px-4 pt-3 pb-2.5">
            <p className="text-sm font-medium text-fg">Choose a model</p>
            <p className="text-xs text-fg-subtle">Applies to your next messages.</p>
          </div>

          {models.length > 8 && (
            <div className="border-b border-border p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && list[0]) pick(list[0]);
                  }}
                  placeholder="Search models"
                  aria-label="Search models"
                  className="h-9 w-full rounded-lg bg-bg-muted pr-3 pl-9 text-base text-fg placeholder:text-fg-subtle focus:outline-none sm:text-sm"
                />
              </div>
            </div>
          )}

          <div role="listbox" aria-label="Models" className="thin-scroll max-h-[min(55vh,380px)] overflow-y-auto p-1.5">
            {error && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-xs text-fg">
                <span>{error}</span>
                <button type="button" onClick={onRetry} className="inline-flex shrink-0 items-center gap-1 font-medium text-accent">
                  <RefreshCw className="h-3.5 w-3.5" /> Retry
                </button>
              </div>
            )}
            {!error && models.length === 0 && (
              <div className="flex items-center gap-2 px-3 py-2.5 text-sm text-fg-subtle">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading models…
              </div>
            )}
            {list.map((m) => {
              const selected = m === current;
              const desc = describeModel(m);
              return (
                <button
                  key={m}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => pick(m)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-bg-muted",
                    selected && "bg-bg-muted/60",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-fg">{m}</span>
                      {m === defaultModel && (
                        <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-accent uppercase">
                          Default
                        </span>
                      )}
                    </span>
                    {desc && <span className="block truncate text-xs text-fg-subtle">{desc}</span>}
                  </span>
                  {selected && <Check className="h-4 w-4 shrink-0 text-accent" />}
                </button>
              );
            })}
            {query && list.length === 0 && <p className="px-3 py-3 text-sm text-fg-subtle">No models match “{query}”.</p>}
          </div>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onMoreSettings();
            }}
            className="flex w-full items-center gap-2 border-t border-border px-4 py-3 text-sm text-fg-muted hover:bg-bg-muted hover:text-fg"
          >
            <Settings2 className="h-4 w-4" /> More AI settings
          </button>
        </div>
      )}
    </div>
  );
}
