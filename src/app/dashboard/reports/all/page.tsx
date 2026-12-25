import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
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
import { listReports } from "@/features/reports/service";
import { AllReportsClient } from "@/features/reports/components/all-reports-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "All Reports | Forensix",
  description: "Full searchable archive of authorized Forensix investigation reports.",
};

export default async function AllReportsPage() {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    redirect("/auth?callbackUrl=%2Fdashboard%2Freports%2Fall");
  }

  const user = {
    name: sessionUser.name,
    email: sessionUser.email,
    avatar: sessionUser.avatar,
    role: sessionUser.role,
  };

  let items: Awaited<ReturnType<typeof listReports>>["items"] = [];
  let totalCount = 0;
  let authors: Array<{ id: string; name: string; role: string }> = [];
  let initialError: string | null = null;

  try {
    const [fetchedList, fetchedAuthors] = await Promise.all([
      listReports(
        {
          id: sessionUser.id,
          name: sessionUser.name,
          email: sessionUser.email,
          role: sessionUser.role,
        },
        { page: 1, pageSize: 10 }
      ),
      prisma.user.findMany({
        select: { id: true, name: true, role: true },
        orderBy: { name: "asc" },
      }),
    ]);
    items = fetchedList.items;
    totalCount = fetchedList.totalCount;
    authors = fetchedAuthors;
  } catch (err) {
    console.error("[All Reports Page] Initial load error:", err);
    initialError = "Database service is temporarily unavailable. Please retry.";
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
                <BreadcrumbItem className="hidden sm:block">
                  <BreadcrumbLink render={<Link href="/dashboard/reports" />}>
                    Reports
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden sm:block" />
                <BreadcrumbItem>
                  <BreadcrumbPage>All Reports</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </header>

        <div className="flex flex-1 flex-col min-w-0">
          <AllReportsClient
            initialReports={items}
            initialTotalCount={totalCount}
            initialPage={1}
            pageSize={10}
            authors={authors}
            userRole={sessionUser.role}
            initialError={initialError}
          />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
