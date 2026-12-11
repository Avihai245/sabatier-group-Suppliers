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
    if (process.env.NODE_ENV !== "production") console.error("[action]", msg);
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
