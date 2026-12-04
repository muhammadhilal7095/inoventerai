import OpenAI from "openai";
import type { ResponseCreateParamsStreaming, ResponseCreateParamsNonStreaming } from "openai/resources/responses/responses";
import { serverConfig, isModelAllowed, getRuntimeConfig } from "@/lib/server/config";
import { getOpenAI, isReasoningModel } from "@/lib/server/openai";
import { jsonError, toPublicError } from "@/lib/server/errors";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { authorize } from "@/lib/server/guard";
import { chatRequestSchema } from "@/lib/server/validation";
import { estimateTokens, recordUsage } from "@/lib/server/usage";
import { monthlyLimitResponse } from "@/lib/server/limits";
import { AttachmentError, buildInput } from "@/lib/server/chat-input";
import { createImage, IMAGE_TOOL, IMAGE_TOOL_INSTRUCTIONS, isPublicError } from "@/lib/server/image-tool";
import type { StreamEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DEEP_RESEARCH_INSTRUCTIONS =
  "\n\nDEEP RESEARCH MODE: Act as a careful research analyst. Search the web with several different queries, " +
  "compare and cross-check sources, and prefer recent, authoritative ones. Then write a detailed, well-structured report: " +
  "a short executive summary, sections with headings, key findings with numbers and dates where relevant, any disagreements " +
  "between sources, and a final 'Sources' list. Cite sources inline as Markdown links.";

const WEB_SEARCH_INSTRUCTIONS =
  "\n\nWeb search is available. Use it for anything recent or factual you are not sure about, and cite sources as Markdown links.";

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
  const overLimit = await monthlyLimitResponse(auth.session);
  if (overLimit) return overLimit;

  const deep = Boolean(input.deepResearch);
  const useSearch = deep || Boolean(input.webSearch);
  const useThinking = deep || Boolean(input.thinking);
  const useImageTool = serverConfig.imagesEnabled && !deep;
  const instructions =
    (input.instructions?.trim() || DEFAULT_INSTRUCTIONS) +
    (deep ? DEEP_RESEARCH_INSTRUCTIONS : useSearch ? WEB_SEARCH_INSTRUCTIONS : "") +
    (useImageTool ? IMAGE_TOOL_INSTRUCTIONS : "");

  let built: Awaited<ReturnType<typeof buildInput>>;
  try {
    built = await buildInput(input.messages, auth.session);
  } catch (e) {
    if (e instanceof AttachmentError) return jsonError({ status: 413, code: "attachments_too_large", message: e.message });
    console.error("[chat] reading attachments failed:", e);
    return jsonError({ status: 500, code: "attachments", message: "Couldn't read the attached files. Please attach them again." });
  }
  const inputChars = instructions.length + built.attachmentChars + input.messages.reduce((n, m) => n + m.content.length, 0);

  const base = {
    model,
    instructions,
    input: built.input,
    max_output_tokens: input.maxOutputTokens,
    store: false,
    ...(input.temperature !== undefined && !isReasoningModel(model) && !useThinking ? { temperature: input.temperature } : {}),
    ...(useSearch || useImageTool
      ? {
          tools: [
            ...(useSearch ? [{ type: "web_search" as const, search_context_size: deep ? ("high" as const) : ("medium" as const) }] : []),
            ...(useImageTool ? [IMAGE_TOOL] : []),
          ],
        }
      : {}),
    ...(useThinking ? { reasoning: { effort: "high" as const, summary: "auto" as const } } : {}),
  };

  const client = getOpenAI(rc.apiKey);

  /** Runs the model's generate_image call and returns the events to send. */
  async function runImageCall(args: string): Promise<StreamEvent[]> {
    let parsed: { prompt?: unknown; size?: unknown } = {};
    try {
      parsed = JSON.parse(args || "{}");
    } catch {
      /* fall through with empty prompt */
    }
    const prompt = typeof parsed.prompt === "string" ? parsed.prompt : "";
    try {
      const img = await createImage(auth.session!, req, rc.apiKey, prompt, typeof parsed.size === "string" ? parsed.size : "1024x1024", req.signal);
      return [{ type: "image", url: img.url, prompt: prompt.slice(0, 4000), size: img.size, model: img.model }];
    } catch (e) {
      if (req.signal.aborted) return [];
      return [{ type: "error", code: isPublicError(e) ? e.code : "image_failed", message: isPublicError(e) ? e.message : "Couldn't create the image. Please try again." }];
    }
  }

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
      // Models without reasoning controls: answer anyway, without the "Thinking" setting.
      if (err instanceof OpenAI.BadRequestError && /reasoning/i.test(err.message) && "reasoning" in base) {
        const { reasoning: _omit, ...rest } = base as typeof base & { reasoning?: unknown };
        void _omit;
        return fn(rest as typeof base);
      }
      if (err instanceof OpenAI.BadRequestError && /web_search|tool/i.test(err.message) && "tools" in base) {
        throw Object.assign(new Error("web_search_unsupported"), { publicMessage: `Web search isn't available for the model "${model}".` });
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
      const events: StreamEvent[] = [{ type: "meta", model: response.model ?? model }];
      for (const item of response.output ?? []) {
        if (item.type === "reasoning") for (const sm of item.summary ?? []) events.push({ type: "reasoning", text: sm.text + "\n\n" });
        if (item.type === "message")
          for (const c of item.content)
            if (c.type === "output_text")
              for (const a of c.annotations ?? []) if (a.type === "url_citation") events.push({ type: "source", url: a.url, title: a.title });
      }
      const imageCall = (response.output ?? []).find((o) => o.type === "function_call" && o.name === "generate_image");
      if (imageCall && imageCall.type === "function_call") {
        const sizeArg = (() => {
          try {
            return JSON.parse(imageCall.arguments).size;
          } catch {
            return undefined;
          }
        })();
        events.push({ type: "image_pending", size: sizeArg === "1536x1024" || sizeArg === "1024x1536" ? sizeArg : "1024x1024" });
        events.push(...(await runImageCall(imageCall.arguments)));
      }
      events.push(
        { type: "delta", text: response.output_text ?? "" },
        {
          type: "done",
          incomplete: response.status === "incomplete",
          reason: response.incomplete_details?.reason ?? undefined,
          usage: response.usage ? { input: response.usage.input_tokens, output: response.usage.output_tokens } : undefined,
        },
      );
      return new Response(events.map((e) => JSON.stringify(e)).join("\n") + "\n", {
        headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
      });
    } catch (err) {
      if (err instanceof Error && "publicMessage" in err) return jsonError({ status: 400, code: "tool_unsupported", message: String(err.publicMessage) });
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
    if (err instanceof Error && "publicMessage" in err) return jsonError({ status: 400, code: "tool_unsupported", message: String(err.publicMessage) });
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
      const sentSources = new Set<string>();
      let imageArgs: string | null = null;
      const sendSource = (url: string, title: string) => {
        if (!url || sentSources.has(url)) return;
        sentSources.add(url);
        send({ type: "source", url, title: title || url });
      };
      try {
        for await (const event of upstream) {
          switch (event.type) {
            case "response.web_search_call.in_progress":
            case "response.web_search_call.searching":
              send({ type: "status", status: "searching" });
              break;
            case "response.web_search_call.completed":
              send({ type: "status", status: "searched" });
              break;
            case "response.output_item.added":
              if (event.item.type === "function_call" && event.item.name === "generate_image") send({ type: "image_pending", size: "1024x1024" });
              break;
            case "response.output_item.done":
              if (event.item.type === "function_call" && event.item.name === "generate_image") {
                imageArgs = event.item.arguments;
                try {
                  const size = JSON.parse(imageArgs).size;
                  if (size === "1536x1024" || size === "1024x1536") send({ type: "image_pending", size });
                } catch {
                  /* keep the default size */
                }
              }
              break;
            case "response.reasoning_summary_text.delta":
              if (event.delta) send({ type: "reasoning", text: event.delta });
              break;
            case "response.reasoning_summary_part.done":
              send({ type: "reasoning", text: "\n\n" });
              break;
            case "response.output_text.annotation.added": {
              const a = event.annotation as { type?: string; url?: string; title?: string };
              if (a?.type === "url_citation" && a.url) sendSource(a.url, a.title ?? "");
              break;
            }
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
              // Collect any citations the stream didn't announce one by one.
              for (const item of r.output ?? [])
                if (item.type === "message")
                  for (const c of item.content)
                    if (c.type === "output_text") for (const a of c.annotations ?? []) if (a.type === "url_citation") sendSource(a.url, a.title);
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
        // The model asked for a picture: create it now (the user sees "Creating image…" meanwhile).
        if (imageArgs !== null && !req.signal.aborted) for (const e of await runImageCall(imageArgs)) send(e);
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
