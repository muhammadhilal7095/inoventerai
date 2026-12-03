import OpenAI from "openai";
import type { ResponseCreateParamsStreaming, ResponseCreateParamsNonStreaming } from "openai/resources/responses/responses";
import { serverConfig, isModelAllowed, getRuntimeConfig } from "@/lib/server/config";
import { getOpenAI, isReasoningModel } from "@/lib/server/openai";
import { jsonError, toPublicError } from "@/lib/server/errors";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { authorize } from "@/lib/server/guard";
import { chatRequestSchema } from "@/lib/server/validation";
import { getUser } from "@/lib/server/users";
import { estimateTokens, getUserMonthTotal, recordUsage } from "@/lib/server/usage";
import type { StreamEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DEFAULT_INSTRUCTIONS =
  "You are a helpful, accurate and friendly AI assistant. Format answers with Markdown when it improves readability " +
  "(headings, lists, tables, fenced code blocks with a language tag). Use $...$ or $$...$$ for math.";

export async function POST(req: Request) {
  const auth = await authorize(req);
  if (auth.response) return auth.response;
  const isAdmin = auth.session.r === "admin";

  const rc = await getRuntimeConfig();
  if (!rc.isConfigured) {
    return jsonError({
      status: 503,
      code: "not_configured",
      message: isAdmin
        ? "No OpenAI API key is set. Add one in Settings → API or the Admin portal."
        : "The AI service isn't set up yet. Please ask the admin to add an API key.",
    });
  }

  const limit = rateLimit(isAdmin ? `chat:ip:${clientIp(req)}` : `chat:user:${auth.session.u}`, serverConfig.rateLimitPerMinute);
  if (!limit.ok) {
    return jsonError({
      status: 429,
      code: "rate_limited",
      message: `You're sending messages too quickly. Try again in ${limit.retryAfter}s.`,
      retryAfter: limit.retryAfter,
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError({ status: 400, code: "invalid_json", message: "The request body must be valid JSON." });
  }

  const parsed = chatRequestSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Invalid request.";
    return jsonError({ status: 400, code: "invalid_request", message });
  }
  const input = parsed.data;

  // Regular users get the admin-configured defaults: they can't pick models or change settings.
  if (!isAdmin) {
    input.model = undefined;
    input.instructions = undefined;
    input.temperature = undefined;
    input.maxOutputTokens = undefined;
    input.stream = true;
  }

  const model = input.model || rc.defaultModel;
  if (!isModelAllowed(model, rc.defaultModel)) {
    return jsonError({ status: 400, code: "model_not_allowed", message: `The model "${model}" isn't enabled on this server.` });
  }

  // Monthly token limit (users only; the admin is unlimited).
  const username = auth.session.u;
  if (!isAdmin) {
    const limitTokens = (await getUser(username))?.monthlyTokenLimit;
    if (limitTokens && (await getUserMonthTotal(username)) >= limitTokens) {
      return jsonError({
        status: 429,
        code: "monthly_limit",
        message: `You've reached your monthly limit of ${limitTokens.toLocaleString("en-US")} tokens. It resets at the start of next month. Ask the admin if you need more.`,
      });
    }
  }

  const instructions = input.instructions?.trim() || DEFAULT_INSTRUCTIONS;
  const inputChars = instructions.length + input.messages.reduce((n, m) => n + m.content.length, 0);
  const base = {
    model,
    instructions,
    input: input.messages.map((m) => ({ role: m.role, content: m.content })),
    max_output_tokens: input.maxOutputTokens,
    store: false,
    ...(input.temperature !== undefined && !isReasoningModel(model) ? { temperature: input.temperature } : {}),
  };

  const client = getOpenAI(rc.apiKey);

  /** Retry once without sampling params if the model rejects them. */
  async function withParamFallback<T>(fn: (params: typeof base) => Promise<T>): Promise<T> {
    try {
      return await fn(base);
    } catch (err) {
      if (err instanceof OpenAI.BadRequestError && /temperature|unsupported parameter/i.test(err.message) && "temperature" in base) {
        const { temperature: _omit, ...rest } = base as typeof base & { temperature?: number };
        void _omit;
        return fn(rest as typeof base);
      }
      throw err;
    }
  }

  // ── Non-streaming mode: one request, delivered in the same NDJSON envelope ──
  if (!input.stream) {
    try {
      const response = await withParamFallback((p) =>
        client.responses.create({ ...p, stream: false } as ResponseCreateParamsNonStreaming, { signal: req.signal }),
      );
      if (response.usage) void recordUsage(username, response.usage.input_tokens, response.usage.output_tokens);
      else void recordUsage(username, estimateTokens(inputChars), estimateTokens((response.output_text ?? "").length), true);
      const events: StreamEvent[] = [
        { type: "meta", model: response.model ?? model },
        { type: "delta", text: response.output_text ?? "" },
        {
          type: "done",
          incomplete: response.status === "incomplete",
          reason: response.incomplete_details?.reason ?? undefined,
          usage: response.usage ? { input: response.usage.input_tokens, output: response.usage.output_tokens } : undefined,
        },
      ];
      return new Response(events.map((e) => JSON.stringify(e)).join("\n") + "\n", {
        headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
      });
    } catch (err) {
      const pub = toPublicError(err);
      if (pub.code === "internal") console.error("[chat] generation failed:", err);
      return jsonError(pub);
    }
  }

  // ── Streaming mode ──
  let upstream: AsyncIterable<OpenAI.Responses.ResponseStreamEvent>;
  try {
    upstream = await withParamFallback((p) =>
      client.responses.create({ ...p, stream: true } as ResponseCreateParamsStreaming, { signal: req.signal }),
    );
  } catch (err) {
    const pub = toPublicError(err);
    if (pub.code === "internal") console.error("[chat] failed to start stream:", err);
    return jsonError(pub);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: StreamEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      send({ type: "meta", model });
      let finished = false;
      let usage: { input: number; output: number } | null = null;
      let outputChars = 0;
      try {
        for await (const event of upstream) {
          switch (event.type) {
            case "response.output_text.delta":
              if (event.delta) {
                outputChars += event.delta.length;
                send({ type: "delta", text: event.delta });
              }
              break;
            case "response.completed":
            case "response.incomplete": {
              const r = event.response;
              if (r.usage) usage = { input: r.usage.input_tokens, output: r.usage.output_tokens };
              send({
                type: "done",
                incomplete: event.type === "response.incomplete",
                reason: r.incomplete_details?.reason ?? undefined,
                usage: r.usage ? { input: r.usage.input_tokens, output: r.usage.output_tokens } : undefined,
              });
              finished = true;
              break;
            }
            case "response.failed":
              send({
                type: "error",
                code: event.response.error?.code ?? "failed",
                message: "The AI service couldn't complete this response. Please try again.",
              });
              finished = true;
              break;
            case "error":
              send({ type: "error", code: event.code ?? "stream_error", message: "The response stream was interrupted. Please try again." });
              finished = true;
              break;
          }
        }
        if (!finished) send({ type: "done" });
      } catch (err) {
        if (!req.signal.aborted) {
          const pub = toPublicError(err);
          if (pub.code === "internal") {
            console.error("[chat] stream error:", err);
            pub.code = "interrupted";
            pub.message = "The connection to the AI service was interrupted. The partial answer is kept. Try Regenerate.";
          }
          try {
            send({ type: "error", code: pub.code, message: pub.message });
          } catch {
            /* client already gone */
          }
        }
      } finally {
        // Exact counts from OpenAI when available; an estimate for stopped/interrupted answers.
        if (usage) void recordUsage(username, usage.input, usage.output);
        else if (outputChars > 0) void recordUsage(username, estimateTokens(inputChars), estimateTokens(outputChars), true);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      // Client disconnected — the request signal aborts the upstream call.
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
