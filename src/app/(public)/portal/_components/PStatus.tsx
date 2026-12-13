import { Pill } from "@/components/ui";
import { portalStatus, type PStatusInput } from "../_lib/pstatus";

/** The supplier-language status pill (see _lib/pstatus). */
export function PStatusPill({ i, locale }: { i: PStatusInput; locale: "he" | "en" }) {
  const s = portalStatus(i);
  return <Pill tone={s.tone} shape={s.shape}>{locale === "en" ? s.en : s.he}</Pill>;
}
