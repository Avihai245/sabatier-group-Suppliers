// Server-safe presentational pieces for the clients module.
import { Pill } from "@/components/ui";
import type { Fin } from "@/lib/clients";

export function FlagPill({ f, L }: { f: Pick<Fin, "flag">; L: (h: string, e: string) => string }) {
  if (f.flag === "loss") return <Pill tone="bad" shape="cross">{L("הפסד", "Loss")}</Pill>;
  if (f.flag === "watch") return <Pill tone="warn" shape="hollow">{L("רווח נמוך", "Low margin")}</Pill>;
  if (f.flag === "ok") return <Pill tone="ok" shape="solid">{L("תקין", "Healthy")}</Pill>;
  return <Pill>{L("אין נתונים", "No data")}</Pill>;
}

