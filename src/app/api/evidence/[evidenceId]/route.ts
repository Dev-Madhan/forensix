import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import {
  deleteEvidenceRecord,
  getEvidenceDetail,
  updateEvidenceRecord,
  type EvidenceActor,
} from "@/features/evidence/service";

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

const patchSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(2000).optional(),
  source: z
    .enum(["CRIME_SCENE", "CCTV", "INVESTIGATOR", "PHONE_RECORD", "LAB_ANALYSIS"])
    .optional(),
  status: z
    .enum(["VERIFIED", "UNDER_REVIEW", "PENDING", "FLAGGED", "REJECTED", "ARCHIVED"])
    .optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(16).optional(),
  caseId: z.string().trim().min(1).max(120).optional(),
  locationFound: z.string().trim().max(200).optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ evidenceId: string }> }
) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { evidenceId } = await context.params;
  if (!evidenceId || evidenceId.length > 120) {
    return NextResponse.json({ error: "Invalid evidence ID." }, { status: 400 });
  }

  try {
    const item = await getEvidenceDetail(
      evidenceId,
      toActor(
        session.user as { id: string; name?: string | null; email?: string | null; role?: string }
      )
    );
    if (!item) {
      return NextResponse.json({ error: "Evidence not found." }, { status: 404 });
    }
    return NextResponse.json(
      { item },
      { status: 200, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } }
    );
  } catch (err) {
    console.error("[Evidence Detail API] GET failed:", err);
    return NextResponse.json({ error: "Failed to load evidence details." }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ evidenceId: string }> }
) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { evidenceId } = await context.params;
  const rawBody = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload." }, { status: 400 });
  }

  try {
    const res = await updateEvidenceRecord(
      evidenceId,
      parsed.data,
      toActor(
        session.user as { id: string; name?: string | null; email?: string | null; role?: string }
      )
    );
    if (res.error) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({ success: true, item: res.item }, { status: 200 });
  } catch (err) {
    console.error("[Evidence Detail API] PATCH failed:", err);
    return NextResponse.json({ error: "Failed to update evidence." }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ evidenceId: string }> }
) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { evidenceId } = await context.params;
  try {
    const res = await deleteEvidenceRecord(
      evidenceId,
      toActor(
        session.user as { id: string; name?: string | null; email?: string | null; role?: string }
      )
    );
    if (res.error) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (err) {
    console.error("[Evidence Detail API] DELETE failed:", err);
    return NextResponse.json({ error: "Failed to delete evidence." }, { status: 500 });
  }
}
