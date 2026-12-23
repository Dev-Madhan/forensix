"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence, LayoutGroup } from "motion/react";
import { cn } from "@/lib/utils";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import { NavUser } from "@/components/layout/nav-user";
import {
  LayoutDashboard,
  Folder,
  Database,
  PenLine,
  FileText,
  Paperclip,
  BarChart3,
  Settings,
  HelpCircle,
} from "lucide-react";
import { authClient } from "@/lib/auth-client";

const navSections = [
  {
    label: "INVESTIGATION",
    items: [
      {
        title: "Cases",
        url: "/dashboard/cases",
        icon: Folder,
      },
      {
        title: "Criminal Database",
        url: "/dashboard/criminals",
        icon: Database,
      },
      {
        title: "Sketch Generator",
        url: "/sketch",
        icon: PenLine,
      },
    ],
  },
  {
    label: "RESOURCES",
    items: [
      {
        title: "Reports",
        url: "/dashboard/reports",
        icon: FileText,
      },
      {
        title: "Evidence",
        url: "/dashboard/evidence",
        icon: Paperclip,
      },
      {
        title: "Analytics",
        url: "/dashboard/analytics",
        icon: BarChart3,
      },
    ],
  },
];

const secondaryItems = [
  {
    title: "Settings",
    url: "/dashboard/settings",
    icon: Settings,
  },
  {
    title: "Help & Support",
    url: "/help",
    icon: HelpCircle,
  },
];

function NavUserSessionFallback() {
  const { data: session } = authClient.useSession();
  return (
    <NavUser
      user={{
        name: session?.user?.name || "Investigator",
        email: session?.user?.email || "officer@forensix.gov",
        avatar: session?.user?.image || undefined,
        role: (session?.user as { role?: string })?.role || "INVESTIGATOR",
      }}
    />
  );
}

interface AppSidebarProps extends React.ComponentProps<typeof Sidebar> {
  user?: {
    name: string;
    email: string;
    avatar?: string;
    role?: string;
  };
  /** When true (e.g. inside route loading.tsx skeletons), skip client session fetch */
  skipSessionFetch?: boolean;
}

