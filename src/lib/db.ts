import { PrismaClient } from "@prisma/client";
import { AsyncLocalStorage } from "node:async_hooks";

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

/*
 * One writer at a time, inside the process. SQLite has a single write lock; when several requests wait for it inside
 * the query engine they can occupy every engine thread while the transaction that holds the lock waits for a thread to
 * run its next statement (observed from five concurrent payments on a four-core host). Queuing writes here instead —
 * every write statement and every transaction, in arrival order, re-entrant inside a transaction — removes that wait
 * entirely; reads are never queued (WAL lets them run alongside the writer). This assumes one application instance,
 * which SQLite requires anyway; with PostgreSQL the queue can be removed.
 */
const lockCtx = new AsyncLocalStorage<true>();
let tail: Promise<unknown> = Promise.resolve();
export function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  if (lockCtx.getStore()) return fn();
  const run = tail.then(() => lockCtx.run(true, fn));
  tail = run.catch(() => undefined);
  return run;
}
const WRITES = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn", "upsert", "delete", "deleteMany"]);

function makeClient() {
  const base = new PrismaClient(url ? { datasources: { db: { url } } } : undefined);
  const ext = base.$extends({
    query: {
      $allModels: {
        $allOperations({ operation, args, query }) {
          return WRITES.has(operation) ? withWriteLock(() => query(args)) : query(args);
        },
      },
      $queryRaw: ({ args, query }) => withWriteLock(() => query(args)),
      $executeRaw: ({ args, query }) => withWriteLock(() => query(args)),
      $queryRawUnsafe: ({ args, query }) => withWriteLock(() => query(args)),
      $executeRawUnsafe: ({ args, query }) => withWriteLock(() => query(args)),
    },
  });
  // transactions (interactive and batch) hold the queue for their whole duration; statements inside pass straight through
  return new Proxy(ext, {
    get(t, p) {
      if (p === "$transaction") return (...a: unknown[]) => withWriteLock(() => (t.$transaction as (...x: unknown[]) => Promise<unknown>)(...a));
      return Reflect.get(t, p);
    },
  }) as typeof ext;
}
type Db = ReturnType<typeof makeClient>;
const gp = globalThis as unknown as { prismaQ?: Db };
export const db: Db = gp.prismaQ ?? makeClient();
if (process.env.NODE_ENV !== "production") gp.prismaQ = db;

// SQLite: WAL lets readers run while a write is in progress (persistent per DB file);
// NORMAL sync is safe under WAL and avoids an fsync per commit.
const gw = globalThis as unknown as { walReady?: Promise<void> };
if (!gw.walReady && (process.env.DATABASE_URL ?? "").startsWith("file:")) {
  gw.walReady = db
    .$queryRawUnsafe("PRAGMA journal_mode=WAL;")
    .then(() => db.$queryRawUnsafe("PRAGMA synchronous=NORMAL;"))
    // query-planner statistics: without them SQLite may pick a broad index over a precise one (refreshed daily by the jobs)
    .then(() => db.$queryRawUnsafe("PRAGMA optimize=0x10002;"))
    .then(() => undefined)
    .catch(() => undefined);
}

/** Parse a JSON string column safely. */
export function j<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}
