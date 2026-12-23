import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { AppSidebar } from "@/components/layout/app-sidebar";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { getCriminalById } from "@/features/criminals/queries";
import { getSafeStorageUrl } from "@/lib/storage-url";
import { getCriminalSlug } from "@/features/criminals/slug";
import { CriminalEditForm } from "@/features/criminals/components/criminal-edit-form";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ criminalId: string }>;
}) {
  const { criminalId } = await params;
  try {
    const criminal = await getCriminalById(criminalId);
    return {
      title: `Edit ${criminal.firstName} ${criminal.lastName} (${criminal.criminalId}) | Forensix`,
      description: `Edit criminal profile, biographical details, biometric records, and classification for ${criminal.criminalId}`,
    };
  } catch {
    return {
      title: "Edit Criminal Profile | Forensix",
    };
  }
}

export default async function CriminalEditPage({
  params,
}: {
  params: Promise<{ criminalId: string }>;
}) {
  const { criminalId } = await params;

  let criminal;
  try {
    criminal = await getCriminalById(criminalId);
  } catch {
    notFound();
  }

  // Canonical Slug Redirection for edit page
  const canonicalSlug = getCriminalSlug(criminal);
  if (criminalId !== canonicalSlug) {
    redirect(`/dashboard/criminals/${canonicalSlug}/edit`);
  }

  // Resolve private Tigris S3 storage key to safe permanent streaming endpoint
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
          {/* Top Breadcrumbs & Navigation Header */}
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
                  <BreadcrumbLink href={`/dashboard/criminals/${getCriminalSlug(criminal)}`}>
                    {criminal.criminalId}
                  </BreadcrumbLink>
                </BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage className="font-semibold text-foreground">
                    Edit Profile
                  </BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </header>

          {/* Main Content Area */}
          <main className="flex-1 p-3.5 sm:p-6 lg:p-8 max-w-full overflow-x-hidden">
            <CriminalEditForm
              criminal={criminal}
              mugshotDisplayUrl={mugshotDisplayUrl}
            />
          </main>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
