// Named icon imports only: a `import * as Icons` pulls the entire lucide set (~1,500 icons) into the client bundle.
import {
  BarChart3, Bell, Briefcase, Building2, CalendarDays, CheckCheck, Circle, CircleCheck, FileCheck2, FileSignature,
  FileSpreadsheet, FileWarning, Handshake, Info, Landmark, LayoutDashboard, LineChart, Megaphone, Receipt,
  ScrollText, Settings, ShieldCheck, TriangleAlert, Wallet, type LucideIcon,
} from "lucide-react";

export const ICONS: Record<string, LucideIcon> = {
  BarChart3, Bell, Briefcase, Building2, CalendarDays, CheckCheck, Circle, CircleCheck, FileCheck2, FileSignature,
  FileSpreadsheet, FileWarning, Handshake, Info, Landmark, LayoutDashboard, LineChart, Megaphone, Receipt,
  ScrollText, Settings, ShieldCheck, TriangleAlert, Wallet,
};
