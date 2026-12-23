-- Safe, additive performance indexes for Forensix (PostgreSQL 18.7 / Neon)
-- Validated against live pg_indexes (47 existing indexes inspected 2026-12-23).
-- Non-destructive: uses IF NOT EXISTS and does NOT modify or delete any rows or existing indexes.
-- Redundant Case_status_idx removed (subsumed by Case_status_createdAt_idx and Case_status_updatedAt_idx leftmost prefix).
-- Existing DB indexes kept intact (non-destructive): Evidence_caseId_idx, Criminal_status_idx.
-- Installed extensions on Neon: plpgsql 1.0, vector 0.8.6 (pg_trgm is NOT installed).

-- Case filtering, sorting, ownership, and dashboard status/date rollups
CREATE INDEX IF NOT EXISTS "Case_assignedToId_idx" ON "Case" ("assignedToId");
CREATE INDEX IF NOT EXISTS "Case_priority_idx" ON "Case" ("priority");
CREATE INDEX IF NOT EXISTS "Case_createdAt_idx" ON "Case" ("createdAt");
CREATE INDEX IF NOT EXISTS "Case_status_createdAt_idx" ON "Case" ("status", "createdAt");
CREATE INDEX IF NOT EXISTS "Case_status_updatedAt_idx" ON "Case" ("status", "updatedAt");

-- Sketch lookups and recent-sketch feeds
CREATE INDEX IF NOT EXISTS "Sketch_caseId_idx" ON "Sketch" ("caseId");
CREATE INDEX IF NOT EXISTS "Sketch_witnessId_idx" ON "Sketch" ("witnessId");
CREATE INDEX IF NOT EXISTS "Sketch_createdAt_idx" ON "Sketch" ("createdAt");

-- Criminal composite filter & recency sorts
CREATE INDEX IF NOT EXISTS "Criminal_status_riskLevel_idx" ON "Criminal" ("status", "riskLevel");
CREATE INDEX IF NOT EXISTS "Criminal_updatedAt_idx" ON "Criminal" ("updatedAt");

-- RecognitionResult joins & confirmed AI metric counts
CREATE INDEX IF NOT EXISTS "RecognitionResult_sketchId_idx" ON "RecognitionResult" ("sketchId");
CREATE INDEX IF NOT EXISTS "RecognitionResult_criminalId_idx" ON "RecognitionResult" ("criminalId");
CREATE INDEX IF NOT EXISTS "RecognitionResult_status_idx" ON "RecognitionResult" ("status");
CREATE INDEX IF NOT EXISTS "RecognitionResult_createdAt_idx" ON "RecognitionResult" ("createdAt");

-- Report joins
CREATE INDEX IF NOT EXISTS "Report_caseId_idx" ON "Report" ("caseId");
CREATE INDEX IF NOT EXISTS "Report_authorId_idx" ON "Report" ("authorId");
CREATE INDEX IF NOT EXISTS "Report_createdAt_idx" ON "Report" ("createdAt");

-- Evidence per-case chronological listing and suspect linkage
CREATE INDEX IF NOT EXISTS "Evidence_caseId_uploadedAt_idx" ON "Evidence" ("caseId", "uploadedAt");
CREATE INDEX IF NOT EXISTS "Evidence_criminalId_idx" ON "Evidence" ("criminalId");
CREATE INDEX IF NOT EXISTS "Evidence_uploadedAt_idx" ON "Evidence" ("uploadedAt");

-- AuditLog timeline lookups (replaces full table scan on entityId / createdAt)
CREATE INDEX IF NOT EXISTS "AuditLog_entityId_idx" ON "AuditLog" ("entityId");
CREATE INDEX IF NOT EXISTS "AuditLog_entityType_entityId_idx" ON "AuditLog" ("entityType", "entityId");
CREATE INDEX IF NOT EXISTS "AuditLog_userId_idx" ON "AuditLog" ("userId");
CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog" ("createdAt");

-- Session expiry cleanup/lookups
CREATE INDEX IF NOT EXISTS "session_expiresAt_idx" ON "session" ("expiresAt");

-- GenerationJob completed recent sketches & dashboard chart series
CREATE INDEX IF NOT EXISTS "GenerationJob_status_createdAt_idx" ON "GenerationJob" ("status", "createdAt");
CREATE INDEX IF NOT EXISTS "GenerationJob_caseId_idx" ON "GenerationJob" ("caseId");
