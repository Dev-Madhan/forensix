import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { getServerSession } from "@/lib/session";
import { CACHE_TAGS } from "@/lib/cache-tags";
import { prisma } from "@/lib/prisma";
import { getRecentSketches } from "@/features/dashboard/queries";
import { broadcastForensicEvent } from "@/lib/forensic-events";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const sketches = await getRecentSketches(6);
    return NextResponse.json({
      success: true,
      sketches,
      timestamp: Date.now(),
    });
  } catch (error) {
    console.error("[Dashboard Sketches API] Query error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to fetch sketches", sketches: [] },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const role = (session.user as { role?: string }).role;
  if (role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    // Purge all stale sketches and generation jobs
    await Promise.all([
      prisma.sketch.deleteMany().catch(() => {}),
      prisma.generationJob.deleteMany().catch(() => {}),
    ]);
    revalidateTag(CACHE_TAGS.SKETCHES, { expire: 0 });
    revalidateTag(CACHE_TAGS.DASHBOARD, { expire: 0 });

    // Broadcast sync event so connected dashboard clients clear immediately
    try {
      broadcastForensicEvent({
        type: "SKETCH_GENERATED",
        data: {
          id: "__CLEARED__",
          isCleared: true,
          sketches: [],
        },
        timestamp: Date.now(),
      });
    } catch {
      // ignore
    }

    return NextResponse.json({
      success: true,
      message: "Recent sketches cleared successfully",
      timestamp: Date.now(),
    });
  } catch (error: unknown) {
    console.error("[Dashboard Sketches API] Delete error:", error);
    const message = error instanceof Error ? error.message : "Failed to clear sketches";
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
