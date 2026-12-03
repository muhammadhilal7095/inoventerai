"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ArrowUp, Square, X } from "lucide-react";
import { cn } from "@/lib/utils";

export const MAX_PROMPT_CHARS = 100_000;

interface Props {
  onSubmit: (text: string) => void;
  onStop: () => void;
  busy: boolean;
  enterToSend: boolean;
  disabledReason?: string;
  /** Small disclaimer under the box (shown in an active chat). */
  showHint?: boolean;
}

export interface ComposerHandle {
  focus: () => void;
  setText: (text: string) => void;
}

function isTouchOnly() {
  return typeof window !== "undefined" && window.matchMedia("(hover: none) and (pointer: coarse)").matches;
}

export const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  { onSubmit, onStop, busy, enterToSend, disabledReason, showHint },
  ref,
) {
  const [text, setText] = useState("");
  const taRef = useRef<HTMLTextAreaElement>(null);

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

  const trimmed = text.trim();
  const tooLong = text.length > MAX_PROMPT_CHARS;
  const canSend = !busy && trimmed.length > 0 && !tooLong && !disabledReason;

  function submit() {
    if (!canSend) return;
    onSubmit(trimmed);
    setText("");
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

  return (
    <div className="mx-auto w-full max-w-3xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className={cn(
          "flex items-end gap-1.5 rounded-[28px] border bg-bg-elevated py-2 pr-2 pl-2 transition-[border-color,box-shadow]",
          "border-border shadow-[0_2px_18px_rgba(16,16,29,0.07)] focus-within:border-border-strong dark:shadow-[0_2px_18px_rgba(0,0,0,0.35)]",
          tooLong && "border-danger focus-within:border-danger",
        )}
      >
        <label htmlFor="prompt" className="sr-only">
          Your prompt
        </label>
        <textarea
          id="prompt"
          ref={taRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder="Ask anything"
          aria-describedby="composer-hint"
          enterKeyHint={isTouchOnly() ? "enter" : "send"}
          className={cn(
            "thin-scroll block max-h-[38dvh] min-h-11 flex-1 resize-none bg-transparent py-2.5 pr-1 pl-3 text-base leading-6 text-fg",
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
            aria-label="Generate response"
            data-tip="Generate"
            data-tip-pos="top"
            className={cn(
              "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-all active:scale-95",
              canSend ? "bg-accent text-accent-fg hover:bg-accent-hover" : "bg-bg-muted text-fg-subtle",
            )}
          >
            <ArrowUp className="h-5 w-5" strokeWidth={2.4} />
          </button>
        )}
      </form>
      {(disabledReason || tooLong || showHint) && (
        <p id="composer-hint" className={cn("mt-2 text-center text-xs", disabledReason || tooLong ? "text-danger" : "hidden text-fg-subtle sm:block")}>
          {disabledReason ?? (tooLong ? "Your prompt is too long. Shorten it to send." : "AI can make mistakes. Check important info.")}
        </p>
      )}
    </div>
  );
});
