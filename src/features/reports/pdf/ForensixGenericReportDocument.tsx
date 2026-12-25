import React from "react";
import { Document, Page, View, Text, StyleSheet } from "@react-pdf/renderer";
import "./styles/reportFonts";
import { reportTheme } from "./styles/reportTheme";
import {
  CLASSIFICATION_LABEL,
  REPORT_TYPE_FULL_LABEL,
  type ReportDetailItem,
} from "../metadata";

const styles = StyleSheet.create({
  page: {
    paddingTop: 40,
    paddingBottom: 46,
    paddingHorizontal: 40,
    fontFamily: "Inter",
    fontSize: 8.5,
    color: reportTheme.colors.text,
    backgroundColor: "#FFFFFF",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    borderBottomWidth: 1.5,
    borderBottomColor: "#0F172A",
    paddingBottom: 10,
    marginBottom: 14,
  },
  brand: {
    fontSize: 9,
    fontWeight: 700,
    letterSpacing: 1.4,
    color: "#4F46E5",
  },
  subBrand: {
    fontSize: 7,
    color: "#64748B",
    marginTop: 2,
  },
  classBadge: {
    fontSize: 6.5,
    fontWeight: 700,
    color: "#991B1B",
    backgroundColor: "#FEE2E2",
    paddingVertical: 3,
    paddingHorizontal: 6,
    borderRadius: 3,
    letterSpacing: 0.7,
  },
  title: {
    fontSize: 18,
    fontWeight: 700,
    color: "#0F172A",
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 8.5,
    color: "#475569",
    marginBottom: 12,
  },
  metaGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 4,
    backgroundColor: "#F8FAFC",
    padding: 8,
    marginBottom: 14,
  },
  metaCell: {
    width: "50%",
    paddingVertical: 3,
    paddingHorizontal: 4,
  },
  metaLabel: {
    fontSize: 6.8,
    color: "#64748B",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  metaValue: {
    fontSize: 8.2,
    fontWeight: 600,
    color: "#0F172A",
    marginTop: 1,
  },
  section: {
    marginBottom: 12,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
    paddingBottom: 3,
    marginBottom: 5,
  },
  sectionTitle: {
    fontSize: 10,
    fontWeight: 700,
    color: "#0F172A",
  },
  sourceTag: {
    fontSize: 6.5,
    fontWeight: 600,
    color: "#475569",
    backgroundColor: "#F1F5F9",
    paddingVertical: 1.5,
    paddingHorizontal: 5,
    borderRadius: 2,
  },
  aiSourceTag: {
    color: "#5B21B6",
    backgroundColor: "#EDE9FE",
  },
  summary: {
    fontSize: 8.2,
    lineHeight: 1.45,
    color: "#334155",
    marginBottom: 6,
  },
  kvTable: {
    borderWidth: 0.75,
    borderColor: "#E2E8F0",
    borderRadius: 3,
    marginBottom: 6,
  },
  kvRow: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: "#E2E8F0",
    paddingVertical: 3.5,
    paddingHorizontal: 6,
  },
  kvLabel: {
    width: "35%",
    fontSize: 7.5,
    fontWeight: 600,
    color: "#475569",
  },
  kvValue: {
    width: "65%",
    fontSize: 7.8,
    color: "#0F172A",
  },
  table: {
    borderWidth: 0.75,
    borderColor: "#CBD5E1",
    borderRadius: 3,
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderBottomWidth: 0.75,
    borderBottomColor: "#CBD5E1",
    paddingVertical: 4,
    paddingHorizontal: 5,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: "#E2E8F0",
    paddingVertical: 3.5,
    paddingHorizontal: 5,
  },
  th: {
    flex: 1,
    fontSize: 6.8,
    fontWeight: 700,
    color: "#0F172A",
    paddingRight: 4,
  },
  td: {
    flex: 1,
    fontSize: 7.2,
    color: "#334155",
    paddingRight: 4,
  },
  footer: {
    position: "absolute",
    bottom: 20,
    left: 40,
    right: 40,
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 0.75,
    borderTopColor: "#E2E8F0",
    paddingTop: 6,
    fontSize: 6.8,
    color: "#64748B",
  },
});

const SOURCE_LABELS: Record<string, string> = {
  verified_record: "Verified Record",
  witness_statement: "Witness Account",
  investigator_note: "Investigator Note",
  ai_analysis: "AI-Assisted Analysis",
};

