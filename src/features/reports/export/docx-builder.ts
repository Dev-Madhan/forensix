import zlib from "node:zlib";
import type { ReportDetailItem } from "../metadata";
import { CLASSIFICATION_LABEL, REPORT_TYPE_FULL_LABEL } from "../metadata";

function xmlEscape(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

function paragraphXml(text: string, opts?: { bold?: boolean; size?: number; color?: string; spaceAfter?: number }): string {
  const rPrParts: string[] = [];
  if (opts?.bold) rPrParts.push("<w:b/>");
  if (opts?.size) rPrParts.push(`<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>`);
  if (opts?.color) rPrParts.push(`<w:color w:val="${opts.color}"/>`);
  const rPr = rPrParts.length ? `<w:rPr>${rPrParts.join("")}</w:rPr>` : "";
  const pPr = opts?.spaceAfter !== undefined ? `<w:pPr><w:spacing w:after="${opts.spaceAfter}"/></w:pPr>` : "";
  return `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r></w:p>`;
}

function tableXml(columns: string[], rows: string[][]): string {
  const headerCells = columns
    .map(
      (col) =>
        `<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="E2E8F0"/></w:tcPr>${paragraphXml(col, {
          bold: true,
          size: 18,
          color: "0F172A",
          spaceAfter: 40,
        })}</w:tc>`
    )
    .join("");
  const bodyRows = rows
    .map((r) => {
      const cells = r
        .map(
          (val) =>
            `<w:tc>${paragraphXml(val, { size: 18, color: "1E293B", spaceAfter: 40 })}</w:tc>`
        )
        .join("");
      return `<w:tr>${cells}</w:tr>`;
    })
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="E2E8F0"/><w:insideV w:val="single" w:sz="4" w:color="E2E8F0"/></w:tblBorders></w:tblPr><w:tr>${headerCells}</w:tr>${bodyRows}</w:tbl>`;
}

// --- Minimal standards-compliant ZIP writer (zero dependencies) ---
const CRC_TABLE = new Uint32Array(256).map((_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const raw = Buffer.from(entry.content, "utf8");
    const compressed = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

/**
 * Generates a genuine OOXML .docx Word document (PK ZIP archive) containing
 * Forensix branding, classification banner, metadata table, and all authorized sections.
 */
export function buildReportDocxBuffer(report: ReportDetailItem): Buffer {
  const sourceBadgeLabel: Record<string, string> = {
    verified_record: "Verified Record",
    witness_statement: "Witness Statement (Preserve Source Uncertainty)",
    investigator_note: "Investigator Note",
    ai_analysis: "AI-Assisted Analysis",
  };

  const bodyBlocks: string[] = [
    paragraphXml("FORENSIX · AI FORENSIC INTELLIGENCE", { bold: true, size: 20, color: "4F46E5", spaceAfter: 60 }),
    paragraphXml(report.title, { bold: true, size: 36, color: "0F172A", spaceAfter: 80 }),
    paragraphXml(
      `CLASSIFICATION: ${CLASSIFICATION_LABEL[report.classification].toUpperCase()}`,
      { bold: true, size: 18, color: "B91C1C", spaceAfter: 160 }
    ),
    tableXml(
      ["Field", "Value"],
      [
        ["Report ID", `${report.reportNumber} (v${report.version})`],
        ["Report Type", REPORT_TYPE_FULL_LABEL[report.type]],
        ["Status", report.status],
        ["Generated By", `${report.generatedByName} (${report.generatedByRole})`],
        ["Generated At", new Date(report.createdAt).toUTCString()],
        [
          "Source Snapshot Timestamp",
          report.sourceDataTimestamp
            ? new Date(report.sourceDataTimestamp).toUTCString()
            : new Date(report.createdAt).toUTCString(),
        ],
        ["Related Record", report.relatedRecordLabel || report.relatedCaseNumber || "System-wide"],
        ["Integrity Hash (SHA-256)", report.sha256Hash || "Computed at archive time"],
      ]
    ),
    paragraphXml("", { spaceAfter: 120 }),
    ...(report.sections.length >= 5
      ? [
          paragraphXml("Table of Contents", { bold: true, size: 22, color: "0F172A", spaceAfter: 60 }),
          ...report.sections.map((s, idx) =>
            paragraphXml(
              `${idx + 1}. ${s.title}${typeof s.itemCount === "number" ? ` (${s.itemCount})` : ""}`,
              { size: 18, color: "334155", spaceAfter: 30 }
            )
          ),
          paragraphXml("", { spaceAfter: 100 }),
        ]
      : []),
  ];

  for (const section of report.sections) {
    bodyBlocks.push(paragraphXml(section.title, { bold: true, size: 26, color: "0F172A", spaceAfter: 60 }));
    bodyBlocks.push(
      paragraphXml(
        `Source classification: ${sourceBadgeLabel[section.sourceKind] || section.sourceKind}`,
        { size: 16, color: "64748B", spaceAfter: 60 }
      )
    );
    if (section.summary) {
      bodyBlocks.push(paragraphXml(section.summary, { size: 20, color: "1E293B", spaceAfter: 100 }));
    }
    if (section.rows && section.rows.length > 0) {
      bodyBlocks.push(
        tableXml(
          ["Field", "Value"],
          section.rows.map((r) => [r.label, r.value])
        )
      );
      bodyBlocks.push(paragraphXml("", { spaceAfter: 80 }));
    }
    if (section.table && section.table.columns.length > 0) {
      bodyBlocks.push(tableXml(section.table.columns, section.table.rows));
      bodyBlocks.push(paragraphXml("", { spaceAfter: 80 }));
    }
  }

  if (report.notes) {
    bodyBlocks.push(paragraphXml("Additional Investigator Notes", { bold: true, size: 24, color: "0F172A", spaceAfter: 60 }));
    bodyBlocks.push(paragraphXml(report.notes, { size: 20, color: "1E293B", spaceAfter: 120 }));
  }

  bodyBlocks.push(
    paragraphXml(
      "Generated by Forensix Intelligence Platform. Unauthorized reproduction or distribution is prohibited.",
      { size: 16, color: "64748B", spaceAfter: 0 }
    )
  );

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyBlocks.join("\n    ")}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;

  return buildZip([
    { name: "[Content_Types].xml", content: contentTypesXml },
    { name: "_rels/.rels", content: relsXml },
    { name: "word/_rels/document.xml.rels", content: docRelsXml },
    { name: "word/document.xml", content: documentXml },
  ]);
}
