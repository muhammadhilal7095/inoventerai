"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  HelpCircle,
  KeyRound,
  LogOut,
  Moon,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Search,
  Settings as SettingsIcon,
  SquarePen,
  Star,
  Sun,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type { Conversation } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LogoMark } from "./Logo";
import { IconButton } from "./IconButton";

interface Props {
  conversations: Conversation[];
  activeId: string | null;
  collapsed: boolean;
  mobileOpen: boolean;
  isDark: boolean;
  isDesktop: boolean;
  authEnabled: boolean;
  username: string;
  roleLabel: string;
  isAdmin: boolean;
  searchFocusSignal: number;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
  onNewChat: () => void;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onToggleSaved: (id: string) => void;
  onOpenSettings: (tab?: "ai" | "api" | "appearance" | "chat") => void;
  onOpenHelp: () => void;
  onToggleTheme: () => void;
  onSignOut: () => void;
}

function ConversationRow({
  conv,
  active,
  onSelect,
  onRename,
  onDelete,
  onToggleSaved,
}: {
  conv: Conversation;
  active: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
  onToggleSaved: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [title, setTitle] = useState(conv.title);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
        setConfirmDelete(false);
      }
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);

  function commitRename() {
    const t = title.trim();
    if (t && t !== conv.title) onRename(t);
    else setTitle(conv.title);
    setRenaming(false);
  }

  if (renaming) {
    return (
      <div className="flex items-center gap-1 rounded-lg bg-bg-muted px-2 py-1">
        <input
          ref={inputRef}
          value={title}
          maxLength={120}
          aria-label="Conversation name"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitRename();
            if (e.key === "Escape") {
              setTitle(conv.title);
              setRenaming(false);
            }
          }}
          className="h-8 min-w-0 flex-1 rounded-md bg-bg-elevated px-2 text-base text-fg outline-none ring-1 ring-accent lg:text-sm"
        />
        <IconButton label="Save name" size="sm" showTip={false} onMouseDown={(e) => e.preventDefault()} onClick={commitRename}>
          <Check className="h-4 w-4" />
        </IconButton>
      </div>
    );
  }

  return (
    <div ref={menuRef} className="group relative">
      <button
        type="button"
        onClick={onSelect}
        className={cn(
          "flex h-10 w-full items-center gap-2 rounded-xl pr-9 pl-3 text-left text-[15px] text-fg transition-colors",
          active ? "bg-bg-muted" : "hover:bg-bg-muted/70",
        )}
        aria-current={active ? "page" : undefined}
        title={conv.title}
      >
        {conv.saved && <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />}
        <span className="truncate">{conv.title}</span>
      </button>
      <button
        type="button"
        aria-label={`Options for ${conv.title}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((v) => !v)}
        className={cn(
          "absolute top-1/2 right-1 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-fg-muted hover:bg-bg-elevated hover:text-fg",
          menuOpen || active ? "opacity-100" : "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus:opacity-100",
        )}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {menuOpen && (
        <div role="menu" className="animate-pop absolute top-full right-1 z-30 mt-1 w-48 rounded-xl border border-border bg-bg-elevated p-1 shadow-float">
          {confirmDelete ? (
            <div className="p-2">
              <p className="mb-2 text-sm text-fg">Delete this chat?</p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="h-9 flex-1 rounded-lg bg-bg-muted text-sm font-medium text-fg"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete();
                  }}
                  className="h-9 flex-1 rounded-lg bg-danger text-sm font-medium text-white"
                >
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <>
              <MenuItem
                icon={<Star className={cn("h-4 w-4", conv.saved && "fill-amber-400 text-amber-400")} />}
                label={conv.saved ? "Remove from saved" : "Save chat"}
                onClick={() => {
                  setMenuOpen(false);
                  onToggleSaved();
                }}
              />
              <MenuItem
                icon={<Pencil className="h-4 w-4" />}
                label="Rename"
                onClick={() => {
                  setMenuOpen(false);
                  setTitle(conv.title);
                  setRenaming(true);
                }}
              />
              <MenuItem icon={<Trash2 className="h-4 w-4" />} label="Delete" danger onClick={() => setConfirmDelete(true)} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "flex h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors",
        danger ? "text-danger hover:bg-danger-soft" : "text-fg hover:bg-bg-muted",
      )}
    >
      {icon}
      {label}
    </button>
  );
}

function NavItem({
  icon,
  label,
  onClick,
  active,
  kbd,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  kbd?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-10 w-full items-center gap-3 rounded-xl px-3 text-[15px] text-fg transition-colors",
        active ? "bg-bg-muted" : "hover:bg-bg-muted/70",
      )}
    >
      <span className="text-fg-muted group-hover:text-fg">{icon}</span>
      <span className="flex-1 text-left">{label}</span>
      {kbd && <kbd className="hidden font-sans text-xs text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100 lg:inline">{kbd}</kbd>}
    </button>
  );
}

function initials(name: string): string {
  const parts = name.replace(/[._-]+/g, " ").trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase() || "U";
}

function ProfileMenu({
  username,
  roleLabel,
  isDark,
  authEnabled,
  onOpenSettings,
  onOpenHelp,
  onToggleTheme,
  onSignOut,
  compact,
  isAdmin,
}: {
  username: string;
  roleLabel: string;
  isAdmin: boolean;
  isDark: boolean;
  authEnabled: boolean;
  onOpenSettings: (tab?: "ai" | "api" | "appearance" | "chat") => void;
  onOpenHelp: () => void;
  onToggleTheme: () => void;
  onSignOut: () => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const act = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const avatar = (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#6f8be0] to-[#2b4bb4] text-xs font-semibold text-white">
      {initials(username)}
    </span>
  );

  return (
    <div ref={ref} className="relative">
      {compact ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="Account menu"
          aria-haspopup="menu"
          aria-expanded={open}
          className="rounded-full p-1 hover:bg-bg-muted"
        >
          {avatar}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={open}
          className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-bg-muted/70"
        >
          {avatar}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] leading-tight font-medium text-fg">{username}</span>
            <span className={cn("block truncate text-xs leading-tight", isAdmin ? "text-fg-subtle" : "font-medium text-accent")}>{roleLabel}</span>
          </span>
        </button>
      )}
      {open && (
        <div
          role="menu"
          className={cn(
            "animate-pop absolute bottom-full z-30 mb-2 w-60 rounded-2xl border border-border bg-bg-elevated p-1.5 shadow-float",
            compact ? "left-0" : "inset-x-0 w-auto",
          )}
        >
          {isAdmin && (
            <>
              <MenuItem icon={<SettingsIcon className="h-4 w-4" />} label="Settings" onClick={act(() => onOpenSettings("ai"))} />
              <MenuItem icon={<KeyRound className="h-4 w-4" />} label="API connection" onClick={act(() => onOpenSettings("api"))} />
            </>
          )}
          <MenuItem icon={<HelpCircle className="h-4 w-4" />} label="Help & about" onClick={act(onOpenHelp)} />
          <MenuItem
            icon={isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            label={isDark ? "Light mode" : "Dark mode"}
            onClick={act(onToggleTheme)}
          />
          {authEnabled && (
            <>
              <div className="my-1 h-px bg-border" />
              <MenuItem icon={<LogOut className="h-4 w-4" />} label="Sign out" onClick={act(onSignOut)} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <h3 className="px-3 pt-5 pb-2 text-[13px] font-medium text-fg-subtle">{children}</h3>;
}

export function Sidebar(props: Props) {
  const { conversations, activeId, collapsed, mobileOpen, isDark, isDesktop, searchFocusSignal } = props;
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const openSearch = () => {
    setSearchOpen(true);
    setTimeout(() => searchRef.current?.focus(), 50);
  };

  useEffect(() => {
    if (searchFocusSignal > 0) openSearch();
  }, [searchFocusSignal]);

  const sorted = useMemo(() => [...conversations].sort((a, b) => b.updatedAt - a.updatedAt), [conversations]);
  const q = query.trim().toLowerCase();
  const results = useMemo(
    () => (q ? sorted.filter((c) => c.title.toLowerCase().includes(q) || c.messages.some((m) => m.content.toLowerCase().includes(q))) : []),
    [sorted, q],
  );
  const saved = useMemo(() => sorted.filter((c) => c.saved), [sorted]);
  const recents = useMemo(() => sorted.filter((c) => !c.saved), [sorted]);

  const select = (id: string) => {
    props.onSelect(id);
    props.onCloseMobile();
  };
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
  const mod = isMac ? "⌘" : "Ctrl+";

  const rowProps = (c: Conversation) => ({
    conv: c,
    active: c.id === activeId,
    onSelect: () => select(c.id),
    onRename: (t: string) => props.onRename(c.id, t),
    onDelete: () => props.onDelete(c.id),
    onToggleSaved: () => props.onToggleSaved(c.id),
  });

  const profile = {
    username: props.username,
    roleLabel: props.roleLabel,
    isDark,
    authEnabled: props.authEnabled,
    onOpenSettings: props.onOpenSettings,
    onOpenHelp: props.onOpenHelp,
    onToggleTheme: props.onToggleTheme,
    onSignOut: props.onSignOut,
    isAdmin: props.isAdmin,
  };

  const panel = (
    <div className="flex h-full w-[min(86vw,300px)] flex-col bg-sidebar lg:w-[264px]">
      {/* Header: wordmark + search + collapse */}
      <div className="safe-top">
        <div className="flex h-14 items-center gap-1 pr-2 pl-4">
          <span className="flex flex-1 items-center gap-2">
            <LogoMark size={24} />
            <span className="text-[18px] font-semibold tracking-tight text-fg">Inoventra AI</span>
          </span>
          <IconButton label="Search chats" onClick={() => (searchOpen ? setSearchOpen(false) : openSearch())}>
            <Search className="h-5 w-5" />
          </IconButton>
          {isDesktop ? (
            <IconButton label="Close sidebar" onClick={props.onToggleCollapsed}>
              <PanelLeft className="h-5 w-5" />
            </IconButton>
          ) : (
            <IconButton label="Close sidebar" showTip={false} onClick={props.onCloseMobile}>
              <X className="h-5 w-5" />
            </IconButton>
          )}
        </div>
      </div>

      {/* Primary navigation */}
      <div className="space-y-0.5 px-2 pt-1">
        <NavItem
          icon={<SquarePen className="h-[18px] w-[18px]" />}
          label="New chat"
          active={activeId === null && !searchOpen}
          kbd={`${mod}⇧O`}
          onClick={() => {
            setSearchOpen(false);
            setQuery("");
            props.onNewChat();
            props.onCloseMobile();
          }}
        />
        <NavItem icon={<Search className="h-[18px] w-[18px]" />} label="Search chats" kbd={`${mod}K`} active={searchOpen} onClick={openSearch} />
        {props.isAdmin && (
          <NavItem icon={<Users className="h-[18px] w-[18px]" />} label="Admin portal" onClick={() => (window.location.href = "/admin")} />
        )}
      </div>

      {searchOpen && (
        <div className="animate-fade px-2 pt-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-fg-subtle" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQuery("");
                  setSearchOpen(false);
                }
              }}
              placeholder="Search chats…"
              aria-label="Search conversations"
              className="h-10 w-full rounded-xl border border-border bg-bg-elevated pr-3 pl-9 text-base text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none lg:text-sm"
            />
          </div>
        </div>
      )}

      {/* Lists */}
      <nav aria-label="Chat history" className="thin-scroll min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {q ? (
          <>
            <SectionLabel>Results</SectionLabel>
            {results.length ? (
              <div className="space-y-0.5">
                {results.map((c) => (
                  <ConversationRow key={c.id} {...rowProps(c)} />
                ))}
              </div>
            ) : (
              <p className="px-3 text-[15px] text-fg-subtle">No chats match your search.</p>
            )}
          </>
        ) : (
          <>
            <SectionLabel>Saved</SectionLabel>
            {saved.length ? (
              <div className="space-y-0.5">
                {saved.map((c) => (
                  <ConversationRow key={c.id} {...rowProps(c)} />
                ))}
              </div>
            ) : (
              <p className="px-3 text-[15px] text-fg-subtle/70">No saved chats</p>
            )}

            <SectionLabel>Recents</SectionLabel>
            {recents.length ? (
              <div className="space-y-0.5">
                {recents.map((c) => (
                  <ConversationRow key={c.id} {...rowProps(c)} />
                ))}
              </div>
            ) : (
              <p className="px-3 text-[15px] text-fg-subtle/70">{conversations.length ? "All chats are saved" : "No chats yet"}</p>
            )}
          </>
        )}
      </nav>

      {/* Account */}
      <div className="safe-bottom border-t border-border px-2 pt-2">
        <ProfileMenu {...profile} />
      </div>
    </div>
  );

  if (isDesktop) {
    if (!collapsed) return <aside className="h-full shrink-0 border-r border-border">{panel}</aside>;
    return (
      <aside className="flex h-full w-[60px] shrink-0 flex-col items-center gap-1 border-r border-border bg-sidebar py-2.5">
        <button type="button" onClick={props.onToggleCollapsed} aria-label="Open sidebar" className="mb-2 rounded-lg p-1.5 hover:bg-bg-muted">
          <LogoMark size={26} />
        </button>
        <IconButton label="Open sidebar" tipPosition="right" onClick={props.onToggleCollapsed}>
          <PanelLeft className="h-5 w-5" />
        </IconButton>
        <IconButton label="New chat" tipPosition="right" onClick={props.onNewChat}>
          <SquarePen className="h-5 w-5" />
        </IconButton>
        <IconButton
          label="Search chats"
          tipPosition="right"
          onClick={() => {
            props.onToggleCollapsed();
            openSearch();
          }}
        >
          <Search className="h-5 w-5" />
        </IconButton>
        {props.isAdmin && (
          <IconButton label="Admin portal" tipPosition="right" onClick={() => (window.location.href = "/admin")}>
            <Users className="h-5 w-5" />
          </IconButton>
        )}
        <div className="flex-1" />
        <ProfileMenu {...profile} compact />
      </aside>
    );
  }

  // Mobile & tablet: slide-in drawer
  return (
    <div className={cn("fixed inset-0 z-40", mobileOpen ? "pointer-events-auto" : "pointer-events-none")}>
      <div
        className={cn("absolute inset-0 bg-black/40 transition-opacity duration-200", mobileOpen ? "opacity-100" : "opacity-0")}
        onClick={props.onCloseMobile}
        aria-hidden="true"
      />
      <aside
        inert={!mobileOpen}
        aria-hidden={!mobileOpen}
        className={cn(
          "absolute top-0 left-0 shadow-float transition-transform duration-200 ease-out",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
        style={{ height: "var(--app-height, 100dvh)" }}
      >
        {panel}
      </aside>
    </div>
  );
}
