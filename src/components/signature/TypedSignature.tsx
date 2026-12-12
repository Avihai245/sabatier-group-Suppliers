"use client";
import { useRef } from "react";

/** Renders a typed name in a script-like style to a PNG (used as the signature image). */
export function TypedSignature({ text, onImage }: { text: string; onImage: (dataUrl: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef("");
  const draw = (c: HTMLCanvasElement | null) => {
    ref.current = c;
    if (!c) return;
    const t = text.trim();
    const ctx = c.getContext("2d")!;
    c.width = 900; c.height = 220;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!t) { if (last.current) { last.current = ""; onImage(""); } return; }
    ctx.fillStyle = "#13233a";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = 96;
    ctx.font = `italic 600 ${size}px "Segoe Script","Brush Script MT","Snell Roundhand",cursive,serif`;
    while (ctx.measureText(t).width > 840 && size > 30) { size -= 4; ctx.font = `italic 600 ${size}px "Segoe Script","Brush Script MT",cursive,serif`; }
    ctx.direction = /[֐-׿]/.test(t) ? "rtl" : "ltr";
    ctx.fillText(t, 450, 115);
    const d = c.toDataURL("image/png");
    if (d !== last.current) { last.current = d; setTimeout(() => onImage(d), 0); }
  };
  return <div className="rounded-lg border border-line-2 bg-white p-2"><canvas ref={draw} key={text} className="h-[120px] w-full object-contain" /></div>;
}
