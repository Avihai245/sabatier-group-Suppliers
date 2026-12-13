"use client";
// Like ActionForm, but submits via onSubmit so React does not reset the fields when the server returns
// validation errors (typed values and chosen files survive). Resets only on success when asked.
import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast, useToastDismiss } from "@/components/ui/client";
import { useI18n } from "@/i18n/client";
import type { ActionResult } from "@/lib/action";
import { focusFirstError } from "./focusError";

type FormAction = (prev: ActionResult, fd: FormData) => Promise<ActionResult>;

export function PForm({ action, children, className, reset, onDone, successToast = true }: { action: FormAction; children: (s: ActionResult & { pending: boolean }) => React.ReactNode; className?: string; reset?: boolean; onDone?: (r: ActionResult) => void; successToast?: boolean }) {
  const [state, setState] = useState<ActionResult>({ ok: true });
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  const toast = useToast();
  const dismiss = useToastDismiss();
  const source = useId(); // this form's toasts: a new attempt clears the earlier ones
  const router = useRouter();
  const { L } = useI18n();
  return (
    <form method="post" ref={ref} className={className} noValidate onSubmit={(e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      dismiss(source);
      start(async () => {
        const r = await action(state, fd).catch((err) => ({ ok: false, error: String(err?.message ?? err) }) as ActionResult);
        setState(r);
        if (r.ok) {
          if (successToast && r.message) toast({ tone: "ok", title: r.message, source });
          if (reset) ref.current?.reset();
          onDone?.(r);
          if (r.redirect) router.push(r.redirect); else router.refresh();
        } else {
          if (r.error) toast({ tone: "bad", title: L("הפעולה לא בוצעה", "Action failed"), body: r.error, source });
          focusFirstError(ref.current, r.fieldErrors);
        }
      });
    }}>
      {children({ ...state, pending })}
    </form>
  );
}

export function PSubmit({ pending, children, className = "btn btn-primary", disabled }: { pending: boolean; children: React.ReactNode; className?: string; disabled?: boolean }) {
  return (
    <button type="submit" className={className} disabled={pending || disabled}>
      {pending && <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}
