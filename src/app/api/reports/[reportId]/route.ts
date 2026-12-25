import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { REPORT_CLASSIFICATIONS } from "@/features/reports/metadata";
import {
  archiveOrRestoreReport,
  deleteReportOnly,
  getReportDetail,
  updateReportMetadata,
  type SessionActor,
} from "@/features/reports/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("archive") }),
  z.object({ action: z.literal("restore") }),
  z.object({ action: z.literal("regenerate") }),
  z.object({
    action: z.literal("edit"),
    title: z.string().trim().min(3).max(140).optional(),
    notes: z.string().trim().max(2000).optional(),
    classification: z.enum(REPORT_CLASSIFICATIONS).optional(),
  }),
]);

function toActor(user: { id: string; name?: string | null; email?: string | null; role?: string }): SessionActor {
  return {
    id: user.id,
    name: user.name || "Investigator",
    email: user.email || "officer@forensix.gov",
    role: user.role || "INVESTIGATOR",
  };
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ reportId: string }> }
) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { reportId } = await context.params;
  if (!reportId || reportId.length > 120) {
    return NextResponse.json({ error: "Invalid report ID." }, { status: 400 });
  }

  try {
    const report = await getReportDetail(
      reportId,
      toActor(session.user as { id: string; name?: string | null; email?: string | null; role?: string }),
      { auditView: true }
    );
    if (!report) {
      return NextResponse.json({ error: "Report not found." }, { status: 404 });
    }
    return NextResponse.json(
      { report },
      { status: 200, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } }
    );
  } catch (err) {
    console.error("[Reports Detail API] failed:", err);
    return NextResponse.json({ error: "Failed to load report." }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ reportId: string }> }
) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { reportId } = await context.params;
  const rawBody = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  }

  try {
    const actor = toActor(
      session.user as { id: string; name?: string | null; email?: string | null; role?: string }
    );
    const res =
      parsed.data.action === "edit"
        ? await updateReportMetadata(
            reportId,
            {
              title: parsed.data.title,
              notes: parsed.data.notes,
              classification: parsed.data.classification,
            },
            actor
          )
        : await archiveOrRestoreReport(reportId, parsed.data.action, actor);
    if (res.error) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({ success: true, report: res.report }, { status: 200 });
  } catch (err) {
    console.error("[Reports PATCH API] failed:", err);
    return NextResponse.json({ error: "Failed to update report." }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ reportId: string }> }
) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { reportId } = await context.params;
  if (!reportId || reportId.length > 120) {
    return NextResponse.json({ error: "Invalid report ID." }, { status: 400 });
  }

  try {
    const res = await deleteReportOnly(
      reportId,
      toActor(session.user as { id: string; name?: string | null; email?: string | null; role?: string })
    );
    if (res.error) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (err) {
    console.error("[Reports DELETE API] failed:", err);
    return NextResponse.json({ error: "Failed to delete report." }, { status: 500 });
  }
}
