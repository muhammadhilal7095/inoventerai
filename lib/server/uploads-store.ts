import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { DATA_DIR } from "./storage";
import { dbListMeta, dbReadBlob, dbSaveBlob, isDbEnabled } from "./blob-store";

/**
 * Files users attach to messages (photos, sketches, PDFs, text/code files),
 * stored in DATA_DIR/uploads as <id>.<ext> plus <id>.json. Every read checks the owner.
 */
const DIR = path.join(DATA_DIR, "uploads");
const ID_RE = /^[A-Za-z0-9_-]{20,64}$/;

export type UploadKind = "image" | "pdf" | "text";

export interface UploadMeta {
  id: string;
  owner: string;
  kind: UploadKind;
  name: string;
  mime: string;
  ext: string;
  size: number;
  createdAt: number;
}

export const UPLOAD_LIMITS = { image: 20 * 1024 * 1024, pdf: 32 * 1024 * 1024, text: 2 * 1024 * 1024 };

const TEXT_EXT = new Set([
  "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "xml", "yaml", "yml", "toml", "ini", "log", "html", "htm", "css", "scss",
  "js", "jsx", "ts", "tsx", "mjs", "cjs", "py", "rb", "php", "java", "kt", "swift", "go", "rs", "c", "h", "cpp", "hpp", "cs", "sql", "sh",
  "bash", "zsh", "ps1", "bat", "r", "dart", "vue", "svelte", "env", "gitignore", "dockerfile", "tex", "srt", "vtt",
]);

/** Detects the kind from the bytes (not just the file name). Returns null for unsupported files. */
export function detectKind(name: string, data: Buffer): { kind: UploadKind; mime: string; ext: string } | null {
  const b = data;
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { kind: "image", mime: "image/png", ext: "png" };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: "image", mime: "image/jpeg", ext: "jpg" };
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return { kind: "image", mime: "image/webp", ext: "webp" };
  if (b.length > 6 && b.toString("ascii", 0, 3) === "GIF") return { kind: "image", mime: "image/gif", ext: "gif" };
  if (b.length > 4 && b.toString("ascii", 0, 4) === "%PDF") return { kind: "pdf", mime: "application/pdf", ext: "pdf" };
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  const isNamedText = TEXT_EXT.has(ext) || !name.includes(".");
  // Text: valid UTF-8 without NUL bytes.
  if (isNamedText && !b.subarray(0, 8192).includes(0)) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(b);
      return { kind: "text", mime: "text/plain; charset=utf-8", ext: "txt" };
    } catch {
      return null;
    }
  }
  return null;
}

export function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[\u0000-\u001f"<>|*?]/g, "").slice(0, 120) || "file";
}

export async function saveUpload(data: Buffer, meta: Omit<UploadMeta, "id" | "createdAt" | "size">): Promise<UploadMeta> {
  const id = randomBytes(18).toString("base64url");
  const full: UploadMeta = { ...meta, id, size: data.length, createdAt: Date.now() };
  if (isDbEnabled()) {
    await dbSaveBlob("uploads", id, meta.owner, full, data, full.createdAt);
    return full;
  }
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(path.join(DIR, `${id}.${meta.ext}`), data, { mode: 0o600 });
  await fs.writeFile(path.join(DIR, `${id}.json`), JSON.stringify(full), { mode: 0o600 });
  return full;
}

export async function readUpload(id: string): Promise<{ meta: UploadMeta; data: Buffer } | null> {
  if (!ID_RE.test(id)) return null;
  if (isDbEnabled()) return dbReadBlob<UploadMeta>("uploads", id);
  try {
    const meta = JSON.parse(await fs.readFile(path.join(DIR, `${id}.json`), "utf8")) as UploadMeta;
    const data = await fs.readFile(path.join(DIR, `${id}.${meta.ext}`));
    return { meta, data };
  } catch {
    return null;
  }
}

/** The user's uploaded images, newest first (for the library). */
export async function listUserUploads(owner: string, kind?: UploadKind): Promise<UploadMeta[]> {
  if (isDbEnabled()) return (await dbListMeta<UploadMeta>("uploads", owner)).filter((m) => !kind || m.kind === kind);
  let names: string[] = [];
  try {
    names = (await fs.readdir(DIR)).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const out: UploadMeta[] = [];
  for (const n of names) {
    try {
      const m = JSON.parse(await fs.readFile(path.join(DIR, n), "utf8")) as UploadMeta;
      if (m.owner === owner && (!kind || m.kind === kind)) out.push(m);
    } catch {
      /* skip broken entry */
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}
