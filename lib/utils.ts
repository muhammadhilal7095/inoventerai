export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

export function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function titleFromPrompt(prompt: string): string {
  const clean = prompt.replace(/\s+/g, " ").trim();
  if (!clean) return "New chat";
  return clean.length > 48 ? clean.slice(0, 48).trimEnd() + "…" : clean;
}

export type DateGroup = "Today" | "Yesterday" | "Previous 7 days" | "Previous 30 days" | "Older";

export function dateGroup(ts: number, now = Date.now()): DateGroup {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const day = 86_400_000;
  if (ts >= startOfToday.getTime()) return "Today";
  if (ts >= startOfToday.getTime() - day) return "Yesterday";
  if (ts >= startOfToday.getTime() - 7 * day) return "Previous 7 days";
  if (ts >= startOfToday.getTime() - 30 * day) return "Previous 30 days";
  return "Older";
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Clipboard write with a fallback for insecure contexts (e.g. phone on LAN over http). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/**
 * True for prompts that clearly ask for a picture, e.g. "create an image of…",
 * "draw a cat", "make a logo for my bakery", "ek tasveer banao". Questions like
 * "how do I create a logo?" don't match (the request must lead the sentence).
 */
export function looksLikeImageRequest(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (/^\/(image|img|imagine)\b/.test(t)) return true;
  const english =
    /^(please\s+|can you\s+|could you\s+|pls\s+)?(generate|create|make|draw|design|paint|render|illustrate|sketch|produce|give me)\s+(me\s+)?(an?\s+|the\s+|some\s+)?([\w'-]+\s+){0,3}(image|images|picture|pictures|pic|photo|photograph|logo|poster|illustration|drawing|banner|wallpaper|artwork|icon|thumbnail|portrait|painting|sticker|flyer)\b/;
  const urdu = /\b(image|tasveer|tasweer|picture|pic|photo|logo|poster|banner)\b.*\b(banao|bana do|bana den|bnao|bna do|generate karo|create karo)\b/;
  return english.test(t) || urdu.test(t) || /^draw\s+/.test(t);
}
