"use client";
// In-browser PDF rendering (pdf.js through `unpdf`, which ships a worker-less pdf.js build — no worker config needed).
import { useEffect, useRef, useState } from "react";

// Minimal structural types for the bits of pdf.js we use.
type Viewport = { width: number; height: number };
type RenderTask = { promise: Promise<void>; cancel: () => void };
export type PdfPage = { getViewport: (o: { scale: number }) => Viewport; render: (o: { canvasContext: CanvasRenderingContext2D; viewport: Viewport; canvas?: HTMLCanvasElement }) => RenderTask };
export type PdfDoc = { numPages: number; getPage: (n: number) => Promise<PdfPage>; destroy?: () => void };

export function usePdf(url: string | null) {
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [sizes, setSizes] = useState<{ w: number; h: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let dead = false;
    setError(null);
    (async () => {
      try {
        const res = await fetch(url, { credentials: "same-origin", cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = new Uint8Array(await res.arrayBuffer());
        const { getDocumentProxy } = await import("unpdf");
        const d = (await getDocumentProxy(data)) as unknown as PdfDoc;
        const s: { w: number; h: number }[] = [];
        for (let i = 1; i <= d.numPages; i++) { const v = (await d.getPage(i)).getViewport({ scale: 1 }); s.push({ w: v.width, h: v.height }); }
        if (!dead) { setDoc(d); setSizes(s); }
      } catch (e) {
        if (!dead) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { dead = true; };
  }, [url]);
  return { doc, sizes, error };
}

/** Renders one page (1-based) of a loaded document at a CSS width; canvas is HiDPI-aware. */
export function PdfPageCanvas({ doc, page, width, className }: { doc: PdfDoc; page: number; width: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let task: RenderTask | null = null;
    let dead = false;
    (async () => {
      const p = await doc.getPage(page);
      if (dead || !ref.current || width <= 0) return;
      const base = p.getViewport({ scale: 1 });
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const vp = p.getViewport({ scale: (width / base.width) * dpr });
      const c = ref.current;
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      c.style.width = `${width}px`; c.style.height = `${(width / base.width) * base.height}px`;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
      task = p.render({ canvasContext: ctx, viewport: vp, canvas: c });
      try { await task.promise; } catch { /* cancelled */ }
    })();
    return () => { dead = true; task?.cancel(); };
  }, [doc, page, width]);
  return <canvas ref={ref} className={className} data-pdf-page={page} />;
}

/** Measures the width of its container (for responsive canvas rendering). */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((es) => setW(Math.floor(es[0].contentRect.width)));
    ro.observe(ref.current);
    setW(Math.floor(ref.current.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** All pages stacked (signing page, previews). */
export function PdfPages({ url, maxWidth = 900, emptyLabel }: { url: string; maxWidth?: number; emptyLabel?: string }) {
  const { doc, error } = usePdf(url);
  const [ref, w] = useWidth<HTMLDivElement>();
  const width = Math.min(w, maxWidth);
  return (
    <div ref={ref} className="w-full">
      {error ? <div className="p-6 text-center text-[13px] text-bad-ink">{emptyLabel ?? "PDF"} · {error}</div>
        : !doc ? <div className="skeleton h-[420px] w-full rounded-lg" />
        : (
          <div className="flex flex-col items-center gap-3" dir="ltr">
            {Array.from({ length: doc.numPages }, (_, i) => (
              <PdfPageCanvas key={i} doc={doc} page={i + 1} width={width} className="rounded-md shadow-[var(--e2)]" />
            ))}
          </div>
        )}
    </div>
  );
}
