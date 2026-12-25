import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { REPORT_TYPES, type ForensicReportType } from "@/features/reports/metadata";
import { searchRelatedRecords } from "@/features/reports/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const rawType = sp.get("type") || "CASE_REPORT";
  const type: ForensicReportType = (REPORT_TYPES as readonly string[]).includes(rawType)
    ? (rawType as ForensicReportType)
    : "CASE_REPORT";
  const q = sp.get("q") || "";
  const page = Math.max(1, Number.parseInt(sp.get("page") || "1", 10) || 1);
  const pageSize = Math.min(50, Math.max(5, Number.parseInt(sp.get("pageSize") || "20", 10) || 20));

  try {
    const result = await searchRelatedRecords(type, q, page, pageSize);
    return NextResponse.json(
      result,
      { status: 200, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } }
    );
  } catch (err) {
    console.error("[Reports Records API] failed:", err);
    return NextResponse.json(
      { error: "Unable to search authorized records." },
      { status: 503 }
    );
  }
}
