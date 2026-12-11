import "server-only";
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";

export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || "./storage");
export const MAX_UPLOAD = 10 * 1024 * 1024;
const ALLOWED = ["application/pdf", "image/png", "image/jpeg", "image/jpg", "image/webp", "text/csv", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"];

export type Saved = { path: string; sha256: string; size: number; mime: string; name: string };

/** Store an uploaded file outside the public folder (served only through the authorised /api/files route). */
export async function saveUpload(file: File, folder = "docs"): Promise<Saved> {
  if (!file || typeof file === "string" || file.size === 0) throw new Error("no file");
  if (file.size > MAX_UPLOAD) throw new Error("file too large (max 10MB)");
  const mime = file.type || "application/octet-stream";
  if (!ALLOWED.includes(mime)) throw new Error("file type not allowed");
  const buf = Buffer.from(await file.arrayBuffer());
  return saveBuffer(buf, file.name, mime, folder);
}

export async function saveBuffer(buf: Buffer, name: string, mime: string, folder = "docs"): Promise<Saved> {
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  const ext = path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, "") || (mime === "application/pdf" ? ".pdf" : "");
  const rel = path.join(folder, new Date().toISOString().slice(0, 7), `${crypto.randomUUID()}${ext}`);
  const abs = path.join(UPLOAD_DIR, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, buf);
  return { path: rel, sha256, size: buf.length, mime, name };
}

export async function readStored(rel: string) {
  const abs = path.resolve(UPLOAD_DIR, rel);
  if (!abs.startsWith(UPLOAD_DIR)) throw new Error("bad path");
  return fs.readFile(abs);
}

export function fileFrom(fd: FormData, key: string): File | null {
  const f = fd.get(key);
  return f && typeof f !== "string" && f.size > 0 ? (f as File) : null;
}
