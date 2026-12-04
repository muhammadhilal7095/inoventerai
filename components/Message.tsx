"use client";
import { memo, useEffect, useRef, useState } from "react";
import { AlertCircle, Brain, Check, ChevronDown, Copy, Download, FastForward, FileText, Globe, ImageIcon, Pencil, Plus, RefreshCw } from "lucide-react";
import type { Attachment, ChatMessage, GeneratedImage, Source } from "@/lib/types";
import { cn, copyText, formatTime } from "@/lib/utils";
import { Markdown } from "./Markdown";
import { LogoMark } from "./Logo";
import { useToast } from "./Toast";

interface Props {
  message: ChatMessage;
  isLast: boolean;
  streaming: boolean;
  busy: boolean;
  onEdit: (id: string, content: string) => void;
  onRegenerate: () => void;
  onContinue: () => void;
  onNewChat: () => void;
  /** Simple mode for regular users: only Copy (plus Try again on errors). */
  minimal?: boolean;
}

function ActionButton({
  label,
  onClick,
  children,
  showText,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  showText?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-tip={showText ? undefined : label}
      className="inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-fg-muted transition-colors hover:bg-bg-muted hover:text-fg active:scale-95"
    >
      {children}
      {showText && <span>{label}</span>}
    </button>
  );
}

function useCopy() {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  return {
    copied,
    copy: async (text: string) => {
      const ok = await copyText(text);
      if (ok) {
        setCopied(true);
        toast("Copied to clipboard", "success");
        setTimeout(() => setCopied(false), 1800);
      } else toast("Couldn't copy. Select the text and copy it manually.", "error");
    },
  };
}

function AttachmentList({ items }: { items: Attachment[] }) {
  return (
    <div className="mb-1.5 flex max-w-[88%] flex-wrap justify-end gap-1.5 sm:max-w-[78%]">
      {items.map((a) =>
        a.kind === "image" ? (
          <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" title={a.name} className="block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={a.url} alt={a.name} loading="lazy" className="h-28 w-28 rounded-2xl border border-border object-cover sm:h-36 sm:w-36" />
          </a>
        ) : (
          <a
            key={a.id}
            href={a.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-14 max-w-60 items-center gap-2 rounded-2xl border border-border bg-bg-elevated px-3 hover:bg-bg-muted"
          >
            <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white", a.kind === "pdf" ? "bg-red-500" : "bg-accent")}>
              <FileText className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-fg">{a.name}</span>
              <span className="block text-xs text-fg-subtle uppercase">{a.kind === "pdf" ? "PDF" : "Text"}</span>
            </span>
          </a>
        ),
      )}
    </div>
  );
}

function domain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function Sources({ items }: { items: Source[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 6);
  return (
    <div className="mt-3">
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-fg-subtle">
        <Globe className="h-3.5 w-3.5" /> Sources
      </p>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((s, i) => (
          <a
            key={s.url}
            href={s.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            title={s.title}
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-bg-elevated py-1 pr-3 pl-1 text-xs text-fg-muted hover:border-border-strong hover:text-fg"
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[10px] font-semibold text-accent">{i + 1}</span>
            <span className="max-w-48 truncate">{s.title && s.title !== s.url ? s.title : domain(s.url)}</span>
            <span className="hidden text-fg-subtle sm:inline">· {domain(s.url)}</span>
          </a>
        ))}
        {items.length > 6 && !all && (
          <button type="button" onClick={() => setAll(true)} className="rounded-full px-2 py-1 text-xs font-medium text-accent hover:underline">
            +{items.length - 6} more
          </button>
        )}
      </div>
    </div>
  );
}

function Reasoning({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-lg py-1 text-sm font-medium text-fg-muted hover:text-fg"
      >
        <Brain className="h-4 w-4 text-accent" />
        <span className={cn(live && "shimmer-text")}>{live ? "Thinking…" : "Thought process"}</span>
        <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="animate-fade mt-1 border-l-2 border-border pl-3 text-sm leading-relaxed whitespace-pre-wrap text-fg-muted">{text.trim()}</div>
      )}
    </div>
  );
}

