"use client";
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  className?: string;
  /** Full-screen sheet on phones (used for settings). */
  sheet?: boolean;
}

export function Modal({ open, onClose, title, children, className, sheet }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    lastFocus.current = document.activeElement as HTMLElement;
    const panel = panelRef.current;
    const first = panel?.querySelector<HTMLElement>("[data-autofocus], input, textarea, select, button:not([data-close])");
    (first ?? panel)?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
      if (e.key === "Tab" && panel) {
        const items = panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])',
        );
        if (!items.length) return;
        const firstEl = items[0];
        const lastEl = items[items.length - 1];
        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      lastFocus.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="presentation">
      <div className="animate-fade absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          "animate-pop relative flex w-full flex-col overflow-hidden border border-border bg-bg-elevated shadow-float outline-none",
          sheet
            ? "h-[var(--app-height,100dvh)] sm:h-auto sm:max-h-[min(720px,90dvh)] sm:rounded-2xl"
            : "max-h-[90dvh] rounded-t-2xl sm:rounded-2xl",
          "sm:max-w-lg",
          className,
        )}
      >
        <div className="safe-top flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold text-fg">{title}</h2>
          <button
            type="button"
            data-close
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 inline-flex h-10 w-10 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-muted hover:text-fg"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="thin-scroll safe-bottom min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