export function ForensixGenericReportDocument({ data }: { data: ReportDetailItem }) {
  return (
    <Document
      title={`${data.reportNumber} — ${data.title}`}
      author={data.generatedByName}
      subject={REPORT_TYPE_FULL_LABEL[data.type]}
      creator="Forensix Intelligence Platform"
    >
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header} fixed>
          <View>
            <Text style={styles.brand}>FORENSIX · AI FORENSIC INTELLIGENCE</Text>
            <Text style={styles.subBrand}>
              {REPORT_TYPE_FULL_LABEL[data.type]} · {data.reportNumber}
            </Text>
          </View>
          <Text style={styles.classBadge}>
            {CLASSIFICATION_LABEL[data.classification].toUpperCase()}
          </Text>
        </View>

        <Text style={styles.title}>{data.title}</Text>
        <Text style={styles.subtitle}>
          {data.description || "Compiled from authorized Forensix investigation records."}
        </Text>

        <View style={styles.metaGrid}>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Report ID &amp; Version</Text>
            <Text style={styles.metaValue}>
              {data.reportNumber} · v{data.version}
            </Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Report Type</Text>
            <Text style={styles.metaValue}>{REPORT_TYPE_FULL_LABEL[data.type]}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Generated By</Text>
            <Text style={styles.metaValue}>
              {data.generatedByName} ({data.generatedByRole})
            </Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Generated At</Text>
            <Text style={styles.metaValue}>
              {new Date(data.createdAt).toLocaleString("en-US")}
            </Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Related Record</Text>
            <Text style={styles.metaValue}>
              {data.relatedRecordLabel || data.relatedCaseNumber || "System-wide"}
            </Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Date Window</Text>
            <Text style={styles.metaValue}>
              {data.dateRange.from || data.dateRange.to
                ? `${data.dateRange.from || "Start"} to ${data.dateRange.to || "Present"}`
                : "All authorized records"}
            </Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Source Snapshot Timestamp</Text>
            <Text style={styles.metaValue}>
              {data.sourceDataTimestamp
                ? new Date(data.sourceDataTimestamp).toUTCString()
                : new Date(data.createdAt).toUTCString()}
            </Text>
          </View>
        </View>

        {data.sections.length >= 5 && (
          <View
            style={{
              borderWidth: 0.75,
              borderColor: "#CBD5E1",
              borderRadius: 4,
              padding: 8,
              marginBottom: 14,
              backgroundColor: "#F8FAFC",
            }}
            wrap={false}
          >
            <Text
              style={{
                fontSize: 7.5,
                fontWeight: 700,
                color: "#0F172A",
                marginBottom: 4,
                letterSpacing: 0.5,
              }}
            >
              TABLE OF CONTENTS
            </Text>
            {data.sections.map((s, idx) => (
              <Text
                key={`toc-${s.id}`}
                style={{ fontSize: 7.5, color: "#334155", marginBottom: 1.5 }}
              >
                {idx + 1}. {s.title}
                {typeof s.itemCount === "number" ? ` (${s.itemCount})` : ""}
              </Text>
            ))}
          </View>
        )}

        {data.sections.map((section) => (
          <View key={section.id} style={styles.section} wrap={false}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{section.title}</Text>
              <Text
                style={
                  section.sourceKind === "ai_analysis"
                    ? [styles.sourceTag, styles.aiSourceTag]
                    : styles.sourceTag
                }
              >
                {SOURCE_LABELS[section.sourceKind] || section.sourceKind}
              </Text>
            </View>
            {section.summary ? <Text style={styles.summary}>{section.summary}</Text> : null}
            {section.rows && section.rows.length > 0 && (
              <View style={styles.kvTable}>
                {section.rows.map((r, i) => (
                  <View key={`${section.id}-kv-${i}`} style={styles.kvRow}>
                    <Text style={styles.kvLabel}>{r.label}</Text>
                    <Text style={styles.kvValue}>{r.value}</Text>
                  </View>
                ))}
              </View>
            )}
            {section.table && section.table.columns.length > 0 && (
              <View style={styles.table}>
                <View style={styles.tableHeader}>
                  {section.table.columns.map((col, idx) => (
                    <Text key={`${section.id}-h-${idx}`} style={styles.th}>
                      {col}
                    </Text>
                  ))}
                </View>
                {section.table.rows.map((row, rIdx) => (
                  <View key={`${section.id}-r-${rIdx}`} style={styles.tableRow}>
                    {row.map((val, cIdx) => (
                      <Text key={`${section.id}-c-${rIdx}-${cIdx}`} style={styles.td}>
                        {val}
                      </Text>
                    ))}
                  </View>
                ))}
              </View>
            )}
          </View>
        ))}

        {data.notes ? (
          <View style={styles.section} wrap={false}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Investigator Notes</Text>
              <Text style={styles.sourceTag}>Investigator Note</Text>
            </View>
            <Text style={styles.summary}>{data.notes}</Text>
          </View>
        ) : null}

        <View style={styles.footer} fixed>
          <Text>
            Forensix Intelligence · Official Record · {data.reportNumber} v{data.version}
          </Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `Page ${pageNumber} of ${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );
}
