import "server-only";
import { isDbEnabled, q } from "./db";

/** Binary files (generated images, uploads) in PostgreSQL. `store` separates the two kinds. */
export type BlobStore = "images" | "uploads";

export async function dbSaveBlob(store: BlobStore, id: string, owner: string, meta: object, data: Buffer, createdAt: number): Promise<void> {
  await q("insert into app_files (id, store, owner, meta, data, created_at) values ($1, $2, $3, $4, $5, $6)", [
    id,
    store,
    owner,
    JSON.stringify(meta),
    data,
    createdAt,
  ]);
}

export async function dbReadBlob<M>(store: BlobStore, id: string): Promise<{ meta: M; data: Buffer } | null> {
  const [r] = await q<{ meta: M; data: Buffer }>("select meta, data from app_files where id = $1 and store = $2", [id, store]);
  return r ? { meta: r.meta, data: r.data } : null;
}

export async function dbListMeta<M>(store: BlobStore, owner: string, limit = 200): Promise<M[]> {
  const rows = await q<{ meta: M }>("select meta from app_files where owner = $1 and store = $2 order by created_at desc limit $3", [owner, store, limit]);
  return rows.map((r) => r.meta);
}

export { isDbEnabled };
