import { NextRequest, NextResponse } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { tigris, TIGRIS_BUCKET } from "@/lib/tigris";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ evidenceId: string }> }
) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { evidenceId } = await context.params;
  const ev = await prisma.evidence.findUnique({
    where: { id: evidenceId },
    select: {
      id: true,
      caseId: true,
      fileName: true,
      storageKey: true,
      mimeType: true,
      sha256Hash: true,
    },
  });
  if (!ev) {
    return NextResponse.json({ error: "Evidence not found." }, { status: 404 });
  }

  try {
    const obj = await tigris.send(
      new GetObjectCommand({
        Bucket: TIGRIS_BUCKET,
        Key: ev.storageKey,
      })
    );
    if (!obj.Body) {
      return NextResponse.json({ error: "File bytes unavailable." }, { status: 404 });
    }

    await prisma.auditLog
      .create({
        data: {
          action: "EVIDENCE_DOWNLOADED",
          entityType: "Evidence",
          entityId: ev.id,
          userId: session.user.id,
          details: { fileName: ev.fileName, caseId: ev.caseId },
        },
      })
      .catch(() => {});

    const safeName = ev.fileName.replace(/["\r\n]/g, "_");
    const headers = new Headers({
      "Content-Type": obj.ContentType || ev.mimeType || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Forensix-SHA256": ev.sha256Hash,
      Vary: "Cookie",
    });
    if (obj.ContentLength) {
      headers.set("Content-Length", obj.ContentLength.toString());
    }

    return new NextResponse(obj.Body.transformToWebStream(), {
      status: 200,
      headers,
    });
  } catch (err) {
    console.error("[Evidence Download API] failed:", err);
    return NextResponse.json(
      { error: "Unable to download evidence file." },
      { status: 500 }
    );
  }
}
