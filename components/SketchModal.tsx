"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Eraser, Loader2, Paperclip, Trash2, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Modal } from "./Modal";

const COLORS = ["#111111", "#2b4bb4", "#dc2626", "#16a34a", "#f59e0b", "#9333ea", "#ec4899", "#0ea5e9"];
const SIZES = [3, 6, 12];
const W = 1200;
const H = 900;

/** A simple drawing pad. The result is attached to the next message as a PNG image. */
export function SketchModal({ open, onClose, onAttach }: { open: boolean; onClose: () => void; onAttach: (png: Blob) => Promise<void> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const history = useRef<ImageData[]>([]);
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const [eraser, setEraser] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const ctx = () => canvasRef.current?.getContext("2d") ?? null;

  const reset = useCallback(() => {
    const c = ctx();
    if (!c) return;
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, W, H);
    history.current = [];
    setDirty(false);
  }, []);

  useEffect(() => {
    if (open) requestAnimationFrame(reset);
  }, [open, reset]);

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  }

  function start(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = ctx();
    if (!c) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    history.current.push(c.getImageData(0, 0, W, H));
    if (history.current.length > 30) history.current.shift();
    drawing.current = true;
    last.current = point(e);
    draw(e);
  }

  function draw(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const c = ctx();
    if (!c || !last.current) return;
    const p = point(e);
    const pressure = e.pointerType === "pen" && e.pressure > 0 ? 0.5 + e.pressure : 1;
    c.strokeStyle = eraser ? "#ffffff" : color;
    c.lineWidth = (eraser ? size * 3 : size) * pressure * 2;
    c.lineCap = "round";
    c.lineJoin = "round";
    c.beginPath();
    c.moveTo(last.current.x, last.current.y);
    c.lineTo(p.x, p.y);
    c.stroke();
    last.current = p;
    if (!dirty) setDirty(true);
  }

  function end() {
    drawing.current = false;
    last.current = null;
  }

  function undo() {
    const c = ctx();
    const prev = history.current.pop();
    if (c && prev) c.putImageData(prev, 0, 0);
    if (!history.current.length) setDirty(false);
  }

  async function attach() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setSaving(true);
    try {
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
      if (blob) {
        await onAttach(blob);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Sketch" className="sm:max-w-3xl">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Color">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={!eraser && color === c}
                aria-label={`Color ${c}`}
                onClick={() => {
                  setColor(c);
                  setEraser(false);
                }}
                className={cn("h-8 w-8 rounded-full border-2 transition-transform", !eraser && color === c ? "scale-110 border-accent" : "border-border")}
                style={{ background: c }}
              />
            ))}
          </div>
          <div className="mx-1 h-6 w-px bg-border" />
          <div className="flex gap-1" role="radiogroup" aria-label="Brush size">
            {SIZES.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={size === s}
                aria-label={`Brush size ${s}`}
                onClick={() => setSize(s)}
                className={cn("flex h-8 w-8 items-center justify-center rounded-lg border", size === s ? "border-accent bg-accent-soft" : "border-border hover:bg-bg-muted")}
              >
                <span className="rounded-full bg-fg" style={{ width: s + 2, height: s + 2 }} />
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={eraser}
            onClick={() => setEraser((v) => !v)}
            className={cn("inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium", eraser ? "border-accent bg-accent-soft text-accent" : "border-border text-fg-muted hover:bg-bg-muted")}
          >
            <Eraser className="h-3.5 w-3.5" /> Eraser
          </button>
          <div className="ml-auto flex gap-1">
            <button type="button" onClick={undo} disabled={!dirty} aria-label="Undo" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-muted disabled:opacity-40">
              <Undo2 className="h-4 w-4" />
            </button>
            <button type="button" onClick={reset} disabled={!dirty} aria-label="Clear drawing" className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-fg-muted hover:bg-bg-muted disabled:opacity-40">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          onPointerDown={start}
          onPointerMove={draw}
          onPointerUp={end}
          onPointerCancel={end}
          onPointerLeave={end}
          aria-label="Drawing area"
          className="block aspect-[4/3] w-full cursor-crosshair touch-none rounded-xl border border-border bg-white"
        />
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-fg-subtle">Draw with your mouse, finger or pen. The sketch is attached to your next message.</p>
          <button
            type="button"
            onClick={attach}
            disabled={!dirty || saving}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />} Attach sketch
          </button>
        </div>
      </div>
    </Modal>
  );
}
