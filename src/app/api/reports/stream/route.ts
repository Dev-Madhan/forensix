import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import {
  reportEventEmitter,
  type ReportEventPayload,
} from "@/lib/report-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let heartbeatTimer: NodeJS.Timeout | null = null;
  let eventHandler: ((payload: ReportEventPayload) => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();

      const sendFrame = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          // Stream closed
        }
      };

      // Initial authenticated greeting
      sendFrame({
        eventId: `conn-${Date.now()}`,
        type: "CONNECTED",
        channel: "reports",
        timestamp: Date.now(),
      });

      eventHandler = (payload: ReportEventPayload) => {
        sendFrame(payload);
      };

      reportEventEmitter.on("report:global", eventHandler);

      // Keepalive heartbeat every 15s to prevent idle proxy disconnects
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
          reportEventEmitter.off("report:global", eventHandler);
        }
        try {
          controller.close();
        } catch {
          // Already closed
        }
      });
    },
    cancel() {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (eventHandler) {
        reportEventEmitter.off("report:global", eventHandler);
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
