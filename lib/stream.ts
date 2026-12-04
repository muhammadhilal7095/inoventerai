import type { StreamEvent } from "./types";

export interface ChatPayload {
  messages: { role: "user" | "assistant"; content: string; attachments?: { id: string; source: "upload" | "generated" }[] }[];
  webSearch?: boolean;
  thinking?: boolean;
  deepResearch?: boolean;
  model?: string;
  instructions?: string;
  temperature?: number;
  maxOutputTokens?: number;
  stream: boolean;
}

export class ChatError extends Error {
  constructor(
    message: string,
    public code: string,
  ) {
    super(message);
  }
}

/**
 * POSTs to /api/chat and parses the NDJSON event stream.
 * Calls `onEvent` for every event; throws ChatError for request-level failures.
 */
export async function streamChat(payload: ChatPayload, onEvent: (e: StreamEvent) => void, signal: AbortSignal) {
  let res: Response;
  try {
    res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new ChatError(
      typeof navigator !== "undefined" && !navigator.onLine
        ? "You're offline. Reconnect to the internet to get AI responses."
        : "Couldn't reach the server. Check your connection and try again.",
      "network",
    );
  }

  if (!res.ok || !res.body) {
    let message = `Request failed (${res.status}).`;
    let code = "http_" + res.status;
    try {
      const data = await res.json();
      if (data?.error?.message) message = data.error.message;
      if (data?.error?.code) code = data.error.code;
    } catch {
      /* non-JSON */
    }
    if (res.status === 401 && typeof window !== "undefined") window.location.href = "/login";
    throw new ChatError(message, code);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      try {
        onEvent(JSON.parse(line) as StreamEvent);
      } catch {
        /* skip malformed line */
      }
    }
  }
  const rest = buffer.trim();
  if (rest) {
    try {
      onEvent(JSON.parse(rest) as StreamEvent);
    } catch {
      /* ignore */
    }
  }
}
