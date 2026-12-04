import type { Attachment } from "./types";

export const MAX_ATTACHMENTS = 10;
const MAX_SIDE = 2048;

/** Shrinks large photos in the browser before upload (faster upload, fewer tokens). GIFs are kept as-is. */
async function shrinkImage(file: File): Promise<Blob> {
  if (file.type === "image/gif" || typeof createImageBitmap === "undefined") return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 4 * 1024 * 1024) {
      bmp.close();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.9));
    return blob ?? file;
  } catch {
    return file;
  }
}

export class UploadError extends Error {}

/** Uploads one file and returns it as a message attachment. */
export async function uploadFile(file: File | Blob, name?: string): Promise<Attachment> {
  const fileName = name ?? (file instanceof File ? file.name : "file");
  const body = file.type.startsWith("image/") ? await shrinkImage(file as File) : file;
  const form = new FormData();
  form.append("file", body, fileName);
  let res: Response;
  try {
    res = await fetch("/api/uploads", { method: "POST", body: form });
  } catch {
    throw new UploadError("Couldn't upload. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.location.href = "/login";
  if (!res.ok) throw new UploadError(data?.error?.message ?? `Upload failed (${res.status}).`);
  return { id: data.id, source: "upload", kind: data.kind, name: data.name, url: data.url, size: data.size };
}

export const ACCEPT_FILES =
  "image/png,image/jpeg,image/webp,image/gif,application/pdf,.txt,.md,.csv,.tsv,.json,.jsonl,.xml,.yaml,.yml,.toml,.ini,.log,.html,.htm,.css,.scss,.js,.jsx,.ts,.tsx,.mjs,.cjs,.py,.rb,.php,.java,.kt,.swift,.go,.rs,.c,.h,.cpp,.hpp,.cs,.sql,.sh,.r,.dart,.vue,.svelte,.tex,.srt,.vtt";
