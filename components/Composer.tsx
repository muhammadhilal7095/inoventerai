"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import {
  ArrowUp,
  Brain,
  ExternalLink,
  FileText,
  Globe,
  ImagePlus,
  Library,
  Loader2,
  Paperclip,
  PenLine,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  Square,
  SquareIcon,
  Telescope,
  X,
} from "lucide-react";
import type { Attachment, ImageSize, ToolOptions } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ACCEPT_FILES, MAX_ATTACHMENTS, uploadFile, UploadError } from "@/lib/upload";
import { useToast } from "./Toast";
import { SketchModal } from "./SketchModal";
import { LibraryModal } from "./LibraryModal";

export const MAX_PROMPT_CHARS = 100_000;

/** Composer tools. Lives in the parent so it survives the composer moving (empty state → chat). */
export interface ComposerMode {
  image: boolean;
  imageSize: ImageSize;
  webSearch: boolean;
  thinking: boolean;
  deepResearch: boolean;
}
export const DEFAULT_MODE: ComposerMode = { image: false, imageSize: "1024x1024", webSearch: false, thinking: false, deepResearch: false };

export interface SubmitOptions {
  /** Set when the user is in image mode. */
  image?: { size: ImageSize };
  attachments?: Attachment[];
  tools?: ToolOptions;
}

const SHAPES: { size: ImageSize; label: string; icon: typeof SquareIcon }[] = [
  { size: "1024x1024", label: "Square", icon: SquareIcon },
  { size: "1536x1024", label: "Landscape", icon: RectangleHorizontal },
  { size: "1024x1536", label: "Portrait", icon: RectangleVertical },
];

interface Pending {
  key: string;
  name: string;
  kind: Attachment["kind"];
  preview?: string;
  status: "uploading" | "done";
  att?: Attachment;
}

interface Props {
  onSubmit: (text: string, opts: SubmitOptions) => void;
  onStop: () => void;
  busy: boolean;
  enterToSend: boolean;
  disabledReason?: string;
  /** Small disclaimer under the box (shown in an active chat). */
  showHint?: boolean;
  imagesEnabled?: boolean;
  isAdmin?: boolean;
  mode: ComposerMode;
  onModeChange: (mode: ComposerMode) => void;
}

export interface ComposerHandle {
  focus: () => void;
  setText: (text: string) => void;
}

function isTouchOnly() {
  return typeof window !== "undefined" && window.matchMedia("(hover: none) and (pointer: coarse)").matches;
}

function MenuItem({
  icon,
  label,
  hint,
  onClick,
  active,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  hint: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={active ?? false}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors disabled:pointer-events-none disabled:opacity-40",
        active ? "bg-accent-soft" : "hover:bg-bg-muted",
      )}
    >
      <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center", active ? "text-accent" : "text-fg-muted")}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={cn("text-[15px] font-medium", active ? "text-accent" : "text-fg")}>{label}</span>
        <span className="ml-2 hidden text-sm text-fg-subtle sm:inline">{hint}</span>
        <span className="block text-xs text-fg-subtle sm:hidden">{hint}</span>
      </span>
    </button>
  );
}