export function AppSidebar({ user: propUser, skipSessionFetch = false, ...props }: AppSidebarProps) {
  const pathname = usePathname();
  const [hoveredItem, setHoveredItem] = React.useState<string | null>(null);

  const isDashboardActive = pathname === "/dashboard";

  // Avoid firing a redundant client-side /api/auth/get-session request when the
  // Server Component already provided the authenticated user.
  const resolvedUser = propUser;

  return (
    <Sidebar variant="inset" {...props}>
      {/* Brand Header */}
      <SidebarHeader className="p-4 pb-3">
        <Link
          href="/"
          className="flex items-center gap-2.5 group cursor-pointer"
          title="Return to main page"
        >
          <Image
            src="/images/Logo.png"
            alt="Forensix Logo"
            width={32}
            height={32}
            className="size-8 object-contain rounded-lg shrink-0 group-hover:opacity-90 transition"
            priority
          />
          <span className="font-bold text-lg tracking-tight text-foreground font-heading leading-none">
            Forensix
          </span>
        </Link>
      </SidebarHeader>

      <SidebarContent
        className="px-2"
        onPointerLeave={() => setHoveredItem(null)}
      >
        <LayoutGroup id="sidebar-nav">
          {/* Top Standalone Dashboard Item */}
          <SidebarGroup className="py-1">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={isDashboardActive}
                  onPointerEnter={() => setHoveredItem("Dashboard")}
                  className={cn(
                    "relative z-0 gap-3 py-2.5 text-sm font-medium transition-colors duration-200 hover:!bg-transparent cursor-pointer",
                    isDashboardActive
                      ? "text-[#a594fd] font-semibold"
                      : "text-muted-foreground hover:text-foreground",
                    "!bg-transparent"
                  )}
                  render={<Link href="/dashboard" />}
                >
                  {/* Active background pill */}
                  {isDashboardActive && (
                    <motion.div
                      layoutId="sidebar-active-pill"
                      className="absolute inset-0 z-[-1] rounded-md bg-[#665AEF]/15"
                      transition={{
                        type: "spring",
                        stiffness: 350,
                        damping: 30,
                        mass: 0.8,
                      }}
                    />
                  )}
                  {/* Active left indicator bar */}
                  {isDashboardActive && (
                    <motion.div
                      layoutId="sidebar-active-indicator"
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#665AEF]"
                      transition={{
                        type: "spring",
                        stiffness: 350,
                        damping: 30,
                        mass: 0.8,
                      }}
                    />
                  )}
                  {/* Hover background pill */}
                  <AnimatePresence>
                    {hoveredItem === "Dashboard" && !isDashboardActive && (
                      <motion.div
                        layoutId="sidebar-hover"
                        className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{
                          type: "spring",
                          stiffness: 350,
                          damping: 30,
                          mass: 0.8,
                        }}
                      />
                    )}
                  </AnimatePresence>
                  <LayoutDashboard
                    className={cn(
                      "size-4 shrink-0 transition-colors duration-200",
                      isDashboardActive ? "text-[#a594fd]" : "text-muted-foreground"
                    )}
                  />
                  <span>Dashboard</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>

          {/* Sections: INVESTIGATION & RESOURCES */}
          {navSections.map((section) => (
            <SidebarGroup key={section.label} className="py-2">
              <SidebarGroupLabel className="text-[11px] font-semibold tracking-wider text-muted-foreground/70 uppercase px-3">
                {section.label}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {section.items.map((item) => {
                    const isActive =
                      pathname.startsWith(item.url) ||
                      (item.title === "Cases" && pathname.startsWith("/case-details"));
                    const isHovered = hoveredItem === item.title;
                    return (
                      <SidebarMenuItem key={item.title}>
                        <SidebarMenuButton
                          isActive={isActive}
                          onPointerEnter={() => setHoveredItem(item.title)}
                          className={cn(
                            "relative z-0 gap-3 py-2 text-sm transition-colors duration-200 hover:!bg-transparent cursor-pointer",
                            isActive
                              ? "text-[#a594fd] font-medium"
                              : "text-muted-foreground hover:text-foreground",
                            "!bg-transparent"
                          )}
                          render={<Link href={item.url} />}
                        >
                          {/* Active background pill */}
                          {isActive && (
                            <motion.div
                              layoutId="sidebar-active-pill"
                              className="absolute inset-0 z-[-1] rounded-md bg-[#665AEF]/15"
                              transition={{
                                type: "spring",
                                stiffness: 350,
                                damping: 30,
                                mass: 0.8,
                              }}
                            />
                          )}
                          {/* Active left indicator bar */}
                          {isActive && (
                            <motion.div
                              layoutId="sidebar-active-indicator"
                              className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#665AEF]"
                              transition={{
                                type: "spring",
                                stiffness: 350,
                                damping: 30,
                                mass: 0.8,
                              }}
                            />
                          )}
                          {/* Hover background pill */}
                          <AnimatePresence>
                            {isHovered && !isActive && (
                              <motion.div
                                layoutId="sidebar-hover"
                                className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{
                                  type: "spring",
                                  stiffness: 350,
                                  damping: 30,
                                  mass: 0.8,
                                }}
                              />
                            )}
                          </AnimatePresence>
                          <item.icon className="size-4 shrink-0 transition-colors duration-200" />
                          <span>{item.title}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}

          {/* Secondary items: Settings & Help & Support */}
          <SidebarGroup className="mt-auto py-2">
            <SidebarGroupContent>
              <SidebarMenu>
                {secondaryItems.map((item) => {
                  const isActive = pathname.startsWith(item.url);
                  const isHovered = hoveredItem === item.title;
                  return (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton
                        isActive={isActive}
                        onPointerEnter={() => setHoveredItem(item.title)}
                        className={cn(
                          "relative z-0 gap-3 py-2 text-sm transition-colors duration-200 hover:!bg-transparent cursor-pointer",
                          isActive
                            ? "text-[#a594fd] font-medium"
                            : "text-muted-foreground hover:text-foreground",
                          "!bg-transparent"
                        )}
                        render={<Link href={item.url} />}
                      >
                        {isActive && (
                          <motion.div
                            layoutId="sidebar-active-pill"
                            className="absolute inset-0 z-[-1] rounded-md bg-[#665AEF]/15"
                            transition={{
                              type: "spring",
                              stiffness: 350,
                              damping: 30,
                              mass: 0.8,
                            }}
                          />
                        )}
                        <AnimatePresence>
                          {isHovered && !isActive && (
                            <motion.div
                              layoutId="sidebar-hover"
                              className="absolute inset-0 z-[-1] rounded-md bg-accent/80"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{
                                type: "spring",
                                stiffness: 350,
                                damping: 30,
                                mass: 0.8,
                              }}
                            />
                          )}
                        </AnimatePresence>
                        <item.icon className="size-4 shrink-0 transition-colors duration-200" />
                        <span>{item.title}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </LayoutGroup>
      </SidebarContent>

      {/* User profile dropdown component */}
      <SidebarFooter className="p-2">
        {resolvedUser ? (
          <NavUser user={resolvedUser} />
        ) : skipSessionFetch ? (
          <div className="flex items-center gap-2.5 p-2 rounded-lg">
            <div className="size-8 rounded-lg bg-muted animate-pulse shrink-0" />
            <div className="flex-1 space-y-1.5 min-w-0">
              <div className="h-3 w-24 rounded bg-muted animate-pulse" />
              <div className="h-2.5 w-32 rounded bg-muted/70 animate-pulse" />
            </div>
          </div>
        ) : (
          <NavUserSessionFallback />
        )}
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
