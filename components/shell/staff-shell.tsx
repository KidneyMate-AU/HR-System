"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@/components/ui/sidebar";
import { isNavItemActive, staffNavFor } from "@/components/shell/nav-config";
import { NotificationBell } from "@/components/shell/notification-bell";
import { UserMenu } from "@/components/shell/user-menu";

type StaffShellProps = {
  orgName: string;
  engagementType: "employee" | "contractor";
  user: { name: string; email: string };
  children: React.ReactNode;
};

export function StaffShell({ orgName, engagementType, user, children }: StaffShellProps) {
  const pathname = usePathname();
  const nav = staffNavFor(engagementType);

  return (
    <SidebarProvider>
      {/* Desktop: a fixed-width sidebar. Below md the bottom tab bar takes over. */}
      <Sidebar
        collapsible="none"
        aria-label="Staff navigation"
        className="sticky top-0 hidden h-svh shrink-0 border-r border-sidebar-border md:flex"
      >
        <SidebarHeader className="h-12 justify-center border-b border-sidebar-border px-4 py-0">
          <span className="truncate text-sm font-semibold">{orgName}</span>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {nav.map((item) => {
                  const active = isNavItemActive(item.href, pathname);
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        isActive={active}
                        render={<Link href={item.href} aria-current={active ? "page" : undefined} />}
                      >
                        <item.icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-4 md:px-6">
          <span className="min-w-0 truncate text-sm font-semibold md:hidden">{orgName}</span>
          <div className="ml-auto flex items-center gap-1">
            <NotificationBell />
            <UserMenu name={user.name} email={user.email} />
          </div>
        </header>
        <main className="flex-1 px-4 pt-5 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:px-6 md:py-6">
          {children}
        </main>
      </div>

      <nav
        aria-label="Primary"
        data-slot="staff-tab-bar"
        className="fixed inset-x-0 bottom-0 z-20 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${nav.length}, minmax(0, 1fr))` }}>
          {nav.map((item) => {
            const active = isNavItemActive(item.href, pathname);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex min-h-14 min-w-11 flex-col items-center justify-center gap-0.5 text-[11px] font-medium outline-none focus-visible:bg-muted",
                    active
                      ? "text-brand-text before:absolute before:top-0 before:left-1/2 before:h-0.5 before:w-8 before:-translate-x-1/2 before:rounded-b-sm before:bg-brand"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <item.icon aria-hidden className="size-5" />
                  <span>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </SidebarProvider>
  );
}
