import React from "react";
import { Document, Page, pdf, Text, View } from "@react-pdf/renderer";
import { COMPANY } from "@/config/company";
import { placeLabel } from "@/lib/building/place";
import { formatDate } from "@/lib/format";
import type { ChecklistView } from "@/lib/quality/types";
import { ANSWERS, labelOf } from "@/lib/quality/rules";
import { Letterhead } from "./Letterhead";
import { Cell } from "./primitives";
import { registerFonts, s } from "./styles";

export interface ChecklistDoc {
  c: ChecklistView;
  project: { code: string; name: string; siteLocation: string };
  userName: (id: string) => string;
}
// Percent of the table width.
const W = { no: 6, question: 44, result: 10, remark: 22, by: 18 };

/** A site checklist on the company letterhead, with room to sign. */
export function ChecklistDocument({ c, project, userName, assetBase }: ChecklistDoc & { assetBase: string }) {
  registerFonts(assetBase);
  const facts: [string, string][] = [
    ["Project", `${project.name} (${project.code})`],
    ["Site", project.siteLocation],
    ["Place", c.place ? placeLabel(c.place) : ""],
    ["Started", `${formatDate(c.createdAt)}, ${userName(c.createdBy)}`],
    ["Result", c.notOk ? `${c.notOk} not OK, ${c.answered} of ${c.rows.length} answered` : c.passed ? "Passed" : `Not finished, ${c.answered} of ${c.rows.length} answered`],
  ];
  return (
    <Document title={`${c.name} ${project.code}`} author={COMPANY.legalName}>
      <Page size="A4" style={[s.page, { paddingHorizontal: 40 }]}>
        <Letterhead base={assetBase} />
        <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 14, marginBottom: 8 }}>{c.name}</Text>
        <View style={{ marginBottom: 10, fontSize: 9.5 }}>
          {facts
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <View key={label} style={{ flexDirection: "row" }}>
                <Text style={{ width: 60, color: "#555555" }}>{label}</Text>
                <Text style={{ flex: 1 }}>{value}</Text>
              </View>
            ))}
        </View>
        <View style={[s.table, s.tableFont]}>
          <View style={[s.row, s.shaded]} fixed>
            <Cell w={W.no} textStyle={s.th}>No.</Cell>
            <Cell w={W.question} textStyle={s.th}>Checked</Cell>
            <Cell w={W.result} textStyle={s.th}>Result</Cell>
            <Cell w={W.remark} textStyle={s.th}>Remark</Cell>
            <Cell w={W.by} textStyle={s.th}>By</Cell>
          </View>
          {c.rows.map((r, i) => (
            <View key={r.questionId} style={s.row} wrap={false}>
              <Cell w={W.no}>{String(i + 1)}</Cell>
              <Cell w={W.question}>{r.text}</Cell>
              <Cell w={W.result} textStyle={r.result === "not_ok" ? { fontWeight: "bold", color: "#B91C1C" } : undefined}>{r.result ? labelOf(ANSWERS, r.result) : ""}</Cell>
              <Cell w={W.remark}>{r.remark}</Cell>
              <Cell w={W.by}>{r.by && r.at ? `${userName(r.by)}\n${formatDate(r.at)}` : ""}</Cell>
            </View>
          ))}
        </View>
        <View style={{ flexDirection: "row", marginTop: 44, fontSize: 9.5 }} wrap={false}>
          {[`For ${COMPANY.legalName}`, "For the client"].map((label) => (
            <View key={label} style={{ width: "42%", marginRight: "8%", borderTopWidth: 0.7, borderColor: "#555555", paddingTop: 4 }}>
              <Text>{label}</Text>
              <Text style={{ color: "#555555" }}>Name, signature and date</Text>
            </View>
          ))}
        </View>
      </Page>
    </Document>
  );
}

export async function downloadChecklist(d: ChecklistDoc) {
  const blob = await pdf(<ChecklistDocument {...d} assetBase={window.location.origin} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${[d.c.name, d.c.place && placeLabel(d.c.place), d.project.code].filter(Boolean).join(" ").replace(/[\\/:*?"<>|]+/g, "-")}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
