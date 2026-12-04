import "server-only";
import type { FunctionTool } from "openai/resources/responses/responses";
import type { Session } from "./session";
import { serverConfig } from "./config";
import { getOpenAI } from "./openai";
import { toPublicError, type PublicError } from "./errors";
import { clientIp, rateLimit } from "./rate-limit";
import { estimateTokens, recordUsage } from "./usage";
import { saveImage } from "./images-store";
import { storageFailureMessage } from "./storage";

export const IMAGE_SIZES = ["1024x1024", "1536x1024", "1024x1536"] as const;
export type ToolImageSize = (typeof IMAGE_SIZES)[number];

/** Lets the chat model create pictures itself, whatever words or language the user uses. */
export const IMAGE_TOOL: FunctionTool = {
  type: "function",
  name: "generate_image",
  description:
    "Create a picture (photo, drawing, illustration, logo, poster, banner, icon, wallpaper, artwork…). " +
    "Call this whenever the user wants an image made or changed, in any language or spelling, including short requests " +
    "like 'cat picture' or follow-ups that describe what the picture should show. Never draw ASCII art instead.",
  strict: true,
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["prompt", "size"],
    properties: {
      prompt: {
        type: "string",
        description: "A detailed English description of the image: subject, setting, style, colors, mood, and any text it must contain.",
      },
      size: {
        type: "string",
        enum: [...IMAGE_SIZES],
        description: "1024x1024 square (default), 1536x1024 landscape/wide/banner, 1024x1536 portrait/tall/poster/phone wallpaper.",
      },
    },
  },
};

export const IMAGE_TOOL_INSTRUCTIONS =
  "\n\nYou can create images with the generate_image tool. When the user asks for any kind of picture, call it right away " +
  "(ask a question only if the request is truly unclear). Do not describe the image in text or draw ASCII art instead. " +
  "After the tool runs, the picture is shown to the user automatically; you don't need to say anything else.";

export interface ImageResult {
  url: string;
  size: ToolImageSize;
  model: string;
}

/** Generates one image, stores it for the user and records usage. Throws a PublicError on failure. */
export async function createImage(
  session: Session,
  req: Request,
  apiKey: string,
  prompt: string,
  size: string,
  signal?: AbortSignal,
): Promise<ImageResult> {
  const fail = (e: PublicError): never => {
    throw e;
  };
  if (!serverConfig.imagesEnabled) fail({ status: 403, code: "images_disabled", message: "Image generation is turned off on this portal." });
  const limit = rateLimit(session.r === "admin" ? `img:ip:${clientIp(req)}` : `img:user:${session.u}`, 6);
  if (!limit.ok) fail({ status: 429, code: "rate_limited", message: `You're creating images too quickly. Try again in ${limit.retryAfter}s.` });

  const text = prompt.trim().slice(0, 4000);
  if (!text) fail({ status: 400, code: "invalid_request", message: "Describe the image you want to create." });
  const finalSize: ToolImageSize = (IMAGE_SIZES as readonly string[]).includes(size) ? (size as ToolImageSize) : "1024x1024";
  const model = serverConfig.imageModel;

  let b64: string | undefined;
  let usage: { input: number; output: number } | null = null;
  try {
    const res = await getOpenAI(apiKey).images.generate(
      { model, prompt: text, size: finalSize, n: 1, output_format: "webp", output_compression: 90 },
      { signal, timeout: 240_000, maxRetries: 1 },
    );
    b64 = res.data?.[0]?.b64_json ?? undefined;
    if (res.usage) usage = { input: res.usage.input_tokens, output: res.usage.output_tokens };
  } catch (err) {
    const pub = toPublicError(err);
    if (pub.code === "internal") console.error("[images] generation failed:", err);
    if (pub.code === "model_not_found") {
      pub.message = `The image model "${model}" isn't available to this API key. Set OPENAI_IMAGE_MODEL to one your account can use.`;
    }
    throw pub;
  }
  if (!b64) fail({ status: 502, code: "no_image", message: "The AI service didn't return an image. Please try again." });

  void recordUsage(session.u, usage?.input ?? estimateTokens(text.length), usage?.output ?? 0, !usage);
  try {
    const meta = await saveImage(Buffer.from(b64!, "base64"), { owner: session.u, prompt: text, size: finalSize, model, ext: "webp" });
    return { url: `/api/images/${meta.id}`, size: finalSize, model };
  } catch (e) {
    console.error("[images] saving failed:", e);
    throw { status: 500, code: "storage", message: storageFailureMessage(e) } satisfies PublicError;
  }
}

export function isPublicError(e: unknown): e is PublicError {
  return typeof e === "object" && e !== null && "status" in e && "message" in e && "code" in e;
}
