export type Role = "user" | "assistant";

export interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  createdAt: number;
  /** Model that produced an assistant message. */
  model?: string;
  /** Error shown in place of / below an assistant message. */
  error?: string;
  /** True when the model stopped early (e.g. output token limit). */
  incomplete?: boolean;
  /** Set on assistant messages that are generated images (or are being generated). */
  image?: GeneratedImage;
}

export type ImageSize = "1024x1024" | "1536x1024" | "1024x1536";

export interface GeneratedImage {
  prompt: string;
  size: ImageSize;
  /** Served path (/api/images/<id>) once ready. */
  url?: string;
  model?: string;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
  saved?: boolean;
}

export type ThemePreference = "light" | "dark" | "system";

export interface Settings {
  model: string; // "" = server default
  systemPrompt: string;
  temperature: number;
  useTemperature: boolean;
  maxOutputTokens: number; // 0 = model default
  stream: boolean;
  theme: ThemePreference;
  enterToSend: boolean;
}

/** Shape of each NDJSON line streamed by /api/chat. */
export type StreamEvent =
  | { type: "meta"; model: string }
  | { type: "delta"; text: string }
  | { type: "done"; incomplete?: boolean; reason?: string; usage?: { input: number; output: number } }
  | { type: "error"; code: string; message: string };

export interface HealthInfo {
  configured: boolean;
  keySource: "admin" | "env" | "none";
  defaultModel: string;
  allowedModels: string[];
  authEnabled: boolean;
  rateLimitPerMinute: number;
  imagesEnabled: boolean;
  username: string;
  role: "admin" | "user";
}
