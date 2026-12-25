"use client";

import * as React from "react";
import type { ReportEventPayload } from "@/lib/report-events";

export type RealtimeConnectionStatus = "connected" | "reconnecting" | "offline";

interface UseReportsRealtimeOptions {
  onReportEvent?: (event: ReportEventPayload) => void;
  onSourceUpdated?: (event: ReportEventPayload) => void;
  enabled?: boolean;
}

const MAX_SEEN_IDS = 200;

/**
 * Connects to the authenticated `/api/reports/stream` SSE endpoint and
 * dispatches deduplicated report/source change signals.
 * Zero fake polling intervals — reconnects with exponential backoff and
 * refreshes once on recovery.
 */
export function useReportsRealtime(options: UseReportsRealtimeOptions = {}) {
  const { enabled = true } = options;
  const [status, setStatus] = React.useState<RealtimeConnectionStatus>("reconnecting");

  const optionsRef = React.useRef(options);
  React.useEffect(() => {
    optionsRef.current = options;
  });

  const seenIdsRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    if (!enabled) return;

    let mounted = true;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let retryDelayMs = 1000;
    let bc: BroadcastChannel | null = null;

    const recordSeen = (eventId?: string): boolean => {
      if (!eventId) return true;
      const seen = seenIdsRef.current;
      if (seen.has(eventId)) return false;
      seen.add(eventId);
      if (seen.size > MAX_SEEN_IDS) {
        const first = seen.values().next().value;
        if (first) seen.delete(first);
      }
      return true;
    };

    const dispatch = (payload: ReportEventPayload) => {
      if (!mounted || !recordSeen(payload.eventId)) return;
      if (payload.type === "SOURCE_RECORD_UPDATED") {
        optionsRef.current.onSourceUpdated?.(payload);
      } else if (payload.type.startsWith("REPORT_")) {
        optionsRef.current.onReportEvent?.(payload);
      }
    };

    const connect = () => {
      if (!mounted) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setStatus("offline");
        return;
      }

      try {
        es = new EventSource("/api/reports/stream");

        es.onopen = () => {
          if (!mounted) return;
          retryDelayMs = 1000;
          setStatus("connected");
        };

        es.onmessage = (event) => {
          if (!mounted) return;
          try {
            const parsed = JSON.parse(event.data) as Omit<
              ReportEventPayload,
              "type"
            > & { type: string };
            if (parsed.type === "CONNECTED") {
              setStatus("connected");
              return;
            }
            dispatch(parsed as ReportEventPayload);
          } catch {
            // Ignore malformed or comment frames
          }
        };

        es.onerror = () => {
          if (!mounted) return;
          es?.close();
          es = null;
          setStatus(
            typeof navigator !== "undefined" && !navigator.onLine
              ? "offline"
              : "reconnecting"
          );
          if (reconnectTimer) clearTimeout(reconnectTimer);
          const delay = retryDelayMs;
          retryDelayMs = Math.min(15000, retryDelayMs * 2);
          reconnectTimer = setTimeout(connect, delay);
        };
      } catch {
        setStatus("reconnecting");
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(connect, retryDelayMs);
        retryDelayMs = Math.min(15000, retryDelayMs * 2);
      }
    };

    connect();

    // Same-origin multi-tab sync helper (instant cross-tab update without server hop)
    try {
      if (typeof window !== "undefined" && "BroadcastChannel" in window) {
        bc = new BroadcastChannel("forensix:reports");
        bc.onmessage = (ev) => {
          if (!mounted || !ev.data) return;
          dispatch(ev.data as ReportEventPayload);
        };
      }
    } catch {
      bc = null;
    }

    const handleOnline = () => {
      if (!mounted) return;
      retryDelayMs = 1000;
      if (!es) connect();
    };
    const handleOffline = () => {
      if (!mounted) return;
      setStatus("offline");
    };
    const handleVisibility = () => {
      if (!mounted) return;
      if (document.visibilityState === "visible" && !es) {
        retryDelayMs = 1000;
        connect();
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      mounted = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (es) {
        es.close();
        es = null;
      }
      if (bc) {
        bc.close();
        bc = null;
      }
    };
  }, [enabled]);

  return {
    status,
    isConnected: status === "connected",
  };
}

/**
 * Notifies other open tabs within the same browser immediately after a mutation.
 */
export function notifyReportTabs(payload: {
  type: ReportEventPayload["type"];
  reportId?: string;
  reportNumber?: string;
  version?: number;
}) {
  try {
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      const bc = new BroadcastChannel("forensix:reports");
      bc.postMessage({
        eventId: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        ...payload,
      });
      bc.close();
    }
  } catch {
    // Ignore environments without BroadcastChannel
  }
}
