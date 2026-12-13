// Generic skeleton while a screen loads: header, a row of tiles, then a list. Announced to screen readers.
export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">טוען… · Loading…</span>
      <div className="space-y-2.5">
        <div className="skeleton h-3 w-28" />
        <div className="skeleton h-7 w-64 max-w-full" />
        <div className="skeleton h-3.5 w-96 max-w-full" />
      </div>
      <div className="flex flex-wrap gap-3">
        {[0, 1, 2, 3].map((i) => <div key={i} className="card card-pad min-w-0 flex-[1_1_160px] space-y-2.5"><div className="skeleton h-3 w-24" /><div className="skeleton h-6 w-20" /><div className="skeleton h-3 w-16" /></div>)}
      </div>
      <div className="card">
        <div className="border-b border-line px-5 py-3.5"><div className="skeleton h-4 w-40" /></div>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center gap-3 border-b border-line px-5 py-3 last:border-0">
            <div className="skeleton h-8 w-8 shrink-0 rounded-[9px]" />
            <div className="min-w-0 flex-1 space-y-2"><div className="skeleton h-3.5 w-1/3" /><div className="skeleton h-3 w-1/2" /></div>
            <div className="skeleton h-3.5 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
