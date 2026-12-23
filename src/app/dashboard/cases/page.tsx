import Link from "next/link";
import { Prisma, CaseStatus } from "@prisma/client";
import { getSessionUser } from "@/lib/session";
import { prisma, withDbRetry } from "@/lib/prisma";
import { getCaseMetrics } from "@/features/cases/queries";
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
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import { CaseSectionCards } from "@/features/cases/components/case-section-cards";
import { CasesTable, type CaseItem } from "@/features/cases/components/cases-table";
import { getSafeStorageUrl } from "@/lib/storage-url";

export const metadata = {
  title: "Case | Forensix",
  description: "Comprehensive records, suspect profiles, and forensic tracking in one place.",
};

function mapUiStatusToEnum(raw?: string): CaseStatus | undefined {
  if (!raw || raw === "ALL" || raw === "All Statuses") return undefined;
  const norm = raw.trim().toLowerCase();
  if (norm === "open") return CaseStatus.OPEN;
  if (norm.includes("investigat")) return CaseStatus.UNDER_INVESTIGATION;
  if (norm === "archived") return CaseStatus.ARCHIVED;
  if (norm === "closed" || norm === "solved") return CaseStatus.CLOSED;
  if (norm === "cold") return CaseStatus.COLD;
  if (norm === "on hold" || norm === "on_hold") return CaseStatus.ON_HOLD;
  const upper = raw.trim().toUpperCase().replace(/\s+/g, "_");
  if (Object.values(CaseStatus).includes(upper as CaseStatus)) {
    return upper as CaseStatus;
  }
  return undefined;
}

