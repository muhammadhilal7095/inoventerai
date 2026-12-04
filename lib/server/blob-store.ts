import "server-only";
import { isDbEnabled, q } from "./db";

/** Binary files (generated images, uploads) in the SQL database. `store` separates the two kinds. */
export type BlobStore = "images" | "uploads";

const parse = <M>(meta: unknown): M => (typeof meta === "string" ? JSON.parse(meta) : meta) as M;

export async function dbSaveBlob(store: BlobStore, id: string, owner: string, meta: object, data: Buffer, createdAt: number): Promise<void> {
  await q("insert into app_files (id, store, owner, meta, data, created_at) values (?, ?, ?, ?, ?, ?)", [
    id,
    store,
    owner,
    JSON.stringify(meta),
    data,
    createdAt,
  ]);
}

export async function dbReadBlob<M>(store: BlobStore, id: string): Promise<{ meta: M; data: Buffer } | null> {
  const [r] = await q<{ meta: unknown; data: Buffer }>("select meta, data from app_files where id = ? and store = ?", [id, store]);
  return r ? { meta: parse<M>(r.meta), data: Buffer.from(r.data) } : null;
}

export async function dbListMeta<M>(store: BlobStore, owner: string, limit = 200): Promise<M[]> {
  const rows = await q<{ meta: unknown }>(
    `select meta from app_files where owner = ? and store = ? order by created_at desc limit ${Math.max(1, Math.min(1000, Math.floor(limit)))}`,
    [owner, store],
  );
  return rows.map((r) => parse<M>(r.meta));
}

export { isDbEnabled };
