import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { prisma?: PrismaClient };
/**
 * SQLite allows one writer at a time; Prisma's default wait for the write lock (5 s) is short when several payments
 * are recorded together. Unless the URL sets its own value, wait up to 20 s before giving up.
 */
function dbUrl() {
  const u = process.env.DATABASE_URL ?? "";
  if (!u.startsWith("file:") || /[?&]socket_timeout=/.test(u)) return undefined;
  return `${u}${u.includes("?") ? "&" : "?"}socket_timeout=20`;
}
const url = dbUrl();
export const db = g.prisma ?? new PrismaClient(url ? { datasources: { db: { url } } } : undefined);
if (process.env.NODE_ENV !== "production") g.prisma = db;

// SQLite: WAL lets readers run while a write is in progress (persistent per DB file);
// NORMAL sync is safe under WAL and avoids an fsync per commit.
const gw = globalThis as unknown as { walReady?: Promise<void> };
if (!gw.walReady && (process.env.DATABASE_URL ?? "").startsWith("file:")) {
  gw.walReady = db
    .$queryRawUnsafe("PRAGMA journal_mode=WAL;")
    .then(() => db.$queryRawUnsafe("PRAGMA synchronous=NORMAL;"))
    .then(() => undefined)
    .catch(() => undefined);
}

/** Parse a JSON string column safely. */
export function j<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}
