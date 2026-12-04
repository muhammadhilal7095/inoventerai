"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import type { ChatMessage } from "@/lib/types";
import { Message } from "./Message";

interface Props {
  conversationId: string;
  messages: ChatMessage[];
  streamingId: string | null;
  busy: boolean;
  onEdit: (id: string, content: string) => void;
  onRegenerate: () => void;
  onContinue: () => void;
  onNewChat: () => void;
  minimal?: boolean;
}

export function MessageList({ conversationId, messages, streamingId, busy, onEdit, onRegenerate, onContinue, onNewChat, minimal }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const [showJump, setShowJump] = useState(false);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  // Jump to bottom whenever another conversation is opened.
  useLayoutEffect(() => {
    stickRef.current = true;
    scrollToBottom();
  }, [conversationId, scrollToBottom]);

  // Follow the stream only while the user is near the bottom.
  const lastMsg = messages[messages.length - 1];
  const lastContent = `${lastMsg?.content ?? ""}${lastMsg?.image?.url ?? ""}${lastMsg?.error ?? ""}`;
  useEffect(() => {
    if (stickRef.current) scrollToBottom();
  }, [messages.length, lastContent, scrollToBottom]);

  // A new prompt always snaps to the bottom.
  const lastRole = messages[messages.length - 1]?.role;
  useEffect(() => {
    if (busy) {
      stickRef.current = true;
      scrollToBottom(true);
    }
  }, [busy, lastRole, scrollToBottom]);

  // Keep the bottom in view when the container shrinks (e.g. mobile keyboard opens).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stickRef.current) scrollToBottom();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [scrollToBottom]);

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickRef.current = distance < 80;
    setShowJump(distance > 300);
  }

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="thin-scroll h-full overflow-y-auto overscroll-contain"
        aria-live="polite"
        aria-busy={busy}
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-6 pb-8 sm:gap-8 sm:px-6 sm:pt-8">
          {messages.map((m, i) => (
            <Message
              key={m.id}
              message={m}
              isLast={i === messages.length - 1}
              streaming={m.id === streamingId}
              busy={busy}
              onEdit={onEdit}
              onRegenerate={onRegenerate}
              onContinue={onContinue}
              onNewChat={onNewChat}
              minimal={minimal}
            />
          ))}
        </div>
      </div>
      {showJump && (
        <button
          type="button"
          onClick={() => {
            stickRef.current = true;
            scrollToBottom(true);
          }}
          aria-label="Scroll to latest message"
          className="animate-pop absolute bottom-3 left-1/2 inline-flex h-10 w-10 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-bg-elevated text-fg-muted shadow-float hover:text-fg"
        >
          <ArrowDown className="h-[18px] w-[18px]" />
        </button>
      )}
    </div>
  );
}
