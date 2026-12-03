"use client";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { cn } from "@/lib/utils";

type Kind = "success" | "error" | "info";
interface ToastItem {
  id: number;
  kind: Kind;
  message: string;
}

const ToastCtx = createContext<(message: string, kind?: Kind) => void>(() => {});

export function useToast() {
  return useContext(ToastCtx);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const push = useCallback((message: string, kind: Kind = "info") => {
    const id = nextId.current++;
    setItems((list) => [...list.slice(-2), { id, kind, message }]);
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), kind === "error" ? 5000 : 2200);
  }, []);

  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-3 z-[70] flex flex-col items-center gap-2 px-4 sm:top-4"
      >
        {items.map((t) => (
          <div
            key={t.id}
            role="status"
            className={cn(
              "animate-pop pointer-events-auto flex max-w-md items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-medium shadow-float",
              "border-border bg-bg-elevated text-fg",
            )}
          >
            {t.kind === "success" && <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />}
            {t.kind === "error" && <AlertCircle className="h-4 w-4 shrink-0 text-danger" />}
            {t.kind === "info" && <Info className="h-4 w-4 shrink-0 text-accent" />}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
