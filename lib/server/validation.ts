import "server-only";
import { z } from "zod";

export const LIMITS = {
  maxMessages: 200,
  maxMessageChars: 100_000,
  maxTotalChars: 400_000,
  maxSystemChars: 8_000,
  maxOutputTokens: 128_000,
};

const modelName = z
  .string()
  .trim()
  .max(100)
  .regex(/^[A-Za-z0-9._:\-/]+$/, "Invalid model name");

export const chatRequestSchema = z
  .object({
    messages: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          content: z.string().max(LIMITS.maxMessageChars, "A message is too long (100,000 characters max)."),
          attachments: z
            .array(z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{20,64}$/), source: z.enum(["upload", "generated"]) }))
            .max(10, "Attach at most 10 files per message.")
            .optional(),
        }),
      )
      .min(1, "Send at least one message.")
      .max(LIMITS.maxMessages, "This conversation is too long. Start a new chat."),
    model: modelName.optional().or(z.literal("")),
    instructions: z.string().max(LIMITS.maxSystemChars, "System instructions are too long (8,000 characters max).").optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxOutputTokens: z.number().int().min(16).max(LIMITS.maxOutputTokens).optional(),
    stream: z.boolean().optional().default(true),
    webSearch: z.boolean().optional(),
    thinking: z.boolean().optional(),
    deepResearch: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    const last = val.messages[val.messages.length - 1];
    if (!last) return;
    if (last.role !== "user" || (!last.content.trim() && !last.attachments?.length)) {
      ctx.addIssue({ code: "custom", message: "The last message must be a non-empty prompt." });
    }
    const total = val.messages.reduce((n, m) => n + m.content.length, 0);
    if (total > LIMITS.maxTotalChars) {
      ctx.addIssue({ code: "custom", message: "This conversation is too long. Start a new chat to continue." });
    }
  });

export type ChatRequest = z.infer<typeof chatRequestSchema>;
