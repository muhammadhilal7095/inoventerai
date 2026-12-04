"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Menu, SquarePen, Star, WifiOff } from "lucide-react";
import type { ChatMessage, Conversation, GeneratedImage, HealthInfo, Settings } from "@/lib/types";
import { conversationsKey, DEFAULT_SETTINGS, loadConversations, loadSettings, saveConversations, saveSettings } from "@/lib/storage";
import { ChatError, streamChat, type ChatPayload } from "@/lib/stream";
import { cn, looksLikeImageRequest, titleFromPrompt, uid } from "@/lib/utils";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useVisualViewport } from "@/hooks/useVisualViewport";
import { Sidebar } from "./Sidebar";
import { ModelPicker } from "./ModelPicker";
import { Composer, DEFAULT_MODE, type ComposerHandle, type ComposerMode, type SubmitOptions } from "./Composer";
import { EmptyState } from "./EmptyState";
import { MessageList } from "./MessageList";
import { SettingsDialog, type SettingsTab } from "./SettingsDialog";
import { HelpDialog } from "./HelpDialog";
import { IconButton } from "./IconButton";
import { LogoMark } from "./Logo";
import { ToastProvider, useToast } from "./Toast";
import { PwaRegister } from "./PwaRegister";

const CONTINUE_PROMPT = "Please continue from where you left off.";
const SIDEBAR_KEY = "lumina.sidebarCollapsed";

interface Generation {
  convId: string;
  msgId: string;
}

interface ChatAppProps {
  /** "user" = restricted mode: no model choice, settings, API or admin pages. */
  role?: "admin" | "user";
  username?: string;
}