function UserMessage({ message, busy, onEdit, minimal }: Pick<Props, "message" | "busy" | "onEdit" | "minimal">) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const [expanded, setExpanded] = useState(false);
  const { copied, copy } = useCopy();
  const taRef = useRef<HTMLTextAreaElement>(null);
  const long = message.content.length > 1500;

  useEffect(() => {
    if (!editing) return;
    const ta = taRef.current;
    if (!ta) return;
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }, [editing]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 400)}px`;
  }, [draft, editing]);

  if (editing) {
    return (
      <div className="animate-fade ml-auto w-full max-w-[92%] rounded-2xl border border-border-strong bg-bg-elevated p-3 shadow-soft sm:max-w-[80%]">
        <label htmlFor={`edit-${message.id}`} className="sr-only">
          Edit your prompt
        </label>
        <textarea
          id={`edit-${message.id}`}
          ref={taRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditing(false);
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && draft.trim()) {
              setEditing(false);
              onEdit(message.id, draft.trim());
            }
          }}
          className="thin-scroll block w-full resize-none bg-transparent text-base leading-6 text-fg focus:outline-none"
        />
        <div className="mt-2 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setDraft(message.content);
              setEditing(false);
            }}
            className="h-10 rounded-full px-4 text-sm font-medium text-fg-muted hover:bg-bg-muted hover:text-fg"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!draft.trim() || busy}
            onClick={() => {
              setEditing(false);
              onEdit(message.id, draft.trim());
            }}
            className="h-10 rounded-full bg-accent px-4 text-sm font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-50"
          >
            Save & regenerate
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex flex-col items-end">
      {message.attachments?.length ? <AttachmentList items={message.attachments} /> : null}
      {message.content && (
      <div className="relative max-w-[88%] rounded-3xl rounded-br-lg bg-user-bubble px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap text-fg sm:max-w-[78%] sm:px-5 sm:text-base [overflow-wrap:anywhere]">
        {long && !expanded ? message.content.slice(0, 1500) + "…" : message.content}
        {long && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="mt-1 flex items-center gap-1 text-sm font-medium text-accent"
          >
            {expanded ? "Show less" : "Show more"}
            <ChevronDown className={cn("h-4 w-4 transition-transform", expanded && "rotate-180")} />
          </button>
        )}
      </div>
      )}
      <div className="mt-1 flex items-center gap-0.5 opacity-100 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100">
        <span className="mr-1 hidden text-xs text-fg-subtle sm:inline">{formatTime(message.createdAt)}</span>
        <ActionButton label={copied ? "Copied" : "Copy prompt"} onClick={() => copy(message.content)}>
          {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
        </ActionButton>
        {!busy && !minimal && (
          <ActionButton label="Edit prompt" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" />
          </ActionButton>
        )}
      </div>
    </div>
  );
}

const ASPECT: Record<GeneratedImage["size"], string> = {
  "1024x1024": "aspect-square w-full max-w-[min(100%,440px)]",
  "1536x1024": "aspect-[3/2] w-full max-w-[min(100%,560px)]",
  "1024x1536": "aspect-[2/3] w-full max-w-[min(100%,340px)]",
};

/** A generated image, or its loading placeholder while it's being created. */
function ImageResult({ image, pending }: { image: GeneratedImage; pending: boolean }) {
  const [loaded, setLoaded] = useState(false);
  if (!image.url) {
    if (!pending) return null;
    return (
      <div
        role="status"
        aria-label="Creating image"
        className={cn(ASPECT[image.size], "relative flex flex-col items-center justify-center gap-3 overflow-hidden rounded-2xl border border-border bg-bg-subtle")}
      >
        <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-accent-soft via-transparent to-accent-soft" />
        <ImageIcon className="relative h-8 w-8 text-accent" />
        <div className="relative px-6 text-center">
          <p className="shimmer-text text-sm font-medium">Creating image…</p>
          <p className="mt-1 text-xs text-fg-subtle">This usually takes 20–60 seconds.</p>
        </div>
      </div>
    );
  }
  return (
    <a
      href={image.url}
      target="_blank"
      rel="noopener noreferrer"
      title="Open full size"
      className={cn(ASPECT[image.size], "block overflow-hidden rounded-2xl border border-border bg-bg-subtle", !loaded && "animate-pulse")}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={image.url}
        alt={image.prompt}
        onLoad={() => setLoaded(true)}
        className={cn("h-full w-full object-cover transition-opacity duration-300", loaded ? "opacity-100" : "opacity-0")}
      />
    </a>
  );
}

function AssistantMessage({ message, isLast, streaming, busy, onRegenerate, onContinue, onNewChat, minimal }: Props) {
  const { copied, copy } = useCopy();
  const empty = !message.content;
  const image = message.image;

  return (
    <div className="flex gap-3 sm:gap-4">
      <div className="mt-0.5 hidden sm:block">
        <LogoMark size={30} />
      </div>
      <div className="min-w-0 flex-1">
        {message.reasoning && <Reasoning text={message.reasoning} live={streaming && empty} />}
        {image ? (
          <>
            {!empty && <Markdown content={message.content} streaming={false} />}
            <div className={cn(!empty && "mt-3")}>
              <ImageResult image={image} pending={streaming} />
            </div>
          </>
        ) : empty && streaming && message.status === "searching" ? (
          <div className="flex h-8 items-center gap-2.5" role="status" aria-label="Searching the web">
            <Globe className="h-4 w-4 animate-pulse text-accent" />
            <span className="shimmer-text text-sm font-medium">Searching the web…</span>
          </div>
        ) : empty && streaming && message.reasoning ? null : empty && streaming ? (
          <div className="flex h-8 items-center gap-2.5" role="status" aria-label="Generating response">
            <span className="flex gap-1">
              <span className="typing-dot h-2 w-2 rounded-full bg-accent" />
              <span className="typing-dot h-2 w-2 rounded-full bg-accent" />
              <span className="typing-dot h-2 w-2 rounded-full bg-accent" />
            </span>
            <span className="shimmer-text text-sm font-medium">Thinking…</span>
          </div>
        ) : (
          !empty && <Markdown content={message.content} streaming={streaming} />
        )}

        {!!message.sources?.length && !streaming && <Sources items={message.sources} />}

        {message.error && (
          <div role="alert" className="mt-2 flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-3 text-sm text-fg">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
            <div className="min-w-0 flex-1">
              <p>{message.error}</p>
              {isLast && !busy && (
                <button type="button" onClick={onRegenerate} className="mt-2 inline-flex items-center gap-1.5 font-medium text-accent hover:underline">
                  <RefreshCw className="h-3.5 w-3.5" /> Try again
                </button>
              )}
            </div>
          </div>
        )}

        {message.incomplete && !streaming && !message.error && !minimal && (
          <p className="mt-2 text-sm text-fg-subtle">
            The response was cut off by the output limit.
            {isLast && !busy && (
              <button type="button" onClick={onContinue} className="ml-1 font-medium text-accent hover:underline">
                Continue generating
              </button>
            )}
          </p>
        )}

        {!streaming && image?.url && (
          <div className="animate-fade -ml-2 mt-2 flex flex-wrap items-center gap-0.5">
            <a
              href={`${image.url}?download=1`}
              download
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-fg-muted transition-colors hover:bg-bg-muted hover:text-fg"
            >
              <Download className="h-4 w-4" /> Download
            </a>
            {isLast && !busy && !minimal && (
              <>
                <ActionButton label="Regenerate" onClick={onRegenerate} showText>
                  <RefreshCw className="h-4 w-4" />
                </ActionButton>
                <ActionButton label="New chat" onClick={onNewChat} showText>
                  <Plus className="h-4 w-4" />
                </ActionButton>
              </>
            )}
            {image.model && !minimal && <span className="ml-1.5 hidden text-xs text-fg-subtle sm:inline">{image.model}</span>}
          </div>
        )}

        {!streaming && !empty && !image && (
          <div className="animate-fade -ml-2 mt-2 flex flex-wrap items-center gap-0.5">
            <ActionButton label={copied ? "Copied" : "Copy"} onClick={() => copy(message.content)} showText={isLast || minimal}>
              {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
            </ActionButton>
            {isLast && !busy && !minimal && (
              <>
                <ActionButton label="Regenerate" onClick={onRegenerate} showText>
                  <RefreshCw className="h-4 w-4" />
                </ActionButton>
                <ActionButton label="Continue" onClick={onContinue} showText>
                  <FastForward className="h-4 w-4" />
                </ActionButton>
                <ActionButton label="New chat" onClick={onNewChat} showText>
                  <Plus className="h-4 w-4" />
                </ActionButton>
              </>
            )}
            {message.model && !minimal && <span className="ml-1.5 hidden text-xs text-fg-subtle sm:inline">{message.model}</span>}
          </div>
        )}
      </div>
    </div>
  );
}

export const Message = memo(function Message(props: Props) {
  return (
    <div className="animate-rise" data-role={props.message.role}>
      {props.message.role === "user" ? <UserMessage {...props} /> : <AssistantMessage {...props} />}
    </div>
  );
});
