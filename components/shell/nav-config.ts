import { CalendarClockIcon, ClipboardCheckIcon, ClipboardListIcon, ClockIcon, HouseIcon, LayoutDashboardIcon, ListTodoIcon, MessageSquareIcon, SettingsIcon, UserRoundIcon, UsersIcon, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

// Later phases insert their sections in the R§21 order.
export const ADMIN_NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: LayoutDashboardIcon },
  { href: "/employees", label: "People", icon: UsersIcon },
  { href: "/attendance", label: "Attendance", icon: ClockIcon },
  { href: "/availability", label: "Availability", icon: CalendarClockIcon },
  { href: "/approvals", label: "Approvals", icon: ClipboardCheckIcon },
  { href: "/work-updates", label: "Work Updates", icon: ClipboardListIcon },
  { href: "/tasks", label: "Tasks", icon: ListTodoIcon },
  { href: "/requests", label: "Requests", icon: MessageSquareIcon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
];

export const STAFF_NAV: NavItem[] = [
  { href: "/", label: "Home", icon: HouseIcon },
  { href: "/attendance", label: "Attendance", icon: ClockIcon },
  { href: "/availability", label: "Availability", icon: CalendarClockIcon },
  { href: "/tasks", label: "Tasks", icon: ListTodoIcon },
  { href: "/work-updates", label: "Work Updates", icon: ClipboardListIcon },
  { href: "/requests", label: "Requests", icon: MessageSquareIcon },
  { href: "/profile", label: "Profile", icon: UserRoundIcon },
];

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
