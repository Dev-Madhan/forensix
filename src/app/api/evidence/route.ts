import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import {
  EVIDENCE_CATEGORIES,
  EVIDENCE_SORT_OPTIONS,
  type EvidenceCategoryTab,
  type EvidenceSortKey,
} from "@/features/evidence/types";
import { listEvidence, type EvidenceActor } from "@/features/evidence/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function toActor(user: {
  id: string;
  name?: string | null;
  email?: string | null;
  role?: string;
}): EvidenceActor {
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
  const rawCat = (sp.get("category") || "ALL").toUpperCase();
  const category: EvidenceCategoryTab = (EVIDENCE_CATEGORIES as readonly string[]).includes(rawCat)
    ? (rawCat as EvidenceCategoryTab)
    : "ALL";

  const rawSort = sp.get("sort") || "newest";
  const sort: EvidenceSortKey = EVIDENCE_SORT_OPTIONS.some((o) => o.value === rawSort)
    ? (rawSort as EvidenceSortKey)
    : "newest";

  const page = Math.max(1, Number.parseInt(sp.get("page") || "1", 10) || 1);
  const pageSize = Math.min(48, Math.max(4, Number.parseInt(sp.get("pageSize") || "12", 10) || 12));

  try {
    const result = await listEvidence(
      toActor(
        session.user as { id: string; name?: string | null; email?: string | null; role?: string }
      ),
      {
        q: sp.get("q") || undefined,
        category,
        caseId: sp.get("caseId") || undefined,
        status: sp.get("status") || undefined,
        source: sp.get("source") || undefined,
        uploadedBy: sp.get("uploadedBy") || undefined,
        tag: sp.get("tag") || undefined,
        from: sp.get("from") || undefined,
        to: sp.get("to") || undefined,
        sort,
        page,
        pageSize,
      }
    );
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
    });
  } catch (err) {
    console.error("[Evidence API] GET failed:", err);
    return NextResponse.json(
      { error: "Unable to load evidence records. Please retry." },
      { status: 503 }
    );
  }
}
