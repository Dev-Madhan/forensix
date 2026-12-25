import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { REPORT_FORMATS, type ForensicReportFormat } from "@/features/reports/metadata";
import { downloadReportPayload } from "@/features/reports/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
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

  const formatParam = request.nextUrl.searchParams.get("format")?.toUpperCase();
  const requestedFormat: ForensicReportFormat | undefined =
    formatParam && (REPORT_FORMATS as readonly string[]).includes(formatParam)
      ? (formatParam as ForensicReportFormat)
      : undefined;
  const isInline = request.nextUrl.searchParams.get("inline") === "true";

  try {
    const res = await downloadReportPayload(
      reportId,
      {
        id: session.user.id,
        name: session.user.name || "Investigator",
        email: session.user.email || "officer@forensix.gov",
        role: (session.user as { role?: string }).role || "INVESTIGATOR",
      },
      requestedFormat
    );

    if ("error" in res) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }

    const disposition = `${isInline ? "inline" : "attachment"}; filename="${res.filename}"`;
    return new NextResponse(new Uint8Array(res.buffer), {
      status: 200,
      headers: {
        "Content-Type": res.contentType,
        "Content-Length": res.buffer.byteLength.toString(),
        "Content-Disposition": disposition,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        Vary: "Cookie",
      },
    });
  } catch (err) {
    console.error("[Reports Download API] failed:", err);
    return NextResponse.json({ error: "Failed to generate report download." }, { status: 500 });
  }
}
