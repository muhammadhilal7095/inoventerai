import "server-only";
import OpenAI from "openai";

export interface PublicError {
  status: number;
  code: string;
  message: string;
  retryAfter?: number;
}

/**
 * Translate any thrown error into a safe, user-facing message.
 * Never leaks stack traces, keys or internal details.
 */
export function toPublicError(err: unknown): PublicError {
  if (err instanceof OpenAI.APIConnectionTimeoutError) {
    return { status: 504, code: "timeout", message: "The AI service took too long to respond. Please try again." };
  }
  if (err instanceof OpenAI.APIConnectionError) {
    return { status: 502, code: "connection", message: "Couldn't reach the AI service. Check the server's internet connection and try again." };
  }
  if (err instanceof OpenAI.AuthenticationError) {
    return { status: 502, code: "auth", message: "The server's OpenAI API key was rejected. Check OPENAI_API_KEY in your environment." };
  }
  if (err instanceof OpenAI.PermissionDeniedError) {
    return { status: 502, code: "permission", message: "Your OpenAI account doesn't have access to this model or feature." };
  }
  if (err instanceof OpenAI.NotFoundError) {
    return { status: 400, code: "model_not_found", message: "That model isn't available to your API key. Pick another model in Settings." };
  }
  if (err instanceof OpenAI.RateLimitError) {
    const raw = err.headers?.get?.("retry-after");
    const retryAfter = raw ? Number.parseInt(raw, 10) : undefined;
    const quota = /quota|billing/i.test(err.message);
    return {
      status: 429,
      code: quota ? "quota" : "rate_limited",
      message: quota
        ? "Your OpenAI account has run out of credit or hit its usage quota. Check billing at platform.openai.com."
        : "OpenAI is rate-limiting requests right now. Wait a moment and try again.",
      retryAfter: Number.isFinite(retryAfter) ? retryAfter : undefined,
    };
  }
  if (err instanceof OpenAI.BadRequestError) {
    const msg = err.message || "";
    if (/safety|moderation|content policy|not allowed by our/i.test(msg)) {
      return { status: 400, code: "content_blocked", message: "OpenAI's safety system declined this request. Try describing it differently." };
    }
    if (/context|too long|maximum.*tokens/i.test(msg)) {
      return { status: 400, code: "context_length", message: "This conversation is too long for the model. Start a new chat or shorten your message." };
    }
    return { status: 400, code: "bad_request", message: "The AI service rejected the request. Try adjusting the model or settings." };
  }
  if (err instanceof OpenAI.InternalServerError) {
    return { status: 502, code: "upstream", message: "The AI service had a temporary problem. Please try again." };
  }
  if (err instanceof Error && err.name === "AbortError") {
    return { status: 499, code: "aborted", message: "Generation stopped." };
  }
  return { status: 500, code: "internal", message: "Something went wrong while generating a response. Please try again." };
}

export function jsonError(e: PublicError): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (e.retryAfter) headers["Retry-After"] = String(e.retryAfter);
  return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status, headers });
}
