import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { REPORT_TYPES, type ForensicReportType } from "@/features/reports/metadata";
import { getRelatedRecordSummary } from "@/features/reports/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ recordId: string }> }
) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { recordId } = await context.params;
  if (!recordId || recordId.length > 120) {
    return NextResponse.json({ error: "Invalid record identifier." }, { status: 400 });
  }

  const sp = request.nextUrl.searchParams;
  const rawType = sp.get("type") || "CASE_REPORT";
  const type: ForensicReportType = (REPORT_TYPES as readonly string[]).includes(rawType)
    ? (rawType as ForensicReportType)
    : "CASE_REPORT";
  const from = sp.get("from") || undefined;
  const to = sp.get("to") || undefined;

  try {
    const summary = await getRelatedRecordSummary(
      type,
      decodeURIComponent(recordId),
      from,
      to
    );
    if (!summary) {
      return NextResponse.json({ error: "Record not found." }, { status: 404 });
    }
    return NextResponse.json(
      { summary },
      { status: 200, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } }
    );
  } catch (err) {
    console.error("[Reports Record Summary API] failed:", err);
    return NextResponse.json(
      { error: "Unable to load live record summary." },
      { status: 503 }
    );
  }
}
