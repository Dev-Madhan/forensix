import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { generateReportSchema } from "@/features/reports/metadata";
import {
  createAndPersistReport,
  listReports,
  type SessionActor,
} from "@/features/reports/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function toActor(user: { id: string; name?: string | null; email?: string | null; role?: string }): SessionActor {
  return {
    id: user.id,
    name: user.name || "Investigator",
    email: user.email || "officer@forensix.gov",
    role: user.role || "INVESTIGATOR",
  };
}

export async function GET(request: NextRequest) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const page = Math.max(1, Number.parseInt(sp.get("page") || "1", 10) || 1);
  const pageSize = Math.min(50, Math.max(1, Number.parseInt(sp.get("pageSize") || "5", 10) || 5));
  const sortRaw = sp.get("sort");
  const sort =
    sortRaw === "title" ||
    sortRaw === "status" ||
    sortRaw === "type" ||
    sortRaw === "updated" ||
    sortRaw === "date"
      ? sortRaw
      : "date";
  const order = sp.get("order") === "asc" ? "asc" : "desc";

  try {
    const result = await listReports(
      toActor(
        session.user as {
          id: string;
          name?: string | null;
          email?: string | null;
          role?: string;
        }
      ),
      {
        q: sp.get("q") || undefined,
        type: sp.get("type") || undefined,
        status: sp.get("status") || undefined,
        classification: sp.get("classification") || undefined,
        caseId: sp.get("caseId") || undefined,
        authorId: sp.get("authorId") || undefined,
        from: sp.get("from") || undefined,
        to: sp.get("to") || undefined,
        sort,
        order,
        page,
        pageSize,
      }
    );

    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
    });
  } catch (err) {
    console.error("[Reports API] GET list failed:", err);
    return NextResponse.json(
      { error: "Unable to load reports right now. Please retry." },
      { status: 503 }
    );
  }
}

export async function POST(request: NextRequest) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rawBody = await request.json().catch(() => null);
  if (!rawBody) {
    return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
  }

  const parsed = generateReportSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (parsed.data.dateFrom && parsed.data.dateTo) {
    const f = new Date(parsed.data.dateFrom);
    const t = new Date(parsed.data.dateTo);
    if (!Number.isNaN(f.getTime()) && !Number.isNaN(t.getTime()) && f > t) {
      return NextResponse.json(
        { error: "Start date must be on or before end date." },
        { status: 400 }
      );
    }
  }

  try {
    const { report, deduplicated } = await createAndPersistReport(
      parsed.data,
      toActor(session.user as { id: string; name?: string | null; email?: string | null; role?: string })
    );
    return NextResponse.json(
      { success: true, report, deduplicated },
      { status: deduplicated ? 200 : 201, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[Reports API] POST generate failed:", err);
    const msg = err instanceof Error ? err.message : "Failed to generate report.";
    const status =
      msg.includes("not authorized") || msg.includes("Minimum permitted")
        ? 403
        : msg.includes("not found")
        ? 404
        : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
