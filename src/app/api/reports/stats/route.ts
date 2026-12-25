import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { REPORT_RANGES, type ReportRangeKey } from "@/features/reports/metadata";
import { getReportsDashboardStats } from "@/features/reports/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const rawRange = sp.get("range") || "10m";
  const range: ReportRangeKey = (REPORT_RANGES as readonly string[]).includes(rawRange)
    ? (rawRange as ReportRangeKey)
    : "10m";
  const from = sp.get("from") || undefined;
  const to = sp.get("to") || undefined;

  try {
    const actorRole = (session.user as { role?: string }).role || "INVESTIGATOR";
    const stats = await getReportsDashboardStats(range, from, to, actorRole);
    return NextResponse.json(stats, {
      status: 200,
      headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
    });
  } catch (err) {
    console.error("[Reports Stats API] failed:", err);
    return NextResponse.json(
      { error: "Unable to load report statistics." },
      { status: 503 }
    );
  }
}
