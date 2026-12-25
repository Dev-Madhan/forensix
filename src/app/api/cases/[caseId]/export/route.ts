import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { getCaseReportSource } from "@/features/reports/queries";
import { escapeSafeCsvCell } from "@/features/reports/export/csv-builder";
import { recordAuditLogAction } from "@/features/audit/actions";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ caseId: string }> }
) {
  const session = await getServerSession();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { caseId } = await context.params;
    if (!caseId) {
      return NextResponse.json({ error: "Case identifier required" }, { status: 400 });
    }

    const { searchParams } = new URL(request.url);
    const format = (searchParams.get("format") || "json").toLowerCase();

    const source = await getCaseReportSource(caseId);
    if (!source) {
      return NextResponse.json({ error: "Case not found" }, { status: 404 });
    }

    const { dbCase, resolvedDetail } = source;
    const caseNumber = dbCase.caseNumber;
    const title = dbCase.title;
    const status = dbCase.status;
    const priority = dbCase.priority;
    const location =
      resolvedDetail?.location && resolvedDetail.location !== "Not specified"
        ? resolvedDetail.location
        : "Not recorded";
    const dateReported = dbCase.createdAt.toISOString();
    const timeOfIncident = resolvedDetail?.timeOfIncident || "Not recorded";
    const description = dbCase.description || "";
    const assignedOfficer = dbCase.assignedTo.name;
    const assignedEmail = dbCase.assignedTo.email;

    const evidenceList = dbCase.evidences.map((e) => ({
      id: e.id,
      name: e.title || e.fileName,
      type: e.mimeType,
      category: e.category || "DOCUMENT",
      locationFound: e.locationFound || "Not recorded",
      custodian: e.uploadedBy,
      dateLogged: e.uploadedAt.toISOString(),
      status: e.status || "VERIFIED",
      sha256Hash: e.sha256Hash,
    }));

    const suspectsList = dbCase.suspects.map((s) => ({
      id: s.criminal.criminalId,
      name: `${s.criminal.firstName} ${s.criminal.lastName}`.trim(),
      alias: s.criminal.alias || "None Recorded",
      status: s.status,
      role: s.role,
      riskLevel: s.criminal.riskLevel,
      matchConfidence: s.matchConfidence,
      notes: s.notes || "",
    }));

    const witnessesList = dbCase.witnesses.map((w) => ({
      id: w.id,
      name: w.isProtected ? `Protected Witness (${w.witnessType})` : w.name,
      statement: w.statement || "No statement text logged.",
      contact: w.isProtected ? "Redacted" : w.contactInfo || "Not recorded",
      interviewDate: w.interviewDate.toISOString(),
    }));

    const safeCaseNumber = caseNumber.replace(/[^a-zA-Z0-9_-]/g, "_");

    await recordAuditLogAction({
      caseId: dbCase.id,
      caseNumber: dbCase.caseNumber,
      action: "REPORT_EXPORTED",
      entityType: "Case",
      entityId: dbCase.id,
      details: { format: format.toUpperCase(), source: "case_export_endpoint" },
    }).catch(() => {});

    if (format === "csv") {
      const csvLines: string[] = [];

      csvLines.push("--- FORENSIX CASE DOSSIER METADATA ---");
      csvLines.push(
        "Case Number,Title,Status,Priority,Case Type,Date Reported,Time Incident,Location,Lead Investigator,Officer Email,Description"
      );
      csvLines.push(
        [
          escapeSafeCsvCell(caseNumber),
          escapeSafeCsvCell(title),
          escapeSafeCsvCell(status),
          escapeSafeCsvCell(priority),
          escapeSafeCsvCell(resolvedDetail?.caseType || "General Investigation"),
          escapeSafeCsvCell(dateReported),
          escapeSafeCsvCell(timeOfIncident),
          escapeSafeCsvCell(location),
          escapeSafeCsvCell(assignedOfficer),
          escapeSafeCsvCell(assignedEmail),
          escapeSafeCsvCell(description),
        ].join(",")
      );
      csvLines.push("");

      csvLines.push("--- PHYSICAL & DIGITAL EVIDENCE REGISTER ---");
      csvLines.push(
        "Evidence ID,Item Name,MIME Type,Category,Location Found,Uploaded By,Date Logged,Status,SHA-256 Hash"
      );
      for (const ev of evidenceList) {
        csvLines.push(
          [
            escapeSafeCsvCell(ev.id),
            escapeSafeCsvCell(ev.name),
            escapeSafeCsvCell(ev.type),
            escapeSafeCsvCell(ev.category),
            escapeSafeCsvCell(ev.locationFound),
            escapeSafeCsvCell(ev.custodian),
            escapeSafeCsvCell(ev.dateLogged),
            escapeSafeCsvCell(ev.status),
            escapeSafeCsvCell(ev.sha256Hash),
          ].join(",")
        );
      }
      csvLines.push("");

      csvLines.push("--- LINKED SUSPECTS & PERSONS OF INTEREST ---");
      csvLines.push(
        "Subject ID,Full Name,Known Alias,Case Status,Role,Risk Level,Confidence Score,Investigative Notes"
      );
      for (const sus of suspectsList) {
        csvLines.push(
          [
            escapeSafeCsvCell(sus.id),
            escapeSafeCsvCell(sus.name),
            escapeSafeCsvCell(sus.alias),
            escapeSafeCsvCell(sus.status),
            escapeSafeCsvCell(sus.role),
            escapeSafeCsvCell(sus.riskLevel),
            escapeSafeCsvCell(sus.matchConfidence),
            escapeSafeCsvCell(sus.notes),
          ].join(",")
        );
      }

      const csvContent = "\uFEFF" + csvLines.join("\r\n");
      return new NextResponse(csvContent, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="FORENSIX-${safeCaseNumber}-DATA.csv"`,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const corePayload = {
      system: "FORENSIX CRIMINAL FORENSIC INTELLIGENCE PLATFORM",
      classification: "LAW ENFORCEMENT SENSITIVE // OFFICIAL USE ONLY",
      exportTimestamp: new Date().toISOString(),
      caseOverview: {
        id: dbCase.id,
        caseNumber,
        title,
        status,
        priority,
        caseType: resolvedDetail?.caseType || "General Investigation",
        dateReported,
        timeOfIncident,
        location,
        description,
        assignedOfficer: {
          name: assignedOfficer,
          email: assignedEmail,
          role: dbCase.assignedTo.role,
        },
        lastUpdated: dbCase.updatedAt.toISOString(),
      },
      evidenceRegistry: {
        totalItems: evidenceList.length,
        items: evidenceList,
      },
      suspectsRegistry: {
        totalSuspects: suspectsList.length,
        personsOfInterest: suspectsList,
      },
      witnessStatements: {
        totalWitnesses: witnessesList.length,
        witnesses: witnessesList,
      },
    };

    const canonical = JSON.stringify(corePayload);
    const payloadSha256 = crypto.createHash("sha256").update(canonical).digest("hex");

    const exportPayload = {
      ...corePayload,
      integrity: {
        algorithm: "SHA-256",
        payloadSha256,
      },
    };

    return new NextResponse(JSON.stringify(exportPayload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="FORENSIX-${safeCaseNumber}-DOSSIER.json"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Export case data route failed:", error);
    return NextResponse.json(
      { error: "Failed to export case data" },
      { status: 500 }
    );
  }
}
