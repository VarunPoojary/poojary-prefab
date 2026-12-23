import React from "react";
import { Document, Image, Page, pdf, Text, View } from "@react-pdf/renderer";
import type { PhotoPicture, SheetPicture } from "@/components/reports/pictures";
import { COMPANY } from "@/config/company";
import { formatNumber } from "@/lib/drawings/measure/display";
import { formatDate } from "@/lib/format";
import { labelOf, PRIORITIES, SNAG_STATUSES } from "@/lib/quality/rules";
import type { ReportFacts } from "@/lib/reports/types";
import { BRAND_RED, Letterhead } from "./Letterhead";
import { Cell } from "./primitives";
import { registerFonts, s } from "./styles";

export interface ReportDoc {
  facts: ReportFacts;
  sheets: SheetPicture[];
  photos: PhotoPicture[];
}

const GREY = "#555555";
const percent = (n: number) => `${Math.round(n)}%`;
const mt = (kg: number) => `${formatNumber(kg / 1000, 2)} MT`;
const amount = (n: number, unit: string) => (unit === "%" ? `${formatNumber(n, 1)}%` : `${formatNumber(n, 2)} ${unit}`);
const dates = (from: string, to: string) => (from && to ? `${formatDate(from)} to ${formatDate(to)}` : from ? `From ${formatDate(from)}` : to ? `Until ${formatDate(to)}` : "");

function Heading({ children }: { children: string }) {
  return (
    <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 11.5, marginTop: 14, marginBottom: 5 }} minPresenceAhead={60}>
      {children}
    </Text>
  );
}
function Bar({ value }: { value: number }) {
  return (
    <View style={{ height: 5, backgroundColor: "#E2E2E2", marginTop: 4 }}>
      <View style={{ height: 5, width: `${Math.max(0, Math.min(100, value))}%`, backgroundColor: BRAND_RED }} />
    </View>
  );
}
function Table({ head, widths, rows }: { head: string[]; widths: number[]; rows: React.ReactNode[][] }) {
  return (
    <View style={[s.table, s.tableFont]}>
      <View style={[s.row, s.shaded]} fixed>
        {head.map((h, i) => (
          <Cell key={h} w={widths[i]} textStyle={s.th}>
            {h}
          </Cell>
        ))}
      </View>
      {rows.map((r, n) => (
        <View key={n} style={s.row} wrap={false}>
          {r.map((c, i) => (
            <Cell key={i} w={widths[i]}>
              {c}
            </Cell>
          ))}
        </View>
      ))}
    </View>
  );
}

/** Two photos beside each other, in rows that are never cut. */
const pairs = <T,>(list: T[]) => list.flatMap((x, i) => (i % 2 ? [] : [[x, list[i + 1]] as [T, T | undefined]]));