export default async function CasesPage({
  searchParams,
}: {
  searchParams?: Promise<{
    q?: string;
    status?: string;
    type?: string;
    from?: string;
    to?: string;
    page?: string;
    pageSize?: string;
  }>;
}) {
  const sessionUser = await getSessionUser();
  const user = sessionUser
    ? {
        name: sessionUser.name,
        email: sessionUser.email,
        avatar: sessionUser.avatar,
        role: sessionUser.role,
      }
    : undefined;

  const params = searchParams ? await searchParams : {};
  const page = Math.max(1, Number.parseInt(params.page || "1", 10) || 1);
  const pageSize = Math.min(50, Math.max(5, Number.parseInt(params.pageSize || "10", 10) || 10));
  const search = params.q?.trim() || "";
  const statusEnum = mapUiStatusToEnum(params.status);
  const caseType = params.type && params.type !== "ALL" && params.type !== "All Types" ? params.type.trim() : "";

  const whereClause: Prisma.CaseWhereInput = {};
  const andConditions: Prisma.CaseWhereInput[] = [];

  if (statusEnum) {
    whereClause.status = statusEnum;
  }

  if (search) {
    andConditions.push({
      OR: [
        { title: { contains: search, mode: "insensitive" } },
        { caseNumber: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { assignedTo: { name: { contains: search, mode: "insensitive" } } },
      ],
    });
  }

  if (caseType) {
    andConditions.push({
      OR: [
        { description: { contains: caseType, mode: "insensitive" } },
        { title: { contains: caseType, mode: "insensitive" } },
      ],
    });
  }

  if (params.from || params.to) {
    const createdFilter: Prisma.DateTimeFilter = {};
    if (params.from) {
      const d = new Date(params.from);
      if (!Number.isNaN(d.getTime())) createdFilter.gte = d;
    }
    if (params.to) {
      const d = new Date(params.to);
      if (!Number.isNaN(d.getTime())) {
        d.setHours(23, 59, 59, 999);
        createdFilter.lte = d;
      }
    }
    if (createdFilter.gte || createdFilter.lte) {
      whereClause.createdAt = createdFilter;
    }
  }

  if (andConditions.length > 0) {
    whereClause.AND = andConditions;
  }

  // Server-side pagination + total count + cached single-SQL metrics executed in parallel
  const [metrics, paginated] = await Promise.all([
    getCaseMetrics(),
    withDbRetry(async () => {
      const [rows, total] = await Promise.all([
        prisma.case.findMany({
          where: whereClause,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true,
            caseNumber: true,
            title: true,
            description: true,
            status: true,
            createdAt: true,
            assignedTo: {
              select: {
                name: true,
              },
            },
            evidences: {
              orderBy: { uploadedAt: "desc" },
              take: 6,
              select: {
                id: true,
                title: true,
                fileName: true,
                fileUrl: true,
                storageKey: true,
                fileSize: true,
                mimeType: true,
                category: true,
                source: true,
                uploadedAt: true,
              },
            },
            sketches: {
              orderBy: { createdAt: "desc" },
              take: 4,
              select: {
                id: true,
                description: true,
                createdAt: true,
                imageUrl: true,
              },
            },
          },
        }),
        prisma.case.count({ where: whereClause }),
      ]);
      return { rows, total };
    }).catch((error) => {
      console.error("Failed to query paginated cases from database:", error);
      return { rows: [], total: 0 };
    }),
  ]);

  const dbCases: CaseItem[] = paginated.rows.map((c) => {
    let location = "Chennai, TN";
    let extractedType = "Transit Crime";
    if (c.description) {
      const locMatch = c.description.match(/Incident Location:\s*([^\n\r]+)/i);
      if (locMatch && locMatch[1]) {
        location = locMatch[1].trim();
      }
      const typeMatch = c.description.match(/Case Type:\s*([^\n\r]+)/i);
      if (typeMatch && typeMatch[1]) {
        extractedType = typeMatch[1].trim();
      }
    }

    const media: import("@/features/cases/types").CaseMediaItem[] = [];

    for (const ev of c.evidences) {
      const ext = (ev.fileName || "").split(".").pop()?.toLowerCase() || "";
      const isImg =
        ev.category === "IMAGE" ||
        (ev.mimeType && ev.mimeType.startsWith("image/")) ||
        ["jpg", "jpeg", "png", "webp", "gif", "svg", "bmp"].includes(ext);
      const isVid =
        ev.category === "VIDEO" ||
        (ev.mimeType && ev.mimeType.startsWith("video/")) ||
        ["mp4", "mkv", "avi", "mov", "webm", "m4v"].includes(ext);
      const isAud =
        ev.category === "AUDIO" ||
        (ev.mimeType && ev.mimeType.startsWith("audio/")) ||
        ["mp3", "wav", "m4a", "ogg", "flac"].includes(ext);

      let cat: import("@/features/cases/types").CaseMediaItem["category"] = "DOCUMENT";
      if (isImg) cat = "IMAGE";
      else if (isVid) cat = "VIDEO";
      else if (isAud) cat = "AUDIO";

      const safeUrl =
        getSafeStorageUrl(
          ev.storageKey || ev.fileUrl,
          cat === "IMAGE" ? "/images/evidence/cctv_footage_01.jpg" : undefined,
          { width: 512 }
        ) ||
        ev.fileUrl ||
        "/images/evidence/cctv_footage_01.jpg";

      media.push({
        id: ev.id,
        title: ev.title || ev.fileName,
        category: cat,
        source: ev.source || "CRIME_SCENE",
        fileUrl: safeUrl,
        fileName: ev.fileName,
        fileSize: ev.fileSize,
        mimeType: ev.mimeType,
        uploadedAt: new Date(ev.uploadedAt).toISOString(),
        metadata: {
          cameraName: cat === "VIDEO" ? "CAM-01 [REC]" : undefined,
          timestamp: new Date(ev.uploadedAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
          location,
        },
      });
    }

    for (const sk of c.sketches) {
      // Never inline multi-MB data URIs into RSC flight payload
      const safeSketchUrl = sk.imageUrl?.startsWith("data:")
        ? `/api/sketches/${encodeURIComponent(sk.id)}/image?source=sketch&w=512`
        : getSafeStorageUrl(sk.imageUrl, "/images/sketches/sketch-01.jpg", { width: 512 }) ||
          "/images/sketches/sketch-01.jpg";

      media.push({
        id: sk.id,
        title: sk.description || "AI Forensic Composite Sketch",
        category: "SKETCH",
        source: "FORENSIC_STUDIO",
        fileUrl: safeSketchUrl,
        fileName: `sketch_${sk.id.slice(0, 8)}.png`,
        fileSize: 1024 * 512,
        mimeType: "image/png",
        uploadedAt: new Date(sk.createdAt).toISOString(),
        metadata: {
          cameraName: "AI COMPOSITE",
          timestamp: new Date(sk.createdAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        },
      });
    }

    let mappedStatus: CaseItem["status"] = "Open";
    if (c.status === "UNDER_INVESTIGATION") mappedStatus = "Under Investigation";
    else if (c.status === "ARCHIVED") mappedStatus = "Archived";
    else if (c.status === "CLOSED") mappedStatus = "Closed";
    else if (c.status === "COLD" || c.status === "ON_HOLD") mappedStatus = "Cold";

    return {
      id: c.id,
      caseNumber: c.caseNumber,
      title: c.title,
      type: extractedType,
      location,
      date: new Date(c.createdAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
      timestamp: new Date(c.createdAt).toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
      }),
      status: mappedStatus,
      description: c.description || undefined,
      assignedTo: c.assignedTo?.name || "Lead Investigator",
      media,
    };
  });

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
                  <BreadcrumbPage>Case</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </div>
        </header>
        <div className="flex flex-1 flex-col">
          <div className="flex flex-col gap-6 p-4 sm:p-6 lg:p-8 w-full transition-all duration-400 ease-[cubic-bezier(0.16,1,0.3,1)]">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl font-heading">
                  Investigation Files
                </h1>
                <p className="text-sm text-muted-foreground">
                  Comprehensive records, suspect profiles, and forensic tracking in one place.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Button
                  className="h-10 gap-2 rounded-lg bg-[#665AEF] hover:bg-[#5749DF] text-white text-sm font-medium cursor-pointer shadow-sm shadow-[#665AEF]/25 px-4"
                  render={<Link href="/case-details/new" />}
                  nativeButton={false}
                >
                  <Plus className="size-4" />
                  <span>New Case</span>
                </Button>
              </div>
            </div>

            <CaseSectionCards metrics={metrics} />

            <CasesTable
              initialCases={dbCases}
              totalCount={paginated.total}
              initialPage={page}
              pageSize={pageSize}
              initialFilters={{
                q: search,
                status: params.status || null,
                type: caseType || null,
                from: params.from || undefined,
                to: params.to || undefined,
              }}
            />
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
