"use client";
// The same item can be rendered twice (phone cards / desktop table). Element ids must stay unique, so both copies carry
// data-anchor and this scrolls to the copy that is visible for the #hash in the address and highlights it briefly.
import { useEffect } from "react";

export function HashJump() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (!/^[\w-]{1,80}$/.test(id)) return;
    const el = [...document.querySelectorAll<HTMLElement>(`[data-anchor="${id}"]`)].find((e) => e.offsetParent !== null);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.style.transition = "background-color .6s";
    el.style.backgroundColor = "var(--accent-100, rgba(37,99,235,.08))";
    const t = setTimeout(() => { el.style.backgroundColor = ""; }, 1800);
    return () => clearTimeout(t);
  }, []);
  return null;
}
