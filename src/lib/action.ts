// Server action helpers. Every mutation returns an ActionResult so forms can show toasts and inline errors.
export type ActionResult<T = unknown> = {
  ok: boolean;
  message?: string; // success toast
  error?: string; // error toast / inline
  fieldErrors?: Record<string, string>;
  redirect?: string;
  data?: T;
};

export async function run<T>(fn: () => Promise<ActionResult<T> | void>): Promise<ActionResult<T>> {
  try {
    const r = await fn();
    return r ?? { ok: true };
  } catch (e) {
    // Next.js redirects are thrown — let them through
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: string }).digest).startsWith("NEXT_REDIRECT")) throw e;
    const msg = e instanceof Error ? e.message : String(e);
    // infrastructure failures (database, engine, timeouts) are logged in every environment and shown as a clean message;
    // business-rule refusals are thrown deliberately and shown as they are
    const infra = (e instanceof Error && /^Prisma|^PrismaClient/.test(e.constructor?.name ?? "")) || (e && typeof e === "object" && "code" in e && /^P\d{4}$/.test(String((e as { code: unknown }).code)))
      || /socket timeout|database (is )?locked|SQLITE_BUSY|Transaction API error|timed out/i.test(msg);
    if (infra || process.env.NODE_ENV !== "production") console.error("[action]", infra ? e : msg);
    if (infra) return { ok: false, error: "המערכת עמוסה כרגע — נסו שוב בעוד רגע · The system is busy — please try again in a moment" };
    return { ok: false, error: msg };
  }
}

export const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
export const numv = (fd: FormData, k: string) => {
  const v = String(fd.get(k) ?? "").replace(/[,₪$\s]/g, "");
  if (v === "") return NaN;
  return Number(v);
};
export const bool = (fd: FormData, k: string) => ["on", "true", "1"].includes(String(fd.get(k) ?? ""));
export const dateOrNull = (fd: FormData, k: string) => {
  const v = str(fd, k);
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};
