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
  getEvidenceFilterOptions,
  listEvidence,
} from "@/features/evidence/service";
import type { EvidenceListResponse } from "@/features/evidence/types";
import { EvidenceWorkspaceClient } from "@/features/evidence/components/evidence-workspace-client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Evidence | Forensix",
  description: "Organize, review, and manage evidence across investigations.",
};

function emptyResponse(): EvidenceListResponse {
  return {
    items: [],
    totalCount: 0,
    page: 1,
    pageSize: 12,
    pageCount: 1,
    counts: { ALL: 0, IMAGE: 0, VIDEO: 0, DOCUMENT: 0, AUDIO: 0, OTHER: 0 },
    availableTags: [],
  };
}

export default async function EvidencePage() {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    redirect("/auth?callbackUrl=%2Fdashboard%2Fevidence");
  }

  const user = {
    name: sessionUser.name,
    email: sessionUser.email,
    avatar: sessionUser.avatar,
    role: sessionUser.role,
  };

  let initialData = emptyResponse();
  let cases: Awaited<ReturnType<typeof getEvidenceFilterOptions>>["cases"] = [];
  let uploaders: Awaited<ReturnType<typeof getEvidenceFilterOptions>>["uploaders"] = [];
  let initialError: string | null = null;

  try {
    const [listed, options] = await Promise.all([
      listEvidence(
        {
          id: sessionUser.id,
          name: sessionUser.name,
          email: sessionUser.email,
          role: sessionUser.role,
        },
        { page: 1, pageSize: 12 }
      ),
      getEvidenceFilterOptions(),
    ]);
    initialData = listed;
    cases = options.cases;
    uploaders = options.uploaders;
  } catch (err) {
    console.error("[Evidence Page] Initial load error:", err);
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
                <BreadcrumbItem>
                  <BreadcrumbPage>Evidence</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </header>

        <div className="flex flex-1 flex-col min-w-0">
          <EvidenceWorkspaceClient
            initialData={initialData}
            cases={cases}
            uploaders={uploaders}
            initialError={initialError}
          />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
