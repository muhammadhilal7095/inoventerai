import type { Conversation, Settings } from "./types";

export const CONV_KEY = "lumina.conversations.v1";

/** Admin keeps the original key; each user gets their own key in this browser. */
export function conversationsKey(role: "admin" | "user", username: string): string {
  return role === "admin" ? CONV_KEY : `${CONV_KEY}.user.${username.toLowerCase()}`;
}
const SETTINGS_KEY = "lumina.settings";

export const DEFAULT_SETTINGS: Settings = {
  model: "",
  systemPrompt: "",
  temperature: 0.7,
  useTemperature: false,
  maxOutputTokens: 0,
  stream: true,
  theme: "light",
  enterToSend: true,
};

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function loadConversations(key = CONV_KEY): Conversation[] {
  const raw = safeGet(key);
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter((c) => c && typeof c.id === "string" && Array.isArray(c.messages));
  } catch {
    return [];
  }
}

export function saveConversations(list: Conversation[], key = CONV_KEY): string | null {
  try {
    localStorage.setItem(key, JSON.stringify(list));
    return null;
  } catch (e) {
    return e instanceof DOMException && e.name === "QuotaExceededError"
      ? "Browser storage is full. Delete some old conversations to keep saving history."
      : "Couldn't save chat history in this browser.";
  }
}

export function loadSettings(): Settings {
  const raw = safeGet(SETTINGS_KEY);
  if (!raw) return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}
