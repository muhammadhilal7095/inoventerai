import "server-only";
import type { ResponseInput, ResponseInputContent } from "openai/resources/responses/responses";
import type { Session } from "./session";
import { readUpload } from "./uploads-store";
import { readImage } from "./images-store";

export interface AttachmentRef {
  id: string;
  source: "upload" | "generated";
}
export interface InMessage {
  role: "user" | "assistant";
  content: string;
  attachments?: AttachmentRef[];
}

const MAX_TEXT_FILE_CHARS = 200_000;
const MAX_TOTAL_BYTES = 60 * 1024 * 1024;

export class AttachmentError extends Error {}

/**
 * Turns chat messages into Responses API input. Attachments are loaded from disk
 * (only the owner's, or any for the admin) and inlined as images, PDFs or text.
 */
export async function buildInput(messages: InMessage[], session: Session): Promise<{ input: ResponseInput; attachmentChars: number }> {
  let totalBytes = 0;
  let attachmentChars = 0;
  const input: ResponseInput = [];
  const canRead = (owner: string) => owner === session.u || session.r === "admin";

  for (const m of messages) {
    if (m.role === "assistant" || !m.attachments?.length) {
      input.push({ role: m.role, content: m.content });
      continue;
    }
    const parts: ResponseInputContent[] = [];
    for (const att of m.attachments) {
      if (att.source === "generated") {
        const img = await readImage(att.id);
        if (!img || !canRead(img.meta.owner)) {
          parts.push({ type: "input_text", text: "[An attached image is no longer available.]" });
          continue;
        }
        totalBytes += img.data.length;
        parts.push({ type: "input_image", detail: "auto", image_url: `data:${img.mime};base64,${img.data.toString("base64")}` });
        continue;
      }
      const up = await readUpload(att.id);
      if (!up || !canRead(up.meta.owner)) {
        parts.push({ type: "input_text", text: "[An attached file is no longer available.]" });
        continue;
      }
      totalBytes += up.data.length;
      if (up.meta.kind === "image") {
        parts.push({ type: "input_image", detail: "auto", image_url: `data:${up.meta.mime};base64,${up.data.toString("base64")}` });
      } else if (up.meta.kind === "pdf") {
        parts.push({ type: "input_file", filename: up.meta.name, file_data: `data:application/pdf;base64,${up.data.toString("base64")}` });
      } else {
        let text = up.data.toString("utf8");
        if (text.length > MAX_TEXT_FILE_CHARS) text = text.slice(0, MAX_TEXT_FILE_CHARS) + "\n…[file truncated]";
        attachmentChars += text.length;
        parts.push({ type: "input_text", text: `Attached file "${up.meta.name}":\n\`\`\`\n${text}\n\`\`\`` });
      }
    }
    if (totalBytes > MAX_TOTAL_BYTES) {
      throw new AttachmentError("The attached files in this chat are too large altogether. Start a new chat or attach fewer files.");
    }
    parts.push({ type: "input_text", text: m.content.trim() || "Please look at the attached file(s)." });
    input.push({ role: "user", content: parts });
  }
  return { input, attachmentChars };
}
