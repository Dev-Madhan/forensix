import { EventEmitter } from "node:events";
import crypto from "node:crypto";
import { forensicEventEmitter, type ForensicEventPayload } from "./forensic-events";

const globalForReportEvents = globalThis as unknown as {
  reportEventEmitter?: EventEmitter;
  reportBridgeAttached?: boolean;
};

export const reportEventEmitter =
  globalForReportEvents.reportEventEmitter || new EventEmitter();

reportEventEmitter.setMaxListeners(250);

if (process.env.NODE_ENV !== "production") {
  globalForReportEvents.reportEventEmitter = reportEventEmitter;
}

export type ReportEventType =
  | "REPORT_CREATED"
  | "REPORT_GENERATION_STARTED"
  | "REPORT_COMPLETED"
  | "REPORT_FAILED"
  | "REPORT_UPDATED"
  | "REPORT_ARCHIVED"
  | "REPORT_RESTORED"
  | "REPORT_DELETED"
  | "REPORT_EXPORTED"
  | "SOURCE_RECORD_UPDATED";

export interface ReportEventPayload {
  eventId: string;
  type: ReportEventType;
  reportId?: string;
  reportNumber?: string;
  version?: number;
  status?: string;
  caseId?: string;
  criminalId?: string;
  sourceKind?: "case" | "criminal" | "evidence" | "sketch" | "witness" | "audit";
  timestamp: number;
}

/**
 * Broadcasts minimal, non-sensitive report lifecycle or source-change signals.
 * Clients refetch full authorized payloads via authenticated API endpoints so no
 * restricted data ever crosses the SSE channel directly.
 */
export function broadcastReportEvent(
  payload: Omit<ReportEventPayload, "eventId" | "timestamp"> & {
    eventId?: string;
    timestamp?: number;
  }
) {
  try {
    const full: ReportEventPayload = {
      ...payload,
      eventId: payload.eventId || crypto.randomUUID(),
      timestamp: payload.timestamp || Date.now(),
    };
    reportEventEmitter.emit("report:global", full);
  } catch (err) {
    console.warn("Failed to broadcast report event:", err);
  }
}

// Forward non-sensitive case/criminal/evidence/sketch/witness changes once per runtime
if (!globalForReportEvents.reportBridgeAttached) {
  globalForReportEvents.reportBridgeAttached = true;

  forensicEventEmitter.on("forensic:global", (p: ForensicEventPayload) => {
    const data = p.data || {};
    const caseId =
      typeof data.caseId === "string"
        ? data.caseId
        : typeof data.id === "string" && p.type.startsWith("CASE_")
        ? data.id
        : undefined;
    const criminalId =
      typeof data.criminalId === "string" ? data.criminalId : undefined;

    let sourceKind: ReportEventPayload["sourceKind"] | null = null;
    if (p.type === "CASE_CREATED" || p.type === "CASE_STATUS_CHANGED") {
      sourceKind = "case";
    } else if (p.type === "EVIDENCE_UPDATED") {
      sourceKind = "evidence";
    } else if (p.type === "CRIMINAL_ENROLLED" || p.type === "SURVEILLANCE_HIT") {
      sourceKind = "criminal";
    } else if (p.type === "SKETCH_GENERATED") {
      sourceKind = "sketch";
    } else if (p.type.startsWith("WITNESS_")) {
      sourceKind = "witness";
    }

    if (sourceKind) {
      broadcastReportEvent({
        type: "SOURCE_RECORD_UPDATED",
        sourceKind,
        caseId,
        criminalId,
        timestamp: p.timestamp || Date.now(),
      });
    }
  });
}
