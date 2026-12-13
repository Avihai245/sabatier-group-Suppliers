"use client";
// Client UI: toasts, action forms (server actions + toast + redirect), modals, confirm buttons.
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, useActionState, startTransition } from "react";
import { useFormStatus, createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import type { ActionResult } from "@/lib/action";
import { useI18n } from "@/i18n/client";

type Toast = { id: number; title: string; body?: string; tone: "ok" | "bad" | "info"; source?: string };
type ToastInput = Omit<Toast, "id">;
const ToastCtx = createContext<(t: ToastInput) => void>(() => {});
const DismissCtx = createContext<(source: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
/** Removes the toasts a source (e.g. one form) showed earlier — a later success clears that form's errors. */
export const useToastDismiss = () => useContext(DismissCtx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  // one toast per source: a new one replaces the previous (identical messages count as the same source)
  const push = useCallback((t: ToastInput) => {
    const id = Date.now() + Math.random();
    const source = t.source ?? `msg:${t.title}|${t.body ?? ""}`;
    setItems((x) => [...x.filter((i) => i.source !== source), { ...t, source, id }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), t.tone === "bad" ? 7000 : 4200);
  }, []);
  const dismiss = useCallback((source: string) => setItems((x) => x.filter((i) => i.source !== source)), []);
  return (
    <ToastCtx.Provider value={push}>
      <DismissCtx.Provider value={dismiss}>
        {children}
        {/* top corner, away from the form column and from bottom tab bars */}
        <div className="pointer-events-none fixed end-3 top-[64px] z-[100] flex w-[min(400px,calc(100vw-24px))] flex-col gap-2 sm:end-5" aria-live="polite">
          {items.map((t) => (
            <div key={t.id} role="status" className={clsx("card-raised fade-in pointer-events-auto flex gap-3 px-4 py-3", t.tone === "bad" && "border-[color-mix(in_srgb,var(--bad)_45%,transparent)]")}>
              <span className={clsx("mt-1.5 dot", t.tone === "ok" ? "dot-solid text-ok" : t.tone === "bad" ? "dot-cross text-bad" : "dot-hollow text-accent")} />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-medium">{t.title}</div>
                {t.body && <div className="mt-0.5 text-[12.5px] text-ink-2">{t.body}</div>}
              </div>
              <ToastClose onClick={() => setItems((x) => x.filter((i) => i.id !== t.id))} />
            </div>
          ))}
        </div>
      </DismissCtx.Provider>
    </ToastCtx.Provider>
  );
}

function ToastClose({ onClick }: { onClick: () => void }) {
  const { L } = useI18n();
  return <button type="button" onClick={onClick} aria-label={L("סגירה", "Close")} className="-me-1 -mt-0.5 h-6 w-6 shrink-0 rounded-md text-[12px] text-ink-3 hover:bg-fill hover:text-ink">✕</button>;
}

export function SubmitButton({ children, variant = "primary", size, className, disabled, name, value, formNoValidate }: { children: React.ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger" | "ok"; size?: "sm" | "lg"; className?: string; disabled?: boolean; name?: string; value?: string; formNoValidate?: boolean }) {
  const { pending: formPending } = useFormStatus();
  const ctxPending = useContext(FormPending);
  const pending = formPending || ctxPending;
  return (
    <button type="submit" name={name} value={value} formNoValidate={formNoValidate} disabled={pending || disabled} className={clsx("btn", variant !== "secondary" && `btn-${variant}`, size && `btn-${size}`, className)}>
      {pending ? <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
      {children}
    </button>
  );
}

type FormAction = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;
const FormPending = createContext(false);

/**
 * Wraps a server action: shows a toast on success/error, exposes field errors, optional redirect,
 * resets the form on success, and calls onDone (e.g. to close a modal).
 */
export function ActionForm({ action, children, className, reset: _reset = true, onDone, successToast = true, id }: { action: FormAction; children: React.ReactNode | ((s: ActionResult) => React.ReactNode); className?: string; reset?: boolean; onDone?: (r: ActionResult) => void; successToast?: boolean; id?: string }) {
  const [state, formAction, pending] = useActionState(action, { ok: true } as ActionResult);
  const toast = useToast();
  const dismiss = useToastDismiss();
  const source = useId();
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const seen = useRef<ActionResult | null>(null);
  const submitted = useRef(false);
  const { L } = useI18n();
  useEffect(() => {
    if (state === seen.current) return;
    seen.current = state;
    // A completed submission that succeeded clears the form (as React's form actions did); on error the user's input is kept.
    if (submitted.current && state.ok && _reset) ref.current?.reset();
    submitted.current = false;
    if (state.ok) dismiss(source); // a success clears this form's earlier error toasts
    if (state.ok && !state.message && !state.redirect && !state.data) return;
    if (state.ok) {
      if (successToast && state.message) toast({ tone: "ok", title: state.message, source });
      onDone?.(state);
      if (state.redirect) router.push(state.redirect);
      else router.refresh();
    } else if (state.error) {
      toast({ tone: "bad", title: L("הפעולה לא בוצעה", "Action failed"), body: state.error, source });
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    // Hydrated: submitted via onSubmit (preventDefault skips React's auto-reset, so input survives a failed validation).
    // Before hydration: `action` makes the browser POST to the server action (never a GET with fields in the URL).
    <form ref={ref} className={className} id={id} noValidate={false} action={formAction}
      onSubmit={(e) => { e.preventDefault(); submitted.current = true; const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter); startTransition(() => formAction(fd)); }}>
      <FormPending.Provider value={pending}>{typeof children === "function" ? children(state) : children}</FormPending.Provider>
    </form>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const FIELD = 'input:not([disabled]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([readonly]), select:not([disabled]), textarea:not([disabled])';

/**
 * Accessible dialog: labelled by its title, focus moves to the first field (else the first control), Tab stays inside,
 * Escape closes, and focus returns to whatever opened it.
 */
export function Modal({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: React.ReactNode; children: React.ReactNode; wide?: boolean | "xl"; footer?: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  const { L } = useI18n();
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open || !mounted) return;
    const trigger = document.activeElement as HTMLElement | null;
    const el = box.current;
    // first field, else the first control that is not the close button, else the dialog itself
    const field = el?.querySelector<HTMLElement>(FIELD);
    const control = el ? Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).find((c) => !c.hasAttribute("data-modal-close")) : null;
    (field ?? control ?? el)?.focus({ preventScroll: true });
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== "Tab" || !box.current) return;
      const f = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.offsetParent !== null || x === document.activeElement);
      if (!f.length) { e.preventDefault(); return; }
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === a || !box.current.contains(document.activeElement))) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && (document.activeElement === z || !box.current.contains(document.activeElement))) { e.preventDefault(); a.focus(); }
    };
    window.addEventListener("keydown", k);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", k);
      document.body.style.overflow = "";
      if (trigger && document.contains(trigger)) trigger.focus({ preventScroll: true });
    };
  }, [open, mounted]);
  if (!open || !mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto p-4 pt-[8vh]" style={{ background: "var(--scrim)" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={clsx("card-raised fade-in w-full outline-none", wide === "xl" ? "max-w-5xl" : wide ? "max-w-3xl" : "max-w-lg")}>
        <div className="flex items-center gap-3 border-b border-line px-5 py-3.5">
          <h3 id={titleId} className="flex-1 text-[16px]">{title}</h3>
          <button type="button" data-modal-close className="btn btn-ghost btn-sm btn-icon" onClick={onClose} aria-label={L("סגירה", "Close")}>✕</button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** A button that opens a modal. Children may be a render function receiving close(). */
export function ModalButton({ label, title, children, variant = "secondary", size, wide, className, disabled }: { label: React.ReactNode; title: React.ReactNode; children: React.ReactNode | ((close: () => void) => React.ReactNode); variant?: "primary" | "secondary" | "ghost" | "danger" | "ok"; size?: "sm" | "lg"; wide?: boolean | "xl"; className?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" disabled={disabled} className={clsx("btn", variant !== "secondary" && `btn-${variant}`, size && `btn-${size}`, className)} onClick={() => setOpen(true)}>{label}</button>
      <Modal open={open} onClose={close} title={title} wide={wide}>{typeof children === "function" ? children(close) : children}</Modal>
    </>
  );
}

/** Inline action button with optional confirm. Posts hidden fields to a server action. */
export function ActionButton({ action, fields = {}, children, variant = "secondary", size, confirm, className, disabled }: { action: FormAction; fields?: Record<string, string>; children: React.ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger" | "ok"; size?: "sm" | "lg"; confirm?: string; className?: string; disabled?: boolean }) {
  return (
    <ActionForm action={action} className="inline">
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <ConfirmSubmit confirm={confirm} variant={variant} size={size} className={className} disabled={disabled}>{children}</ConfirmSubmit>
    </ActionForm>
  );
}

function ConfirmSubmit({ confirm, children, variant, size, className, disabled }: { confirm?: string; children: React.ReactNode; variant: "primary" | "secondary" | "ghost" | "danger" | "ok"; size?: "sm" | "lg"; className?: string; disabled?: boolean }) {
  const { pending: formPending } = useFormStatus();
  const ctxPending = useContext(FormPending);
  const pending = formPending || ctxPending;
  return (
    <button type="submit" disabled={pending || disabled} className={clsx("btn", variant !== "secondary" && `btn-${variant}`, size && `btn-${size}`, className)}
      onClick={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      {pending && <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

/** Drag & drop file input that still posts as a normal <input type=file>. */
export function FileDrop({ name, accept = "application/pdf,image/png,image/jpeg", label, hint, required, onFile }: { name: string; accept?: string; label?: React.ReactNode; hint?: React.ReactNode; required?: boolean; onFile?: (f: File | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const { L } = useI18n();
  const set = (f: File | null) => { setFile(f); onFile?.(f); };
  return (
    <div>
      <div className="drop" data-over={over} onClick={() => ref.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f && ref.current) { const dt = new DataTransfer(); dt.items.add(f); ref.current.files = dt.files; set(f); } }}>
        {file ? (
          <div className="text-ink"><span className="font-medium">{file.name}</span> <span className="text-ink-3">· {(file.size / 1024).toFixed(0)}KB · {L("לחיצה להחלפה", "click to replace")}</span></div>
        ) : (
          <>
            <div className="font-medium text-ink">{label ?? L("גררו קובץ לכאן או לחצו לבחירה", "Drop a file here or click to choose")}</div>
            <div className="mt-1 text-[12px] text-ink-3">{hint ?? L("PDF, JPG או PNG · עד 10MB", "PDF, JPG or PNG · up to 10MB")}</div>
          </>
        )}
      </div>
      <input ref={ref} type="file" name={name} accept={accept} required={required} className="sr-only" onChange={(e) => set(e.target.files?.[0] ?? null)} />
    </div>
  );
}

/** Checkbox selection shared across a table + a bulk-action bar. */
export function useSelection(ids: string[]) {
  const [sel, setSel] = useState<string[]>([]);
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const all = ids.length > 0 && sel.length === ids.length;
  const toggleAll = () => setSel(all ? [] : ids);
  return { sel, setSel, toggle, all, toggleAll, clear: () => setSel([]) };
}
