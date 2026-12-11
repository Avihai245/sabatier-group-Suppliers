"use client";
// Signature pad: pointer events (mouse + touch + pen), smooth quadratic strokes, exports a trimmed PNG data URL.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";

export type SignaturePadHandle = { clear: () => void; toDataURL: () => string | null; isEmpty: () => boolean };

export const SignaturePad = forwardRef<SignaturePadHandle, { height?: number; onChange?: (empty: boolean) => void; name?: string }>(function SignaturePad({ height = 180, onChange, name }, ref) {
  const { L } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<{ x: number; y: number }[][]>([]);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);
  const [data, setData] = useState("");

  const redraw = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.strokeStyle = "#13233a";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const s of strokes.current) {
      if (!s.length) continue;
      ctx.beginPath();
      ctx.moveTo(s[0].x, s[0].y);
      if (s.length === 1) ctx.lineTo(s[0].x + 0.1, s[0].y + 0.1);
      for (let i = 1; i < s.length - 1; i++) {
        const mx = (s[i].x + s[i + 1].x) / 2, my = (s[i].y + s[i + 1].y) / 2;
        ctx.quadraticCurveTo(s[i].x, s[i].y, mx, my);
      }
      if (s.length > 1) ctx.lineTo(s[s.length - 1].x, s[s.length - 1].y);
      ctx.stroke();
    }
  }, []);

  const resize = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const r = c.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * dpr);
    c.height = Math.round(r.height * dpr);
    redraw();
  }, [redraw]);

  useEffect(() => {
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [resize]);

  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const exportPng = useCallback((): string | null => {
    const pts = strokes.current.flat();
    if (pts.length < 2) return null;
    const pad = 8;
    const minX = Math.max(0, Math.min(...pts.map((p) => p.x)) - pad), minY = Math.max(0, Math.min(...pts.map((p) => p.y)) - pad);
    const maxX = Math.max(...pts.map((p) => p.x)) + pad, maxY = Math.max(...pts.map((p) => p.y)) + pad;
    const scale = 2;
    const out = document.createElement("canvas");
    out.width = Math.max(10, Math.round((maxX - minX) * scale));
    out.height = Math.max(10, Math.round((maxY - minY) * scale));
    const ctx = out.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.translate(-minX, -minY);
    ctx.strokeStyle = "#13233a"; ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const s of strokes.current) {
      if (!s.length) continue;
      ctx.beginPath(); ctx.moveTo(s[0].x, s[0].y);
      for (let i = 1; i < s.length - 1; i++) ctx.quadraticCurveTo(s[i].x, s[i].y, (s[i].x + s[i + 1].x) / 2, (s[i].y + s[i + 1].y) / 2);
      if (s.length > 1) ctx.lineTo(s[s.length - 1].x, s[s.length - 1].y);
      ctx.stroke();
    }
    return out.toDataURL("image/png");
  }, []);

  const changed = () => {
    const e = strokes.current.flat().length < 2;
    setEmpty(e);
    setData(e ? "" : exportPng() ?? "");
    onChange?.(e);
  };

  const clear = useCallback(() => { strokes.current = []; redraw(); setEmpty(true); setData(""); onChange?.(true); }, [redraw, onChange]);
  useImperativeHandle(ref, () => ({ clear, toDataURL: exportPng, isEmpty: () => strokes.current.flat().length < 2 }), [clear, exportPng]);

  return (
    <div>
      <div className="relative overflow-hidden rounded-lg border border-line-2 bg-white" style={{ height }}>
        <canvas
          ref={canvas}
          data-testid="signature-pad"
          className="absolute inset-0 h-full w-full cursor-crosshair"
          style={{ touchAction: "none" }}
          onPointerDown={(e) => { e.preventDefault(); (e.target as HTMLElement).setPointerCapture(e.pointerId); drawing.current = true; strokes.current.push([pos(e)]); redraw(); }}
          onPointerMove={(e) => { if (!drawing.current) return; strokes.current[strokes.current.length - 1].push(pos(e)); redraw(); }}
          onPointerUp={() => { if (drawing.current) { drawing.current = false; changed(); } }}
          onPointerCancel={() => { drawing.current = false; changed(); }}
        />
        {empty && <div className="pointer-events-none absolute inset-0 grid place-items-center text-[13px] text-[#8793a1]">{L("חתמו כאן עם העכבר או האצבע", "Sign here with your mouse or finger")}</div>}
        <div className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-dashed border-[#c3ccd6]" />
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[12px] text-ink-3">
        <span>{empty ? L("טרם נחתם", "Not signed yet") : L("החתימה נקלטה", "Signature captured")}</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={clear} disabled={empty}>{L("ניקוי", "Clear")}</button>
      </div>
      {name && <input type="hidden" name={name} value={data} />}
    </div>
  );
});
