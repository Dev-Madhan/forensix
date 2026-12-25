import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import {
  forensicEventEmitter,
  type ForensicEventPayload,
} from "@/lib/forensic-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let heartbeatTimer: NodeJS.Timeout | null = null;
  let eventHandler: ((payload: ForensicEventPayload) => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      const sendFrame = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          // closed
        }
      };

      sendFrame({
        eventId: `conn-${Date.now()}`,
        type: "CONNECTED",
        channel: "evidence",
        timestamp: Date.now(),
      });

      eventHandler = (payload: ForensicEventPayload) => {
        if (payload.type !== "EVIDENCE_UPDATED") return;
        const d = payload.data || {};
        sendFrame({
          eventId: crypto.randomUUID(),
          type: "EVIDENCE_UPDATED",
          caseId: typeof d.caseId === "string" ? d.caseId : undefined,
          evidenceId: typeof d.evidenceId === "string" ? d.evidenceId : undefined,
          action: typeof d.action === "string" ? d.action : undefined,
          timestamp: payload.timestamp || Date.now(),
        });
      };

      forensicEventEmitter.on("forensic:global", eventHandler);

      heartbeatTimer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": heartbeat\n\n"));
        } catch {
          if (heartbeatTimer) clearInterval(heartbeatTimer);
        }
      }, 15000);

      request.signal.addEventListener("abort", () => {
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        if (eventHandler) {
          forensicEventEmitter.off("forensic:global", eventHandler);
        }
        try {
          controller.close();
        } catch {
          // closed
        }
      });
    },
    cancel() {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (eventHandler) {
        forensicEventEmitter.off("forensic:global", eventHandler);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
