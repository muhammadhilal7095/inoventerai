import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { DATA_DIR } from "./storage";
import { dbListMeta, dbReadBlob, dbSaveBlob, isDbEnabled } from "./blob-store";

/**
 * Generated images live in DATA_DIR/images as <id>.<ext> plus <id>.json (owner, prompt…).
 * Ids are long random strings, and every read checks the owner.
 */
const DIR = path.join(DATA_DIR, "images");
const ID_RE = /^[A-Za-z0-9_-]{20,64}$/;
const MIME: Record<string, string> = { webp: "image/webp", png: "image/png", jpeg: "image/jpeg" };

export interface ImageMeta {
  id: string;
  owner: string;
  prompt: string;
  size: string;
  model: string;
  ext: string;
  createdAt: number;
}

export async function saveImage(data: Buffer, meta: Omit<ImageMeta, "id" | "createdAt">): Promise<ImageMeta> {
  const id = randomBytes(18).toString("base64url");
  const full: ImageMeta = { ...meta, id, createdAt: Date.now() };
  if (isDbEnabled()) {
    await dbSaveBlob("images", id, meta.owner, full, data, full.createdAt);
    return full;
  }
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(path.join(DIR, `${id}.${meta.ext}`), data, { mode: 0o600 });
  await fs.writeFile(path.join(DIR, `${id}.json`), JSON.stringify(full), { mode: 0o600 });
  return full;
}

export async function readImage(id: string): Promise<{ meta: ImageMeta; data: Buffer; mime: string } | null> {
  if (!ID_RE.test(id)) return null;
  if (isDbEnabled()) {
    const r = await dbReadBlob<ImageMeta>("images", id);
    return r && MIME[r.meta.ext] ? { meta: r.meta, data: r.data, mime: MIME[r.meta.ext] } : null;
  }
  try {
    const meta = JSON.parse(await fs.readFile(path.join(DIR, `${id}.json`), "utf8")) as ImageMeta;
    if (!MIME[meta.ext]) return null;
    const data = await fs.readFile(path.join(DIR, `${id}.${meta.ext}`));
    return { meta, data, mime: MIME[meta.ext] };
  } catch {
    return null;
  }
}

/** The user's generated images, newest first. */
export async function listUserImages(owner: string): Promise<ImageMeta[]> {
  if (isDbEnabled()) return dbListMeta<ImageMeta>("images", owner);
  let names: string[] = [];
  try {
    names = (await fs.readdir(DIR)).filter((n) => n.endsWith(".json"));
  } catch {
    return [];
  }
  const out: ImageMeta[] = [];
  for (const n of names) {
    try {
      const m = JSON.parse(await fs.readFile(path.join(DIR, n), "utf8")) as ImageMeta;
      if (m.owner === owner) out.push(m);
    } catch {
      /* skip */
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}
