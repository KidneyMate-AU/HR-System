"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LiveClock } from "@/components/shell/live-clock";
import { ADMIN_NAV, isNavItemActive } from "@/components/shell/nav-config";
import { TimezoneSelect } from "@/components/shell/timezone-select";
import { NotificationBell } from "@/components/shell/notification-bell";
import { UserMenu } from "@/components/shell/user-menu";
import type { SupportedTimeZone } from "@/lib/time/zones";

type AdminShellProps = {
  orgName: string;
  logoPath: string | null;
  user: { name: string; email: string; displayTz: SupportedTimeZone };
  defaultSidebarOpen: boolean;
  children: React.ReactNode;
};

function AdminNav() {
  const pathname = usePathname();
  const { isMobile, setOpenMobile } = useSidebar();

  return (
    <SidebarMenu className="gap-0.5">
      {ADMIN_NAV.map((item) => {
        const active = isNavItemActive(item.href, pathname);
        return (
          <SidebarMenuItem key={item.href}>
            <SidebarMenuButton
              isActive={active}
              tooltip={item.label}
              render={
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    if (isMobile) setOpenMobile(false);
                  }}
                />
              }
            >
              <item.icon />
              <span>{item.label}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

export function AdminShell({ orgName, logoPath, user, defaultSidebarOpen, children }: AdminShellProps) {
  return (
    <TooltipProvider>
      <SidebarProvider defaultOpen={defaultSidebarOpen}>
        <Sidebar collapsible="icon" aria-label="Admin navigation">
          <SidebarHeader className="h-12 flex-row items-center border-b border-sidebar-border px-2 py-0">
            <SidebarTrigger className="hidden md:inline-flex" />
            <span className="truncate px-1 text-xs font-medium text-muted-foreground group-data-[collapsible=icon]:hidden md:hidden">
              {orgName}
            </span>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <AdminNav />
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarRail />
        </Sidebar>
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-3 md:px-4">
            <SidebarTrigger className="md:hidden" />
            {logoPath ? (
              // eslint-disable-next-line @next/next/no-img-element -- a signed redirect, not an optimisable static image
              <img
                src={`/api/org-logo?v=${encodeURIComponent(logoPath)}`}
                alt={orgName}
                className="max-h-8 max-w-40 min-w-0 object-contain"
              />
            ) : (
              <span className="min-w-0 truncate text-sm font-semibold">{orgName}</span>
            )}
            <div className="ml-auto flex items-center gap-2">
              <div className="hidden items-center sm:flex">
                <LiveClock timeZone={user.displayTz} />
              </div>
              {/* Below sm the zone collapses to its globe icon; the trigger keeps its accessible name. */}
              <div className="max-sm:[&_[data-slot=select-value]]:hidden">
                <TimezoneSelect value={user.displayTz} />
              </div>
              <NotificationBell />
              <UserMenu name={user.name} email={user.email} />
            </div>
          </header>
          <div className="flex-1 px-4 py-5 md:px-6 md:py-6">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