/** Progress report for the client: no money, no notes and no names of people. */
export function ReportDocument({ facts: f, sheets, photos, assetBase }: ReportDoc & { assetBase: string }) {
  registerFonts(assetBase);
  const page = [s.page, { paddingHorizontal: 40 }];
  const title = `Progress report ${f.number}`;
  const { steel, sheeting } = f;
  const figures: [string, string][] = [
    ...(steel ? ([["In the building", mt(steel.totalKg)], ["Dispatched", mt(steel.dispatchedKg)], ["Received at site", mt(steel.receivedKg)], ["Erected", mt(steel.erectedKg)]] as [string, string][]) : []),
    ...(sheeting.roof !== null ? ([["Roof sheeting", percent(sheeting.roof)]] as [string, string][]) : []),
    ...(sheeting.wall !== null ? ([["Wall cladding", percent(sheeting.wall)]] as [string, string][]) : []),
  ];
  return (
    <Document title={`${f.project.code} ${title}`} author={COMPANY.legalName}>
      <Page size="A4" style={page}>
        <Letterhead base={assetBase} />
        <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 16, lineHeight: 1.2 }}>{title}</Text>
        <Text style={{ marginTop: 3 }}>{[f.project.name, f.project.siteLocation].filter(Boolean).join(", ")}</Text>
        <Text style={{ fontSize: 9.5, color: GREY }}>{`${f.project.code}, work from ${formatDate(f.from)} to ${formatDate(f.to)}`}</Text>

        <View style={{ marginTop: 12 }} wrap={false}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text>{`Overall progress on ${formatDate(f.madeOn)}: `}<Text style={s.bold}>{percent(f.percent)}</Text></Text>
            {f.plannedCompletion ? <Text>{`Planned completion ${formatDate(f.plannedCompletion)}`}</Text> : null}
          </View>
          <Bar value={f.percent} />
        </View>

        <Heading>Stages</Heading>
        <Table
          head={["Stage", "Progress", "Planned", "Actual"]}
          widths={[28, 16, 28, 28]}
          rows={f.stages.map((x) => [
            x.label,
            <View key="p">
              <Text>{percent(x.percent)}</Text>
              <Bar value={x.percent} />
            </View>,
            dates(x.plannedStart, x.plannedEnd),
            dates(x.actualStart, x.actualEnd),
          ])}
        />

        <Heading>Work done in this period</Heading>
        {f.work.length ? (
          <Table
            head={["Stage", "Work", "In this period", "Total so far"]}
            widths={[24, 40, 16, 20]}
            rows={f.work.map((w) => [w.stage, w.task, w.done > 0 ? amount(w.done, w.unit) : "Corrected", w.total !== null && w.unit !== "%" ? `${formatNumber(w.completed, 2)} of ${amount(w.total, w.unit)}` : amount(w.completed, w.unit)])}
          />
        ) : (
          <Text style={{ fontSize: 9.5, color: GREY }}>No progress was recorded in this period.</Text>
        )}

        {figures.length ? (
          <View wrap={false}>
            <Heading>Steel and sheeting</Heading>
            <Table head={figures.map(([label]) => label)} widths={figures.map(() => 100 / figures.length)} rows={[figures.map(([, value]) => value)]} />
          </View>
        ) : null}

        {f.snags ? (
          <>
            <Heading>Open snags</Heading>
            {f.snags.length ? (
              <Table
                head={["No.", "Snag", "Place", "Priority", "Status", "Due"]}
                widths={[7, 37, 16, 12, 13, 15]}
                rows={f.snags.map((x) => [`S${x.number}`, x.title, x.place, labelOf(PRIORITIES, x.priority), labelOf(SNAG_STATUSES, x.status), formatDate(x.dueDate)])}
              />
            ) : (
              <Text style={{ fontSize: 9.5, color: GREY }}>None.</Text>
            )}
          </>
        ) : null}
      </Page>

      {sheets.map((x, i) => (
        <Page key={i} size="A4" wrap={false} orientation={x.width >= x.height ? "landscape" : "portrait"} style={{ padding: 24, paddingBottom: 30, fontFamily: "Helvetica", fontSize: 9, color: "#111111" }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 6 }}>
            <Text style={s.bold}>{`${x.title}, ${x.revision}, ${x.sheet}`}</Text>
            <Text style={{ color: GREY }}>{x.approval}</Text>
          </View>
          <View style={{ height: sheetHeight(x) }}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt text */}
            <Image src={x.src} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
          </View>
          {x.marks.length ? (
            <View style={{ marginTop: 6, flexDirection: "row", flexWrap: "wrap" }}>
              {x.marks.slice(0, MARKS_SHOWN).map((m) => (
                <Text key={m.mark} style={{ width: "33%", height: LINE, paddingRight: 6, maxLines: 1, textOverflow: "ellipsis" }}>{`${m.mark}: ${m.text}`}</Text>
              ))}
              {x.marks.length > MARKS_SHOWN ? <Text style={{ width: "33%", color: GREY }}>{`and ${x.marks.length - MARKS_SHOWN} more`}</Text> : null}
            </View>
          ) : null}
          {x.measured ? <Text style={{ marginTop: 3, color: GREY }}>Sizes in blue were measured on the drawing. Verify them on site.</Text> : null}
          <Text fixed style={{ position: "absolute", bottom: 14, right: 24, fontSize: 7.5, color: GREY }} render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
          <Text fixed style={{ position: "absolute", bottom: 14, left: 24, fontSize: 7.5, color: GREY }}>{`${COMPANY.legalName}, ${f.project.code}, ${title.toLowerCase()}`}</Text>
        </Page>
      ))}

      {photos.length ? (
        <Page size="A4" style={page}>
          <Letterhead base={assetBase} />
          <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 11.5, marginBottom: 8 }}>Site photos</Text>
          {pairs(photos).map((pair, n) => (
            <View key={n} style={{ flexDirection: "row", marginBottom: 10 }} wrap={false}>
              {pair.map((x, i) =>
                x ? (
                  <View key={i} style={{ width: "49%", marginRight: i ? 0 : "2%" }}>
                    <View style={{ height: 186, backgroundColor: "#F2F2F2" }}>
                      {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt text */}
                      <Image src={x.src} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                    </View>
                    <Text style={{ fontSize: 8.5, marginTop: 3, color: "#333333" }}>{[formatDate(x.day), x.place].filter(Boolean).join(", ")}</Text>
                  </View>
                ) : null,
              )}
            </View>
          ))}
        </Page>
      ) : null}
    </Document>
  );
}
const MARKS_SHOWN = 17;
const LINE = 13;
/** What is left on the page beside the heading, the list of marks and the footer. */
const sheetHeight = (x: SheetPicture) => {
  const marks = Math.min(x.marks.length, MARKS_SHOWN + 1);
  return (x.width >= x.height ? 595 : 842) - 24 - 30 - 24 - (marks ? 8 + Math.ceil(marks / 3) * LINE : 0) - (x.measured ? 18 : 0);
};

export const makeReport = (d: ReportDoc) => pdf(<ReportDocument {...d} assetBase={window.location.origin} />).toBlob();
