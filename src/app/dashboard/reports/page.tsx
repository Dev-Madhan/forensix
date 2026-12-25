import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { AppSidebar } from "@/components/layout/app-sidebar";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import {
  getReportsDashboardStats,
  listReports,
} from "@/features/reports/service";
import {
  computeSafeTrend,
  REPORT_TYPES,
  REPORT_TYPE_COLORS,
  type ReportsDashboardStats,
} from "@/features/reports/metadata";
import { ReportsDashboardClient } from "@/features/reports/components/reports-dashboard-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Reports | Forensix",
  description:
    "Generate, view, and export comprehensive reports on investigations, criminals, and system activity.",
};

function emptyStats(): ReportsDashboardStats {
  return {
    totalReports: computeSafeTrend(0, 0),
    reportsGenerated: computeSafeTrend(0, 0),
    reportsExported: computeSafeTrend(0, 0),
    activeUsers: computeSafeTrend(0, 0),
    overviewSeries: [],
    typeDistribution: REPORT_TYPES.map((type) => ({
      type,
      label:
        type === "CASE_REPORT"
          ? "Case Reports"
          : type === "SUSPECT_PROFILE"
          ? "Suspect Profiles"
          : type === "DATABASE_SEARCH"
          ? "Database Searches"
          : type === "ANALYTICS_REPORT"
          ? "Analytics Reports"
          : type === "EVIDENCE_REPORT"
          ? "Evidence Reports"
          : "Other",
      count: 0,
      percentage: 0,
      color: REPORT_TYPE_COLORS[type],
    })),
    range: "10m",
    granularity: "month",
    rangeDescription: "Monthly report generation and usage statistics.",
    authors: [],
  };
}

export default async function ReportsPage() {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    redirect("/auth?callbackUrl=%2Fdashboard%2Freports");
  }

  const user = {
    name: sessionUser.name,
    email: sessionUser.email,
    avatar: sessionUser.avatar,
    role: sessionUser.role,
  };

  let stats = emptyStats();
  let items: Awaited<ReturnType<typeof listReports>>["items"] = [];
  let totalCount = 0;
  let initialError: string | null = null;

  try {
    const [fetchedStats, fetchedList] = await Promise.all([
      getReportsDashboardStats("10m", undefined, undefined, sessionUser.role),
      listReports(
        {
          id: sessionUser.id,
          name: sessionUser.name,
          email: sessionUser.email,
          role: sessionUser.role,
        },
        { page: 1, pageSize: 5 }
      ),
    ]);
    stats = fetchedStats;
    items = fetchedList.items;
    totalCount = fetchedList.totalCount;
  } catch (err) {
    console.error("[Reports Page] Initial load error:", err);
    initialError =
      "Database service is temporarily unavailable. Retry once connectivity is restored.";
  }

  return (
    <SidebarProvider>
      <AppSidebar user={user} />
      <SidebarInset>
        <header className="flex h-16 shrink-0 items-center gap-2 border-b border-sidebar-border/40">
          <div className="flex items-center gap-2 px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator
              orientation="vertical"
              className="mr-2 data-vertical:h-4 data-vertical:self-auto"
            />
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem className="hidden md:block">
                  <BreadcrumbLink render={<Link href="/dashboard" />}>
                    Dashboard
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden md:block" />
                <BreadcrumbItem>
                  <BreadcrumbPage>Reports</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </header>

        <div className="flex flex-1 flex-col min-w-0">
          <ReportsDashboardClient
            initialStats={stats}
            initialReports={items}
            initialTotalCount={totalCount}
            initialPage={1}
            pageSize={5}
            userRole={sessionUser.role}
            initialError={initialError}
          />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
