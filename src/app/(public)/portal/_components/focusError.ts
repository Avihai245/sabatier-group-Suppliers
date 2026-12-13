// After a failed submit: scroll to the first field (in page order) that has an error and focus it, and say why in words.

export function focusFirstError(form: HTMLFormElement | null, errors: Record<string, string | undefined> | undefined) {
  if (!form || !errors) return;
  const keys = Object.keys(errors).filter((k) => errors[k]);
  const els = keys
    .map((k) => form.querySelector<HTMLElement>(`[data-field="${k}"]`) ?? form.querySelector<HTMLElement>(`[name="${k}"]:not([type=hidden])`))
    .filter((e): e is HTMLElement => !!e)
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const el = els[0];
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  const target = el.matches("input,select,textarea,button") ? el : el.querySelector<HTMLElement>("input:not([type=hidden]):not(.sr-only),select,textarea,[tabindex]") ?? el;
  setTimeout(() => target.focus({ preventScroll: true }), 300);
}

/** The reason to put in the error toast: the general message plus the first field problem. */
export function errorReason(errors: Record<string, string | undefined> | undefined, general?: string) {
  const first = Object.entries(errors ?? {}).find(([k, v]) => v && k !== "_general")?.[1];
  const g = errors?._general;
  return [g, first].filter(Boolean).join(" · ") || general || "";
}
