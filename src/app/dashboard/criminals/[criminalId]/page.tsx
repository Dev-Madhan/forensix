import { getCriminalById } from "@/features/criminals/queries";
import { getCriminalSlug } from "@/features/criminals/slug";
import { getSafeStorageUrl } from "@/lib/storage-url";
import { getSessionUser } from "@/lib/session";
import { notFound, redirect } from "next/navigation";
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
import { CriminalProfileHeader } from "@/features/criminals/components/profile/criminal-profile-header";
import { CriminalProfileTabs } from "@/features/criminals/components/profile/criminal-profile-tabs";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ criminalId: string }>;
}) {
  const resolvedParams = await params;
  try {
    const criminal = await getCriminalById(resolvedParams.criminalId);
    return {
      title: `${criminal.firstName} ${criminal.lastName} | Criminal Profile | Forensix`,
      description: `Criminal profile for ${criminal.firstName} ${criminal.lastName} (${criminal.criminalId}). Status: ${criminal.status}.`,
    };
  } catch {
    return {
      title: "Criminal Not Found | Forensix",
    };
  }
}

export default async function CriminalProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ criminalId: string }>;
  searchParams?: Promise<{ tab?: string; record?: string }>;
}) {
  const resolvedParams = await params;
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const initialTab =
    typeof resolvedSearchParams?.tab === "string"
      ? resolvedSearchParams.tab
      : undefined;

  let criminal;
  try {
    criminal = await getCriminalById(resolvedParams.criminalId);
  } catch {
    notFound();
  }

  // Canonical Slug Redirection: enforce clean human-readable URLs in browser address bar
  const canonicalSlug = getCriminalSlug(criminal);
  if (resolvedParams.criminalId !== canonicalSlug) {
    const searchString = resolvedSearchParams
      ? new URLSearchParams(
          Object.entries(resolvedSearchParams).filter(
            ([_, v]) => typeof v === "string"
          ) as [string, string][]
        ).toString()
      : "";
    redirect(
      `/dashboard/criminals/${canonicalSlug}${
        searchString ? `?${searchString}` : ""
      }`
    );
  }

  // Resolve private Tigris S3 storage key to 512px preview derivative (original untouched)
  const mugshotDisplayUrl = getSafeStorageUrl(criminal.mugshotUrl, "/images/suspects/arun-prakash.jpg", { width: 512 });

  const sessionUser = await getSessionUser();
  const user = sessionUser
    ? {
        name: sessionUser.name,
        email: sessionUser.email,
        avatar: sessionUser.avatar,
        role: sessionUser.role,
      }
    : undefined;

  return (
    <SidebarProvider>
      <AppSidebar user={user} />
      <SidebarInset>
        <div className="flex flex-col min-h-screen">
          {/* Top Sticky Breadcrumbs & Navigation Header */}
          <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b border-border/60 bg-background/80 px-3 sm:px-6 backdrop-blur-md">
            <SidebarTrigger className="-ml-1 size-7 text-muted-foreground hover:text-foreground cursor-pointer" />
            <div className="h-4 w-px bg-border/60 mx-1" />
            <Breadcrumb className="overflow-hidden min-w-0">
              <BreadcrumbList className="flex-nowrap overflow-x-auto scrollbar-none [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden whitespace-nowrap text-xs sm:text-sm">
                <BreadcrumbItem className="hidden sm:inline-flex">
                  <BreadcrumbLink href="/dashboard">Dashboard</BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator className="hidden sm:inline-flex" />
                <BreadcrumbItem>
                  <BreadcrumbLink href="/dashboard/criminals">Criminals</BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage className="font-semibold text-foreground">
                    {criminal.firstName} {criminal.lastName}
                  </BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </header>

          <main className="flex flex-1 flex-col gap-6 p-4 sm:p-6 lg:p-8">
            <CriminalProfileHeader
              criminal={criminal}
              mugshotDisplayUrl={mugshotDisplayUrl}
            />
            <CriminalProfileTabs
              criminal={criminal}
              mugshotDisplayUrl={mugshotDisplayUrl}
              initialTab={initialTab}
            />
          </main>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
