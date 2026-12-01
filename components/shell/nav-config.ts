import { BanknoteIcon, BarChart3Icon, CalendarClockIcon, FileSignatureIcon, WalletIcon, ClipboardCheckIcon, ClipboardListIcon, ClockIcon, HouseIcon, LayoutDashboardIcon, ListTodoIcon, MessageSquareIcon, SettingsIcon, UserRoundIcon, UsersIcon, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; contractorOnly?: boolean };

// Later phases insert their sections in the R§21 order.
export const ADMIN_NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: LayoutDashboardIcon },
  { href: "/employees", label: "People", icon: UsersIcon },
  { href: "/attendance", label: "Attendance", icon: ClockIcon },
  { href: "/availability", label: "Availability", icon: CalendarClockIcon },
  { href: "/approvals", label: "Approvals", icon: ClipboardCheckIcon },
  { href: "/work-updates", label: "Work Updates", icon: ClipboardListIcon },
  { href: "/tasks", label: "Tasks", icon: ListTodoIcon },
  { href: "/finance", label: "Finance", icon: BanknoteIcon },
  { href: "/requests", label: "Requests", icon: MessageSquareIcon },
  { href: "/reports", label: "Reports", icon: BarChart3Icon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
];

export const STAFF_NAV: NavItem[] = [
  { href: "/", label: "Home", icon: HouseIcon },
  { href: "/attendance", label: "Attendance", icon: ClockIcon },
  { href: "/availability", label: "Availability", icon: CalendarClockIcon },
  { href: "/tasks", label: "Tasks", icon: ListTodoIcon },
  { href: "/work-updates", label: "Work Updates", icon: ClipboardListIcon },
  { href: "/payments", label: "Payments", icon: WalletIcon, contractorOnly: true },
  { href: "/agreements", label: "Agreements", icon: FileSignatureIcon },
  { href: "/requests", label: "Requests", icon: MessageSquareIcon },
  { href: "/profile", label: "Profile", icon: UserRoundIcon },
];

/** Staff navigation for a kind of person: contractor-only items are hidden from employees. */
export const staffNavFor = (engagement: "employee" | "contractor"): NavItem[] =>
  STAFF_NAV.filter((i) => !i.contractorOnly || engagement === "contractor");

/** The proxy rewrites hosts to /admin/* or /staff/*; strip that if it ever leaks into the path. */
function portalRelative(pathname: string): string {
  const stripped = pathname.replace(/^\/(admin|staff)(?=\/|$)/, "");
  return stripped === "" ? "/" : stripped;
}

export function isNavItemActive(href: string, pathname: string): boolean {
  const path = portalRelative(pathname);
  if (href === "/") return path === "/";
  return path === href || path.startsWith(`${href}/`);
}
