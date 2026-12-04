import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { dbHealth, isDbEnabled } from "./db";

/** Folder for users.json, settings.json and usage.json. */
export const DATA_DIR = path.resolve(process.env.DATA_DIR?.trim() || path.join(process.cwd(), "data"));

export interface StorageStatus {
  mode: "database" | "files";
  /** Database mode: counts for the admin. */
  users?: number;
  fileCount?: number;
  bytes?: number;
  dir: string;
  fromEnv: boolean;
  writable: boolean;
  files: { name: string; bytes: number }[];
  error?: string;
}

/** Plain-language reason for a file-system error, for the admin. */
export function explainFsError(e: unknown): string {
  const err = e as NodeJS.ErrnoException;
  switch (err?.code) {
    case "EACCES":
    case "EPERM":
      return `The server isn't allowed to write to ${DATA_DIR} (permission denied).`;
    case "EROFS":
      return `${DATA_DIR} is on a read-only file system on this host.`;
    case "ENOENT":
      return `The folder ${DATA_DIR} (or one of its parents) doesn't exist and couldn't be created.`;
    case "ENOSPC":
      return "The server's disk is full.";
    case "ENOTDIR":
      return `${DATA_DIR} is a file, not a folder.`;
    default:
      return `Couldn't write to ${DATA_DIR}${err?.code ? ` (${err.code})` : ""}.`;
  }
}

/** Message returned to the admin when a save fails. */
export function storageFailureMessage(e: unknown): string {
  if (isDbEnabled()) {
    const code = (e as { code?: string })?.code;
    return `Couldn't save to the database${code ? ` (${code})` : ""}. Check DATABASE_URL and that the database is reachable, then try again.`;
  }
  return `${explainFsError(e)} Set DATA_DIR to a folder the app can write to and that survives redeploys, then redeploy.`;
}

/** Creates the folder if needed and proves a file can be written and removed there. */
export async function checkStorage(): Promise<StorageStatus> {
  if (isDbEnabled()) {
    const h = await dbHealth();
    return { mode: "database", dir: "PostgreSQL (DATABASE_URL)", fromEnv: true, writable: h.ok, files: [], error: h.error, users: h.users, fileCount: h.files, bytes: h.bytes };
  }
  const status: StorageStatus = { mode: "files", dir: DATA_DIR, fromEnv: Boolean(process.env.DATA_DIR?.trim()), writable: false, files: [] };
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const probe = path.join(DATA_DIR, `.write-test-${randomBytes(4).toString("hex")}`);
    await fs.writeFile(probe, "ok", { mode: 0o600 });
    await fs.unlink(probe);
    status.writable = true;
  } catch (e) {
    status.error = explainFsError(e);
  }
  for (const name of ["users.json", "settings.json", "usage.json"]) {
    try {
      const st = await fs.stat(path.join(DATA_DIR, name));
      status.files.push({ name, bytes: st.size });
    } catch {
      /* not created yet */
    }
  }
  return status;
}
