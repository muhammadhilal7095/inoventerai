"use client";
import { useEffect, useState } from "react";
import { Check, ImageOff, Loader2 } from "lucide-react";
import type { Attachment } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Modal } from "./Modal";

interface Item {
  id: string;
  source: "upload" | "generated";
  url: string;
  name: string;
  createdAt: number;
}

/** Pick earlier images (generated or uploaded) to attach again. */
export function LibraryModal({
  open,
  onClose,
  onPick,
  maxPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (items: Attachment[]) => void;
  maxPick: number;
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setSelected([]);
    setItems(null);
    fetch("/api/library", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d?.error?.message ?? "Couldn't load your library.");
        setItems(d.items ?? []);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load your library."));
  }, [open]);

  function toggle(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length < maxPick ? [...s, id] : s));
  }

  return (
    <Modal open={open} onClose={onClose} title="Your library" className="sm:max-w-2xl">
      <div className="p-4">
        {error ? (
          <p className="py-10 text-center text-sm text-danger">{error}</p>
        ) : !items ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-fg-subtle" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-fg-subtle">
            <ImageOff className="h-8 w-8" />
            No images yet. Images you create or upload will appear here.
          </div>
        ) : (
          <div className="thin-scroll grid max-h-[55dvh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
            {items.map((it) => {
              const on = selected.includes(it.id);
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => toggle(it.id)}
                  aria-pressed={on}
                  title={it.name}
                  className={cn("group relative aspect-square overflow-hidden rounded-xl border-2 bg-bg-subtle", on ? "border-accent" : "border-transparent hover:border-border-strong")}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={it.url} alt={it.name} loading="lazy" className="h-full w-full object-cover" />
                  <span className="absolute top-1.5 left-1.5 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white">
                    {it.source === "generated" ? "Created" : "Uploaded"}
                  </span>
                  {on && (
                    <span className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-accent-fg">
                      <Check className="h-4 w-4" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        <div className="mt-4 flex items-center justify-between gap-2">
          <p className="text-xs text-fg-subtle">{selected.length ? `${selected.length} selected` : `Select up to ${maxPick}`}</p>
          <button
            type="button"
            disabled={!selected.length}
            onClick={() => {
              const picked = (items ?? []).filter((i) => selected.includes(i.id));
              onPick(picked.map((i) => ({ id: i.id, source: i.source, kind: "image", name: i.source === "generated" ? "Created image" : i.name, url: i.url })));
              onClose();
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-50"
          >
            Attach
          </button>
        </div>
      </div>
    </Modal>
  );
}
