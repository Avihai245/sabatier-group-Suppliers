import Link from "next/link";

/** Server-side paging footer: "Previous · 3 / 12 · Next" (the list itself is fetched with skip / take). */
export function Pager({ page, total, size, href, prev, next }: { page: number; total: number; size: number; href: (page: number) => string; prev: string; next: string }) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-[13px]" data-testid="pager">
      {page > 1 ? <Link className="btn btn-ghost btn-sm" href={href(page - 1)} scroll={false}>{prev}</Link> : <span />}
      <span className="num text-ink-3">{page} / {pages} · {total.toLocaleString("en-US")}</span>
      {page < pages ? <Link className="btn btn-ghost btn-sm" href={href(page + 1)} scroll={false}>{next}</Link> : <span />}
    </div>
  );
}

/** Clamp a ?page= value to 1…n. */
export const pageOf = (v: string | undefined) => Math.max(1, Math.min(100000, Math.floor(Number(v)) || 1));
