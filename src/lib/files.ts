import "server-only";
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";

export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || "./storage");
export const MAX_UPLOAD = 10 * 1024 * 1024;
const ALLOWED = ["application/pdf", "image/png", "image/jpeg", "image/jpg", "image/webp", "text/csv", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"];

const EXT: Record<string, string> = { "application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg", "image/jpg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "text/csv": ".csv", "application/vnd.ms-excel": ".xls", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx" };

export type Saved = { path: string; sha256: string; size: number; mime: string; name: string };

/** Store an uploaded file outside the public folder (served only through the authorised /api/files route). */
/** What suppliers and other outside parties may upload: documents, never spreadsheets. */
export const DOCS_ONLY = ["application/pdf", "image/png", "image/jpeg", "image/jpg", "image/webp"];

export async function saveUpload(file: File, folder = "docs", only: string[] = ALLOWED): Promise<Saved> {
  if (!file || typeof file === "string" || file.size === 0) throw new Error("no file");
  if (file.size > MAX_UPLOAD) throw new Error("file too large (max 10MB)");
  const mime = file.type || "application/octet-stream";
  if (!ALLOWED.includes(mime) || !only.includes(mime)) throw new Error("file type not allowed");
  const buf = Buffer.from(await file.arrayBuffer());
  if (!looksLike(buf, mime)) throw new Error("file content does not match its type");
  return saveBuffer(buf, file.name, mime, folder);
}

/** The browser-declared type is only a claim: check the first bytes for the formats that have a signature. */
function looksLike(b: Buffer, mime: string) {
  const hex = b.subarray(0, 8).toString("hex");
  if (mime === "application/pdf") return b.subarray(0, 1024).includes("%PDF-");
  if (mime === "image/png") return hex.startsWith("89504e47");
  if (mime === "image/jpeg" || mime === "image/jpg") return hex.startsWith("ffd8ff");
  if (mime === "image/gif") return hex.startsWith("47494638");
  if (mime === "image/webp") return b.subarray(8, 12).toString() === "WEBP";
  if (mime.includes("openxmlformats") || mime === "application/zip") return hex.startsWith("504b0304");
  if (mime === "application/msword" || mime === "application/vnd.ms-excel") return hex.startsWith("d0cf11e0") || !b.subarray(0, 512).includes(0);
  if (mime === "text/csv") {
    // plain text only: no binary, and never markup (an HTML page uploaded as "CSV")
    const head = b.subarray(0, 4096);
    const t = head.toString("utf8").replace(/^\uFEFF/, "").trimStart().toLowerCase();
    return !head.includes(0) && !/^(4d5a|7f454c46)/.test(hex) && !/^<|<(script|html|body|svg|iframe)\b/.test(t);
  }
  return !/^(4d5a|7f454c46)/.test(hex); // never an executable
}

/** A download name whose extension matches the checked type (so "cert.html" stored as CSV downloads as "cert.html.csv"). */
export function downloadName(name: string, mime: string) {
  const want = EXT[mime];
  if (!want) return name;
  const cur = path.extname(name).toLowerCase();
  return cur === want || (want === ".jpg" && cur === ".jpeg") ? name : `${name}${want}`;
}

export async function saveBuffer(buf: Buffer, name: string, mime: string, folder = "docs"): Promise<Saved> {
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  // the stored extension follows the checked type, never the uploaded name (a "cert.html" sent as CSV is kept as .csv)
  const ext = EXT[mime] ?? (path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, "") || "");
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
