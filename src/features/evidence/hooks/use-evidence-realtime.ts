"use client";

import * as React from "react";

interface EvidenceStreamEvent {
  eventId?: string;
  type: string;
  caseId?: string;
  evidenceId?: string;
  action?: string;
  timestamp?: number;
}

export type EvidenceConnectionStatus = "connected" | "reconnecting" | "offline";

export function useEvidenceRealtime(options: {
  onEvidenceChanged?: (event: EvidenceStreamEvent) => void;
}) {
  const [status, setStatus] = React.useState<EvidenceConnectionStatus>("reconnecting");
  const cbRef = React.useRef(options.onEvidenceChanged);
  React.useEffect(() => {
    cbRef.current = options.onEvidenceChanged;
  });

  const seenRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    let mounted = true;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let retryDelay = 1000;
    let bc: BroadcastChannel | null = null;

    const handle = (ev: EvidenceStreamEvent) => {
      if (!mounted) return;
      if (ev.eventId) {
        if (seenRef.current.has(ev.eventId)) return;
        seenRef.current.add(ev.eventId);
        if (seenRef.current.size > 150) {
          const first = seenRef.current.values().next().value;
          if (first) seenRef.current.delete(first);
        }
      }
      if (ev.type === "EVIDENCE_UPDATED") {
        cbRef.current?.(ev);
      }
    };

    const connect = () => {
      if (!mounted) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setStatus("offline");
        return;
      }
      try {
        es = new EventSource("/api/evidence/stream");
        es.onopen = () => {
          if (!mounted) return;
          retryDelay = 1000;
          setStatus("connected");
        };
        es.onmessage = (event) => {
          if (!mounted) return;
          try {
            const parsed = JSON.parse(event.data) as EvidenceStreamEvent;
            if (parsed.type === "CONNECTED") {
              setStatus("connected");
              return;
            }
            handle(parsed);
          } catch {
            // heartbeat / malformed frame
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
          const delay = retryDelay;
          retryDelay = Math.min(15000, retryDelay * 2);
          reconnectTimer = setTimeout(connect, delay);
        };
      } catch {
        setStatus("reconnecting");
      }
    };

    connect();

    try {
      if (typeof window !== "undefined" && "BroadcastChannel" in window) {
        bc = new BroadcastChannel("forensix:evidence");
        bc.onmessage = (e) => {
          if (e.data) handle(e.data as EvidenceStreamEvent);
        };
      }
    } catch {
      bc = null;
    }

    const onOnline = () => {
      retryDelay = 1000;
      if (!es) connect();
    };
    const onOffline = () => setStatus("offline");
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      mounted = false;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      es?.close();
      bc?.close();
    };
  }, []);

  return { status };
}

export function notifyEvidenceTabs(evidenceId?: string, action?: string) {
  try {
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      const bc = new BroadcastChannel("forensix:evidence");
      bc.postMessage({
        eventId: `ev-tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: "EVIDENCE_UPDATED",
        evidenceId,
        action,
        timestamp: Date.now(),
      });
      bc.close();
    }
  } catch {
    // ignore
  }
}