function displayName(name: string): string {
  const first = name.split(/[._\-\s]+/)[0] || name;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

function ChatAppInner({ role = "admin", username = "admin" }: ChatAppProps) {
  const isAdmin = role === "admin";
  const convKey = conversationsKey(role, username);
  const toast = useToast();
  useVisualViewport();
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const isWide = useMediaQuery("(min-width: 640px) and (min-height: 560px)");
  const prefersDark = useMediaQuery("(prefers-color-scheme: dark)");

  const [ready, setReady] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [gen, setGen] = useState<Generation | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("ai");
  const [helpOpen, setHelpOpen] = useState(false);
  const [searchSignal, setSearchSignal] = useState(0);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [online, setOnline] = useState(true);

  const convsRef = useRef<Conversation[]>([]);
  convsRef.current = conversations;
  const abortRef = useRef<AbortController | null>(null);
  const composerRef = useRef<ComposerHandle>(null);

  // ── Load persisted state ──────────────────────────────────────────────────
  useEffect(() => {
    setConversations(loadConversations(convKey));
    setSettings(loadSettings());
    try {
      setCollapsed(localStorage.getItem(SIDEBAR_KEY) === "1");
    } catch {
      /* ignore */
    }
    setOnline(navigator.onLine);
    setReady(true);
  }, []);

  // ── Persist conversations (throttled so streaming doesn't hammer storage) ──
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastStorageError = useRef<string | null>(null);
  // Only this tab's own edits are written; state loaded from storage (initial load or
  // another tab's update) is not written back, so tabs can't overwrite each other.
  const dirtyRef = useRef(false);
  const externalLoadRef = useRef(true);
  const persist = useCallback(() => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    const err = saveConversations(convsRef.current, convKey);
    if (err && err !== lastStorageError.current) toast(err, "error");
    lastStorageError.current = err;
  }, [toast]);
  useEffect(() => {
    if (!ready) return;
    if (externalLoadRef.current) {
      externalLoadRef.current = false;
      return;
    }
    dirtyRef.current = true;
    if (!saveTimer.current) saveTimer.current = setTimeout(persist, 600);
  }, [conversations, ready, persist]);
  useEffect(() => {
    window.addEventListener("pagehide", persist);
    return () => window.removeEventListener("pagehide", persist);
  }, [persist]);

  useEffect(() => {
    if (ready) saveSettings(settings);
  }, [settings, ready]);

  // ── Theme ─────────────────────────────────────────────────────────────────
  const isDark = settings.theme === "dark" || (settings.theme === "system" && prefersDark);
  useEffect(() => {
    if (!ready) return;
    document.documentElement.classList.toggle("dark", isDark);
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", isDark ? "#111114" : "#ffffff"));
  }, [isDark, ready]);

  // ── Server status & models ────────────────────────────────────────────────
  const loadServerInfo = useCallback(async () => {
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) throw new Error();
      setHealth(await res.json());
      setHealthError(null);
    } catch {
      setHealthError("Couldn't reach the server.");
    }
    if (!isAdmin) return;
    try {
      const res = await fetch("/api/models", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message ?? "Couldn't load models.");
      setModels(data.models ?? []);
      setModelsError(null);
    } catch (e) {
      setModelsError(e instanceof Error ? e.message : "Couldn't load models.");
    }
  }, [isAdmin]);
  useEffect(() => {
    loadServerInfo();
  }, [loadServerInfo]);

  // ── Online / offline ──────────────────────────────────────────────────────
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  // Drop a previously picked model that the server no longer offers (e.g. after an allow-list change).
  useEffect(() => {
    if (!ready || !models.length || !settings.model) return;
    if (!models.includes(settings.model)) setSettings((s) => ({ ...s, model: "" }));
  }, [models, settings.model, ready]);

  const active = useMemo(() => conversations.find((c) => c.id === activeId) ?? null, [conversations, activeId]);
  const busy = gen !== null;

  // Pick up history changes made in another tab (skipped while this tab is generating or has unsaved edits).
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== convKey || busy || dirtyRef.current) return;
      externalLoadRef.current = true;
      setConversations(loadConversations(convKey));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [busy, convKey]);

  // ── State helpers ─────────────────────────────────────────────────────────
  const updateConversation = useCallback((id: string, fn: (c: Conversation) => Conversation) => {
    setConversations((list) => list.map((c) => (c.id === id ? fn(c) : c)));
  }, []);

  const updateMessage = useCallback(
    (convId: string, msgId: string, fn: (m: ChatMessage) => ChatMessage) => {
      updateConversation(convId, (c) => ({ ...c, messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)) }));
    },
    [updateConversation],
  );

  // ── Generation ────────────────────────────────────────────────────────────
  const runGeneration = useCallback(
    async (convId: string, history: ChatMessage[], assistantId: string) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setGen({ convId, msgId: assistantId });

      // Tools come from the prompt being answered (so Regenerate repeats them).
      const lastUser = [...history].reverse().find((m) => m.role === "user");
      const tools = lastUser?.options ?? {};
      const payload: ChatPayload = {
        messages: history
          .filter((m) => m.content.trim() || m.image?.url || m.attachments?.length)
          .map((m) => ({
            role: m.role,
            // The text model can't see pictures it made; tell it an image was made for that request.
            content: m.image ? `[An image was generated for this request: "${m.image.prompt.slice(0, 500)}"]` : m.content,
            ...(m.role === "user" && m.attachments?.length ? { attachments: m.attachments.map((a) => ({ id: a.id, source: a.source })) } : {}),
          })),
        ...(tools.webSearch ? { webSearch: true } : {}),
        ...(tools.thinking ? { thinking: true } : {}),
        ...(tools.deepResearch ? { deepResearch: true } : {}),
        ...(isAdmin
          ? {
              model: settings.model || undefined,
              instructions: settings.systemPrompt.trim() || undefined,
              temperature: settings.useTemperature ? settings.temperature : undefined,
              maxOutputTokens: settings.maxOutputTokens > 0 ? settings.maxOutputTokens : undefined,
              stream: settings.stream,
            }
          : { stream: true }),
      };

      // Batch streamed tokens into ~25 renders/sec for smooth, cheap updates.
      let pending = "";
      let pendingReasoning = "";
      let timer: ReturnType<typeof setTimeout> | null = null;
      const flush = () => {
        timer = null;
        if (!pending && !pendingReasoning) return;
        const chunk = pending;
        const thought = pendingReasoning;
        pending = "";
        pendingReasoning = "";
        updateMessage(convId, assistantId, (m) => ({
          ...m,
          content: m.content + chunk,
          ...(thought ? { reasoning: (m.reasoning ?? "") + thought } : {}),
          ...(chunk ? { status: undefined } : {}),
        }));
      };
      const schedule = () => {
        if (!timer) timer = setTimeout(flush, 40);
      };

      let error: string | undefined;
      let incomplete = false;
      try {
        await streamChat(
          payload,
          (e) => {
            if (e.type === "meta") updateMessage(convId, assistantId, (m) => ({ ...m, model: e.model }));
            else if (e.type === "delta") {
              pending += e.text;
              schedule();
            } else if (e.type === "reasoning") {
              pendingReasoning += e.text;
              schedule();
            } else if (e.type === "status") updateMessage(convId, assistantId, (m) => ({ ...m, status: e.status }));
            else if (e.type === "source")
              updateMessage(convId, assistantId, (m) =>
                m.sources?.some((x) => x.url === e.url) ? m : { ...m, sources: [...(m.sources ?? []), { url: e.url, title: e.title }] },
              );
            else if (e.type === "image_pending")
              updateMessage(convId, assistantId, (m) => ({ ...m, status: undefined, image: { prompt: m.image?.prompt ?? "", size: e.size } }));
            else if (e.type === "image")
              updateMessage(convId, assistantId, (m) => ({ ...m, model: e.model, image: { prompt: e.prompt, size: e.size, url: e.url, model: e.model } }));
            else if (e.type === "done") incomplete = Boolean(e.incomplete);
            else if (e.type === "error") error = e.message;
          },
          controller.signal,
        );
      } catch (err) {
        if (!controller.signal.aborted) {
          error = err instanceof ChatError ? err.message : "Something went wrong. Please try again.";
        }
      } finally {
        if (timer) clearTimeout(timer);
        flush();
        updateMessage(convId, assistantId, (m) => ({ ...m, error, incomplete: incomplete && !error, status: undefined }));
        updateConversation(convId, (c) => ({ ...c, updatedAt: Date.now() }));
        if (abortRef.current === controller) abortRef.current = null;
        setGen((g) => (g?.msgId === assistantId ? null : g));
      }
    },
    [settings, isAdmin, updateMessage, updateConversation],
  );

  const runImageGeneration = useCallback(
    async (convId: string, assistantId: string, image: GeneratedImage) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setGen({ convId, msgId: assistantId });
      let error: string | undefined;
      try {
        const res = await fetch("/api/images", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: image.prompt, size: image.size }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) window.location.href = "/login";
        if (!res.ok) throw new ChatError(data?.error?.message ?? `Image request failed (${res.status}).`, data?.error?.code ?? "http");
        updateMessage(convId, assistantId, (m) => ({ ...m, model: data.model, image: { ...image, url: data.url, model: data.model } }));
      } catch (err) {
        if (!controller.signal.aborted) {
          error =
            err instanceof ChatError
              ? err.message
              : !navigator.onLine
                ? "You're offline. Reconnect to create images."
                : "Couldn't create the image. Please try again.";
        } else error = "Image creation stopped.";
      } finally {
        updateMessage(convId, assistantId, (m) => ({ ...m, error }));
        updateConversation(convId, (c) => ({ ...c, updatedAt: Date.now() }));
        if (abortRef.current === controller) abortRef.current = null;
        setGen((g) => (g?.msgId === assistantId ? null : g));
      }
    },
    [updateMessage, updateConversation],
  );

  /** Runs the right generator for a new assistant message (text answer or image). */
  const generateFor = useCallback(
    (convId: string, history: ChatMessage[], asst: ChatMessage) => {
      if (asst.image) runImageGeneration(convId, asst.id, asst.image);
      else runGeneration(convId, history, asst.id);
    },
    [runGeneration, runImageGeneration],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);
  const imagesEnabled = Boolean(health?.imagesEnabled);
  const [composerMode, setComposerMode] = useState<ComposerMode>(DEFAULT_MODE);

  const send = useCallback(
    (text: string, opts: SubmitOptions = {}) => {
      if (busy || (!text.trim() && !opts.attachments?.length)) return;
      const now = Date.now();
      const wantsImage =
        opts.image ?? (imagesEnabled && !opts.attachments?.length && !opts.tools && looksLikeImageRequest(text) ? { size: "1024x1024" as const } : undefined);
      const title = titleFromPrompt(text || opts.attachments?.[0]?.name || "Attachment");
      const userMsg: ChatMessage = {
        id: uid(),
        role: "user",
        content: text,
        createdAt: now,
        ...(opts.attachments?.length ? { attachments: opts.attachments } : {}),
        ...(opts.tools ? { options: opts.tools } : {}),
      };
      const asstMsg: ChatMessage = {
        id: uid(),
        role: "assistant",
        content: "",
        createdAt: now,
        ...(wantsImage ? { image: { prompt: text, size: wantsImage.size } } : {}),
      };
      const existing = activeId ? convsRef.current.find((c) => c.id === activeId) : undefined;

      let convId: string;
      let history: ChatMessage[];
      if (existing) {
        convId = existing.id;
        history = [...existing.messages, userMsg];
        updateConversation(convId, (c) => ({
          ...c,
          title: c.messages.length === 0 ? title : c.title,
          messages: [...c.messages, userMsg, asstMsg],
          updatedAt: now,
        }));
      } else {
        convId = uid();
        history = [userMsg];
        const conv: Conversation = { id: convId, title, messages: [userMsg, asstMsg], createdAt: now, updatedAt: now };
        setConversations((list) => [conv, ...list]);
        setActiveId(convId);
      }
      generateFor(convId, history, asstMsg);
    },
    [busy, activeId, imagesEnabled, generateFor, updateConversation],
  );

  const regenerate = useCallback(() => {
    if (busy || !active) return;
    const msgs = active.messages;
    const last = msgs[msgs.length - 1];
    if (!last) return;
    const prevImage = last.role === "assistant" ? last.image : undefined;
    const newAsst: ChatMessage = {
      id: uid(),
      role: "assistant",
      content: "",
      createdAt: Date.now(),
      ...(prevImage ? { image: { prompt: prevImage.prompt, size: prevImage.size } } : {}),
    };
    const base = last.role === "assistant" ? msgs.slice(0, -1) : msgs;
    if (!base.length || base[base.length - 1].role !== "user") return;
    updateConversation(active.id, (c) => ({ ...c, messages: [...base, newAsst], updatedAt: Date.now() }));
    generateFor(active.id, base, newAsst);
  }, [busy, active, generateFor, updateConversation]);

  const editPrompt = useCallback(
    (msgId: string, content: string) => {
      if (busy || !active) return;
      const idx = active.messages.findIndex((m) => m.id === msgId);
      if (idx < 0) return;
      const edited: ChatMessage = { ...active.messages[idx], content, createdAt: Date.now() };
      const base = [...active.messages.slice(0, idx), edited];
      const prevImage = active.messages[idx + 1]?.image;
      const newAsst: ChatMessage = {
        id: uid(),
        role: "assistant",
        content: "",
        createdAt: Date.now(),
        ...(prevImage ? { image: { prompt: content, size: prevImage.size } } : {}),
      };
      updateConversation(active.id, (c) => ({
        ...c,
        title: idx === 0 ? titleFromPrompt(content) : c.title,
        messages: [...base, newAsst],
        updatedAt: Date.now(),
      }));
      generateFor(active.id, base, newAsst);
    },
    [busy, active, generateFor, updateConversation],
  );

  const continueChat = useCallback(() => send(CONTINUE_PROMPT), [send]);

  const newChat = useCallback(() => {
    setActiveId(null);
    setMobileOpen(false);
    setTimeout(() => composerRef.current?.focus(), 50);
  }, []);

  const deleteConversation = useCallback(
    (id: string) => {
      if (gen?.convId === id) stop();
      setConversations((list) => list.filter((c) => c.id !== id));
      if (activeId === id) setActiveId(null);
      toast("Conversation deleted", "success");
    },
    [gen, activeId, stop, toast],
  );

  const exportChats = useCallback(() => {
    const blob = new Blob([JSON.stringify(convsRef.current, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `inoventra-ai-chats-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const openSettings = useCallback((tab: SettingsTab = "ai") => {
    setSettingsTab(tab);
    setSettingsOpen(true);
    setMobileOpen(false);
  }, []);

  const toggleSidebar = useCallback(() => {
    if (!isDesktop) {
      setMobileOpen((v) => !v);
      return;
    }
    setCollapsed((v) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, v ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !v;
    });
  }, [isDesktop]);

  // Close the drawer if the window grows to desktop size.
  useEffect(() => {
    if (isDesktop) setMobileOpen(false);
  }, [isDesktop]);

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const target = e.target as HTMLElement;
      const typing = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
      if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        newChat();
      } else if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (isDesktop) setCollapsed(false);
        else setMobileOpen(true);
        setSearchSignal((n) => n + 1);
      } else if (mod && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      } else if (mod && e.key === "," && isAdmin) {
        e.preventDefault();
        openSettings("ai");
      } else if (e.key === "Escape" && busy && !settingsOpen && !helpOpen) {
        stop();
      } else if (e.key === "Escape" && mobileOpen) {
        setMobileOpen(false);
      } else if (e.key === "/" && !typing && !mod) {
        e.preventDefault();
        composerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newChat, toggleSidebar, openSettings, stop, busy, settingsOpen, helpOpen, mobileOpen, isDesktop, isAdmin]);

  const signOut = useCallback(async () => {
    await fetch("/api/auth", { method: "DELETE" }).catch(() => {});
    window.location.href = "/login";
  }, []);

  const disabledReason = !online
    ? "You're offline. AI responses need an internet connection."
    : health && !health.configured
      ? isAdmin
        ? "No OpenAI API key is connected yet. Add one in Settings → API."
        : "The AI service isn't set up yet. Please ask the admin."
      : undefined;

  const showEmpty = !active || active.messages.length === 0;
  const composer = (
    <Composer
      ref={composerRef}
      onSubmit={send}
      imagesEnabled={imagesEnabled}
      isAdmin={isAdmin}
      mode={composerMode}
      onModeChange={setComposerMode}
      onStop={stop}
      busy={busy}
      enterToSend={settings.enterToSend}
      disabledReason={disabledReason}
      showHint={!showEmpty}
    />
  );

  if (!ready) {
    return (
      <div className="app-shell flex items-center justify-center bg-bg">
        <LogoMark size={40} className="animate-pulse" />
      </div>
    );
  }

  return (
    <div className="app-shell fixed inset-x-0 top-[var(--app-top,0px)] flex overflow-hidden bg-bg">
      <PwaRegister />
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        isDark={isDark}
        isDesktop={isDesktop}
        authEnabled={Boolean(health?.authEnabled)}
        username={health?.username ?? username}
        roleLabel={isAdmin ? "Admin" : "AI Pro Subscription"}
        isAdmin={isAdmin}
        searchFocusSignal={searchSignal}
        onToggleCollapsed={toggleSidebar}
        onCloseMobile={() => setMobileOpen(false)}
        onNewChat={newChat}
        onSelect={(id) => setActiveId(id)}
        onRename={(id, title) => updateConversation(id, (c) => ({ ...c, title }))}
        onDelete={deleteConversation}
        onToggleSaved={(id) => {
          const c = convsRef.current.find((x) => x.id === id);
          updateConversation(id, (x) => ({ ...x, saved: !x.saved }));
          toast(c?.saved ? "Removed from saved" : "Saved conversation", "success");
        }}
        onOpenSettings={openSettings}
        onOpenHelp={() => {
          setHelpOpen(true);
          setMobileOpen(false);
        }}
        onToggleTheme={() => setSettings((s) => ({ ...s, theme: isDark ? "light" : "dark" }))}
        onSignOut={signOut}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className={cn("safe-top shrink-0 bg-bg", !isDesktop && !showEmpty && "border-b border-border/60")}>
          <div className="flex h-14 items-center gap-1 px-2 sm:px-3">
            {!isDesktop && (
              <IconButton label="Open menu" onClick={() => setMobileOpen(true)} aria-expanded={mobileOpen}>
                <Menu className="h-5 w-5" />
              </IconButton>
            )}
            <div className={cn("flex min-w-0 flex-1 items-center", !isDesktop && "justify-center")}>
              {isAdmin ? (
              <ModelPicker
                value={settings.model}
                defaultModel={health?.defaultModel ?? ""}
                models={models}
                error={modelsError}
                align={isDesktop ? "left" : "center"}
                onChange={(model) => {
                  setSettings((s) => ({ ...s, model }));
                  toast(`Now using ${model || health?.defaultModel || "the default model"}`, "success");
                }}
                onRetry={loadServerInfo}
                onMoreSettings={() => openSettings("ai")}
              />
              ) : (
                !isDesktop && <span className="text-[17px] font-semibold tracking-tight text-fg">Inoventra AI</span>
              )}
            </div>
            {active && active.messages.length > 0 && (
              <IconButton
                label={active.saved ? "Remove from saved" : "Save conversation"}
                onClick={() => updateConversation(active.id, (c) => ({ ...c, saved: !c.saved }))}
              >
                <Star className={cn("h-[18px] w-[18px]", active.saved && "fill-amber-400 text-amber-400")} />
              </IconButton>
            )}
            {(!isDesktop || collapsed) && (
              <IconButton label="New chat" onClick={newChat}>
                <SquarePen className="h-5 w-5" />
              </IconButton>
            )}
          </div>
          {!online && (
            <div className="flex items-center justify-center gap-2 bg-danger-soft px-3 py-1.5 text-xs font-medium text-danger">
              <WifiOff className="h-3.5 w-3.5" /> You&apos;re offline. Your chat history is still available.
            </div>
          )}
        </header>

        {showEmpty ? (
          <>
            <EmptyState heading={isAdmin ? undefined : `How can I help, ${displayName(username)}?`}>{isWide ? <div className="animate-rise">{composer}</div> : null}</EmptyState>
            {!isWide && <div className="safe-bottom shrink-0 px-3 pt-2">{composer}</div>}
          </>
        ) : (
          <>
            <MessageList
              conversationId={active!.id}
              messages={active!.messages}
              streamingId={gen?.convId === active!.id ? gen.msgId : null}
              busy={busy}
              onEdit={editPrompt}
              onRegenerate={regenerate}
              onContinue={continueChat}
              onNewChat={newChat}
              minimal={!isAdmin}
            />
            <div className="safe-bottom shrink-0 bg-gradient-to-t from-bg via-bg to-transparent px-3 pt-1 sm:px-6">{composer}</div>
          </>
        )}
      </main>

      {isAdmin && (
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        tab={settingsTab}
        onTabChange={(t) => {
          setSettingsTab(t);
          if (t === "api") loadServerInfo();
        }}
        settings={settings}
        onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
        health={health}
        healthError={healthError}
        models={models}
        modelsError={modelsError}
        conversationCount={conversations.length}
        messageCount={conversations.reduce((n, c) => n + c.messages.length, 0)}
        onClearAll={() => {
          stop();
          setConversations([]);
          setActiveId(null);
          toast("All conversations cleared", "success");
        }}
        onExport={exportChats}
        onServerChange={loadServerInfo}
      />
      )}
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}

export function ChatApp(props: ChatAppProps) {
  return (
    <ToastProvider>
      <ChatAppInner {...props} />
    </ToastProvider>
  );
}