export const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  { onSubmit, onStop, busy, enterToSend, disabledReason, showHint, imagesEnabled, isAdmin, mode, onModeChange },
  ref,
) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sketchOpen, setSketchOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const imageMode = Boolean(imagesEnabled && mode.image);
  const set = (patch: Partial<ComposerMode>) => onModeChange({ ...mode, ...patch });

  useImperativeHandle(ref, () => ({
    focus: () => taRef.current?.focus(),
    setText: (t: string) => {
      setText(t);
      taRef.current?.focus();
      requestAnimationFrame(() => taRef.current?.setSelectionRange(t.length, t.length));
    },
  }));

  // Auto-grow height with content.
  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${ta.scrollHeight}px`;
  }, [text]);

  // Close the + menu on outside click / Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [menuOpen]);

  const uploading = pending.some((p) => p.status === "uploading");
  const ready = pending.filter((p) => p.status === "done" && p.att).map((p) => p.att!);
  const trimmed = text.trim();
  const tooLong = text.length > MAX_PROMPT_CHARS;
  const canSend = !busy && !uploading && (trimmed.length > 0 || (!imageMode && ready.length > 0)) && !tooLong && !disabledReason;

  async function addFiles(files: File[] | FileList, nameOverride?: string) {
    const list = Array.from(files);
    if (!list.length) return;
    if (imageMode) set({ image: false });
    const room = MAX_ATTACHMENTS - pending.length;
    if (room <= 0) {
      toast(`You can attach up to ${MAX_ATTACHMENTS} files.`, "error");
      return;
    }
    if (list.length > room) toast(`Only the first ${room} file(s) were added (max ${MAX_ATTACHMENTS}).`, "info");
    for (const file of list.slice(0, room)) {
      const key = Math.random().toString(36).slice(2);
      const isImage = file.type.startsWith("image/");
      const name = nameOverride ?? file.name ?? "file";
      setPending((p) => [
        ...p,
        {
          key,
          name,
          kind: isImage ? "image" : file.type === "application/pdf" ? "pdf" : "text",
          preview: isImage ? URL.createObjectURL(file) : undefined,
          status: "uploading",
        },
      ]);
      uploadFile(file, name)
        .then((att) => setPending((p) => p.map((x) => (x.key === key ? { ...x, status: "done", att, kind: att.kind } : x))))
        .catch((e) => {
          toast(e instanceof UploadError ? e.message : "Upload failed.", "error");
          setPending((p) => p.filter((x) => x.key !== key));
        });
    }
  }

  function removePending(key: string) {
    setPending((p) => {
      const item = p.find((x) => x.key === key);
      if (item?.preview?.startsWith("blob:")) URL.revokeObjectURL(item.preview);
      return p.filter((x) => x.key !== key);
    });
  }

  function submit() {
    if (!canSend) return;
    const tools: ToolOptions = mode.deepResearch
      ? { deepResearch: true }
      : { ...(mode.webSearch ? { webSearch: true } : {}), ...(mode.thinking ? { thinking: true } : {}) };
    onSubmit(
      trimmed,
      imageMode ? { image: { size: mode.imageSize } } : { attachments: ready.length ? ready : undefined, tools: Object.keys(tools).length ? tools : undefined },
    );
    setText("");
    pending.forEach((p) => p.preview?.startsWith("blob:") && URL.revokeObjectURL(p.preview));
    setPending([]);
    // Keep the keyboard open on desktop; on phones, blur so the answer is visible.
    if (isTouchOnly()) taRef.current?.blur();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const modifier = e.metaKey || e.ctrlKey;
    if (modifier) {
      e.preventDefault();
      submit();
      return;
    }
    // Enter sends; Shift+Enter inserts a newline. On touch keyboards Enter inserts a newline.
    if (enterToSend && !e.shiftKey && !isTouchOnly()) {
      e.preventDefault();
      submit();
    }
  }

  function onPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(e.clipboardData.files);
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  }

  const choose = (fn: () => void) => () => {
    setMenuOpen(false);
    fn();
    taRef.current?.focus();
  };

  const activeChips: { key: string; label: string; icon: React.ReactNode; off: () => void }[] = [];
  if (mode.deepResearch) activeChips.push({ key: "deep", label: "Deep research", icon: <Telescope className="h-3.5 w-3.5" />, off: () => set({ deepResearch: false }) });
  if (!mode.deepResearch && mode.webSearch) activeChips.push({ key: "web", label: "Web search", icon: <Globe className="h-3.5 w-3.5" />, off: () => set({ webSearch: false }) });
  if (!mode.deepResearch && mode.thinking) activeChips.push({ key: "think", label: "Thinking", icon: <Brain className="h-3.5 w-3.5" />, off: () => set({ thinking: false }) });

  const placeholder = imageMode
    ? "Describe your image"
    : mode.deepResearch
      ? "What should I research?"
      : mode.webSearch
        ? "Search the web for…"
        : pending.length
          ? "Ask about the file(s)"
          : "Ask anything";

  return (
    <div
      className="mx-auto w-full max-w-3xl"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragOver(false);
        addFiles(e.dataTransfer.files);
      }}
    >
      <input
        ref={fileRef}
        type="file"
        multiple
        accept={ACCEPT_FILES}
        className="hidden"
        data-testid="file-input"
        onChange={(e) => {
          if (e.target.files) addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Active tools */}
      {(imageMode || activeChips.length > 0) && (
        <div className="animate-fade mb-2 flex flex-wrap items-center gap-1.5 px-1">
          {imageMode && (
            <>
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent-soft px-3 text-xs font-semibold text-accent">
                <ImagePlus className="h-3.5 w-3.5" /> Create image
              </span>
              <div className="flex gap-1" role="radiogroup" aria-label="Image shape">
                {SHAPES.map(({ size, label, icon: Icon }) => (
                  <button
                    key={size}
                    type="button"
                    role="radio"
                    aria-checked={mode.imageSize === size}
                    onClick={() => set({ imageSize: size })}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors",
                      mode.imageSize === size ? "border-accent text-accent" : "border-border text-fg-muted hover:bg-bg-muted hover:text-fg",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" /> {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => set({ image: false })}
                aria-label="Leave image mode"
                className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-full text-fg-subtle hover:bg-bg-muted hover:text-fg"
              >
                <X className="h-4 w-4" />
              </button>
            </>
          )}
          {activeChips.map((c) => (
            <span key={c.key} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent-soft pr-1 pl-3 text-xs font-semibold text-accent">
              {c.icon} {c.label}
              <button
                type="button"
                onClick={c.off}
                aria-label={`Turn off ${c.label}`}
                className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-accent/15"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Attachments */}
      {pending.length > 0 && (
        <div className="thin-scroll mb-2 flex gap-2 overflow-x-auto px-1 pt-1.5 pb-1" aria-label="Attachments">
          {pending.map((p) => (
            <div key={p.key} className="relative shrink-0" data-testid="attachment">
              {p.kind === "image" && p.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.preview} alt={p.name} className="h-16 w-16 rounded-xl border border-border object-cover" />
              ) : (
                <div className="flex h-16 w-48 items-center gap-2 rounded-xl border border-border bg-bg-elevated px-3">
                  <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white", p.kind === "pdf" ? "bg-red-500" : "bg-accent")}>
                    <FileText className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-fg">{p.name}</span>
                    <span className="block text-xs text-fg-subtle uppercase">{p.kind === "pdf" ? "PDF" : "Text"}</span>
                  </span>
                </div>
              )}
              {p.status === "uploading" && (
                <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-bg/60">
                  <Loader2 className="h-5 w-5 animate-spin text-accent" />
                </span>
              )}
              <button
                type="button"
                onClick={() => removePending(p.key)}
                aria-label={`Remove ${p.name}`}
                className="absolute -top-1.5 -right-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full border border-border bg-bg-elevated text-fg-muted shadow-soft hover:text-fg"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className={cn(
          "relative flex items-end gap-1.5 rounded-[28px] border bg-bg-elevated py-2 pr-2 pl-2 transition-[border-color,box-shadow]",
          "border-border shadow-[0_2px_18px_rgba(16,16,29,0.07)] focus-within:border-border-strong dark:shadow-[0_2px_18px_rgba(0,0,0,0.35)]",
          tooLong && "border-danger focus-within:border-danger",
          dragOver && "border-accent ring-4 ring-[var(--ring)]",
        )}
      >
        {/* + menu */}
        <div ref={menuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Add files and more"
            data-tip={menuOpen ? undefined : "Add files and more"}
            data-tip-pos="top"
            className={cn(
              "inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors",
              menuOpen ? "bg-bg-muted text-fg" : "text-fg-muted hover:bg-bg-muted hover:text-fg",
            )}
          >
            <Plus className={cn("h-5 w-5 transition-transform", menuOpen && "rotate-45")} />
          </button>
          {menuOpen && (
            <div
              role="menu"
              aria-label="Add files and tools"
              className="animate-pop thin-scroll absolute bottom-full left-0 z-40 mb-2 max-h-[min(62dvh,500px)] w-[min(calc(100vw-24px),400px)] overflow-y-auto rounded-2xl border border-border bg-bg-elevated p-1.5 shadow-float sm:w-[460px]"
            >
              <MenuItem
                icon={<Paperclip className="h-5 w-5" />}
                label="Add photos & files"
                hint="Upload from your device"
                onClick={choose(() => fileRef.current?.click())}
              />
              <MenuItem icon={<Library className="h-5 w-5" />} label="Add from library" hint="Your earlier images" onClick={choose(() => setLibraryOpen(true))} />
              {imagesEnabled && (
                <MenuItem
                  icon={<ImagePlus className="h-5 w-5" />}
                  label="Create image"
                  hint="Visualize anything"
                  active={imageMode}
                  disabled={pending.length > 0}
                  onClick={choose(() => set({ image: !mode.image, webSearch: false, thinking: false, deepResearch: false }))}
                />
              )}
              <MenuItem
                icon={<Globe className="h-5 w-5" />}
                label="Web search"
                hint="Real-time news and info"
                active={mode.webSearch || mode.deepResearch}
                disabled={mode.deepResearch}
                onClick={choose(() => set({ webSearch: !mode.webSearch, image: false }))}
              />
              <MenuItem
                icon={<Telescope className="h-5 w-5" />}
                label="Deep research"
                hint="Get a detailed report"
                active={mode.deepResearch}
                onClick={choose(() => set({ deepResearch: !mode.deepResearch, image: false }))}
              />
              <MenuItem icon={<PenLine className="h-5 w-5" />} label="Sketch" hint="Draw and attach an image" onClick={choose(() => setSketchOpen(true))} />
              <MenuItem
                icon={<Brain className="h-5 w-5" />}
                label="Thinking"
                hint="For detailed answers"
                active={mode.thinking || mode.deepResearch}
                disabled={mode.deepResearch}
                onClick={choose(() => set({ thinking: !mode.thinking, image: false }))}
              />
              {isAdmin && (
                <>
                  <div className="my-1 h-px bg-border" />
                  <a
                    href="https://platform.openai.com/usage"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMenuOpen(false)}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-bg-muted"
                  >
                    <span className="flex h-5 w-5 items-center justify-center text-fg-muted">
                      <ExternalLink className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="text-[15px] font-medium text-fg">OpenAI Platform</span>
                      <span className="ml-2 hidden text-sm text-fg-subtle sm:inline">API keys, billing and usage</span>
                      <span className="block text-xs text-fg-subtle sm:hidden">API keys, billing and usage</span>
                    </span>
                  </a>
                </>
              )}
            </div>
          )}
        </div>

        <label htmlFor="prompt" className="sr-only">
          Your prompt
        </label>
        <textarea
          id="prompt"
          ref={taRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          rows={1}
          placeholder={placeholder}
          aria-describedby="composer-hint"
          enterKeyHint={isTouchOnly() ? "enter" : "send"}
          className={cn(
            "thin-scroll block max-h-[38dvh] min-h-11 flex-1 resize-none bg-transparent py-2.5 pr-1 pl-1 text-base leading-6 text-fg",
            "placeholder:text-fg-subtle focus:outline-none sm:max-h-[320px] sm:text-[17px]",
          )}
        />
        {text.length > 2000 && (
          <span className={cn("mb-3 shrink-0 text-xs text-fg-subtle tabular-nums", tooLong && "font-medium text-danger")}>
            {text.length.toLocaleString()}/{MAX_PROMPT_CHARS.toLocaleString()}
          </span>
        )}
        {text && !busy && (
          <button
            type="button"
            onClick={() => {
              setText("");
              taRef.current?.focus();
            }}
            aria-label="Clear input"
            data-tip="Clear input"
            data-tip-pos="top"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-fg-muted hover:bg-bg-muted hover:text-fg"
          >
            <X className="h-[18px] w-[18px]" />
          </button>
        )}
        {busy ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop generating"
            data-tip="Stop generating (Esc)"
            data-tip-pos="top"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-fg text-bg transition-transform hover:opacity-90 active:scale-95"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canSend}
            aria-label={imageMode ? "Create image" : "Generate response"}
            data-tip={uploading ? "Uploading…" : imageMode ? "Create image" : "Generate"}
            data-tip-pos="top"
            className={cn(
              "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-all active:scale-95",
              canSend ? "bg-accent text-accent-fg hover:bg-accent-hover" : "bg-bg-muted text-fg-subtle",
            )}
          >
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ArrowUp className="h-5 w-5" strokeWidth={2.4} />}
          </button>
        )}
      </form>
      {(disabledReason || tooLong || showHint) && (
        <p
          id="composer-hint"
          className={cn("mt-2 text-center text-xs", disabledReason || tooLong ? "text-danger" : "hidden text-fg-subtle sm:block")}
        >
          {disabledReason ?? (tooLong ? "Your prompt is too long. Shorten it to send." : "AI can make mistakes. Check important info.")}
        </p>
      )}

      <SketchModal
        open={sketchOpen}
        onClose={() => setSketchOpen(false)}
        onAttach={async (png) => {
          await addFiles([new File([png], "sketch.png", { type: "image/png" })], "sketch.png");
        }}
      />
      <LibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        maxPick={Math.max(0, MAX_ATTACHMENTS - pending.length)}
        onPick={(atts) => {
          if (imageMode) set({ image: false });
          setPending((p) => [
            ...p,
            ...atts.map((att) => ({ key: Math.random().toString(36).slice(2), name: att.name, kind: att.kind, preview: att.url, status: "done" as const, att })),
          ]);
        }}
      />
    </div>
  );
});
