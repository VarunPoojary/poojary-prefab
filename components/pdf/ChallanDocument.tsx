import React from "react";
import { Document, Image, Page, Text, View } from "@react-pdf/renderer";
import type { Styles } from "@react-pdf/renderer";
import { COMPANY } from "@/config/company";
import { CHALLAN_TITLE, RETURNABLE_FROM, challanTotals, groupAmount, lineText } from "@/lib/challans/rules";
import type { ChallanParty, DeliveryChallan } from "@/lib/challans/types";
import { formatINR } from "@/lib/money";
import { Letterhead } from "./Letterhead";
import { registerFonts, s } from "./styles";

/*
 * Delivery challan in the company's Tally delivery-note layout, inside the quotation letterhead
 * (header, footer band and watermark repeat on every page).
 */

type Style = Styles[string];

/** The challan fields the PDF needs: a saved challan, or the editor's draft (code may still be blank). */
export type ChallanDoc = Omit<DeliveryChallan, "id" | "txnId" | "createdAt" | "createdBy" | "updatedAt" | "updatedBy">;

const LINE = 0.7;
const INK = "#111111";
const SMALL = 7.5;
const asset = (base: string, src: string) => (src.startsWith("/") ? `${base}${src}` : src);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-01" → "1-Dec-26", as Tally prints it. */
export function challanDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!m) return iso ?? "";
  return `${Number(m[3])}-${MONTHS[Number(m[2]) - 1]}-${m[1].slice(2)}`;
}
const qtyText = (n: number | null, unit: string) => (n === null ? "" : `${n.toFixed(2)} ${unit}`.trim());

const box = (o: Style = {}): Style => ({ borderColor: INK, ...o });

function Label({ children }: { children: React.ReactNode }) {
  return <Text style={{ fontSize: SMALL, color: "#333333" }}>{children}</Text>;
}

/** One box of the right-hand reference grid: a small label with the value in bold under it. */
function RefCell({ label, value, last, grow }: { label?: string; value?: string; last?: boolean; grow?: boolean }) {
  return (
    <View style={box({ width: "50%", minHeight: 27, paddingHorizontal: 3, paddingVertical: 2, borderRightWidth: last ? 0 : LINE, ...(grow ? { flexGrow: 1 } : {}) })}>
      {label ? <Label>{label}</Label> : null}
      {value ? <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 8.5, marginTop: 1 }}>{value}</Text> : null}
    </View>
  );
}

function RefRow({ cells, bottom = true }: { cells: [string | undefined, string | undefined][]; bottom?: boolean }) {
  return (
    <View style={box({ flexDirection: "row", borderBottomWidth: bottom ? LINE : 0 })}>
      {cells.map(([label, value], i) => (
        <RefCell key={i} label={label} value={value} last={i === cells.length - 1} />
      ))}
    </View>
  );
}

function PartyBlock({ title, p, bottom }: { title: string; p: ChallanParty; bottom?: boolean }) {
  const kv = (k: string, v: string) => (
    <View style={{ flexDirection: "row" }}>
      <Text style={{ width: 62 }}>{k}</Text>
      <Text style={{ flex: 1 }}>: {v}</Text>
    </View>
  );
  return (
    <View style={box({ padding: 3, minHeight: 70, borderBottomWidth: bottom ? LINE : 0, fontSize: 8.5 })}>
      <Label>{title}</Label>
      <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 9.5, marginTop: 1 }}>{p.name}</Text>
      {p.address
        .split(/\r?\n/)
        .filter((l) => l.trim())
        .map((l, i) => (
          <Text key={i}>{l}</Text>
        ))}
      {p.pin ? <Text>{p.pin}</Text> : null}
      {p.gstin ? kv("GSTIN/UIN", p.gstin) : null}
      {p.stateName ? kv("State Name", `${p.stateName}${p.stateCode ? `, Code : ${p.stateCode}` : ""}`) : null}
    </View>
  );
}

// Goods table columns (percent of the box width).
const W = { sl: 5, desc: 45, hsn: 10, qty: 11, rate: 10, per: 6, amt: 13 };

function GCell({ w, children, style, last }: { w: number; children?: React.ReactNode; style?: Style; last?: boolean }) {
  return (
    <View style={box({ width: `${w}%`, borderRightWidth: last ? 0 : LINE, paddingHorizontal: 3, paddingVertical: 2, ...style })}>
      {typeof children === "string" || typeof children === "number" ? <Text>{children}</Text> : children}
    </View>
  );
}

export function ChallanDocument({ c, assetBase }: { c: ChallanDoc; assetBase: string }) {
  registerFonts(assetBase);
  const t = challanTotals(c);
  const money = (n: number | null) => (c.showPrices && n !== null ? formatINR(n) : "");
  const r = c.refs;
  const right: Style = { textAlign: "right" };
  const returnable = c.kind === "returnable";
  const title = CHALLAN_TITLE[c.kind ?? "delivery"];
  const fromLabel = RETURNABLE_FROM.find((f) => f.kind === c.from?.kind)?.label ?? "Factory";
  return (
    <Document title={`${title} ${c.code}`} author={COMPANY.legalName}>
      <Page size="A4" style={[s.page, { fontSize: 8.5, lineHeight: 1.25, paddingHorizontal: 40 }]}>
        <Letterhead base={assetBase} />

        <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 13, textAlign: "center", marginBottom: 6 }}>{title}</Text>

        <View style={box({ borderWidth: LINE })}>
          {/* Top: company, consignee and buyer on the left; references on the right */}
          <View style={box({ flexDirection: "row", borderBottomWidth: LINE })} wrap={false}>
            <View style={box({ width: "55%", borderRightWidth: LINE })}>
              <View style={box({ padding: 3, borderBottomWidth: LINE })}>
                <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 10 }}>{COMPANY.legalName}</Text>
                <View style={{ fontSize: SMALL, lineHeight: 1.15 }}>
                  {COMPANY.challan.addressLines.map((l) => (
                    <Text key={l}>{l}</Text>
                  ))}
                  <Text>GSTIN/UIN: {COMPANY.tax.gstin}</Text>
                  <Text>
                    State Name : {COMPANY.tax.stateName}, Code : {COMPANY.tax.stateCode}
                  </Text>
                  <Text>CIN: {COMPANY.tax.cinNo}</Text>
                  <Text>Contact : {COMPANY.challan.contact}</Text>
                  <Text>E-Mail : {COMPANY.email}</Text>
                  <Text>{COMPANY.website}</Text>
                </View>
              </View>
              <PartyBlock title="Consignee (Ship to)" p={c.shipTo} bottom />
              <PartyBlock title="Buyer (Bill to)" p={c.billTo} />
            </View>
            <View style={{ width: "45%" }}>
              <RefRow cells={[[returnable ? "Challan No." : "Delivery Note No.", c.code || "—"], ["Dated", challanDate(c.date)]]} />
              <RefRow cells={[returnable ? ["Expected Return By", c.expectedReturn ? challanDate(c.expectedReturn) : ""] : [undefined, undefined], ["Mode/Terms of Payment", r.paymentTerms]]} />
              <RefRow cells={[["Reference No. & Date.", [r.referenceNo, r.referenceDate ? challanDate(r.referenceDate) : ""].filter(Boolean).join(" dt. ")], ["Other References", r.otherReferences]]} />
              <RefRow cells={[["Buyer's Order No.", r.buyerOrderNo], ["Dated", r.buyerOrderDate ? challanDate(r.buyerOrderDate) : ""]]} />
              <RefRow cells={[["Dispatch Doc No.", r.dispatchDocNo], returnable ? ["Dispatched From", fromLabel] : [undefined, undefined]]} />
              <RefRow cells={[["Dispatched through", r.dispatchedThrough], ["Destination", r.destination]]} />
              <RefRow cells={[["Bill of Lading/LR-RR No.", r.lrNo], ["Motor Vehicle No.", r.vehicleNo]]} />
              <View style={{ padding: 3, flexGrow: 1 }}>
                <Label>Terms of Delivery</Label>
                {r.termsOfDelivery ? <Text style={{ marginTop: 1 }}>{r.termsOfDelivery}</Text> : null}
              </View>
            </View>
          </View>

          {/* Goods */}
          <View style={box({ flexDirection: "row", borderBottomWidth: LINE })} wrap={false}>
            <GCell w={W.sl}>
              <Text style={{ fontSize: 6.5 }}>Sl No.</Text>
            </GCell>
            <GCell w={W.desc} style={{ alignItems: "center" }}>
              Description of Goods
            </GCell>
            <GCell w={W.hsn}>HSN/SAC</GCell>
            <GCell w={W.qty} style={{ alignItems: "center" }}>
              Quantity
            </GCell>
            <GCell w={W.rate} style={{ alignItems: "center" }}>
              Rate
            </GCell>
            <GCell w={W.per} style={{ alignItems: "center" }}>
              per
            </GCell>
            <GCell w={W.amt} last style={{ alignItems: "center" }}>
              Amount
            </GCell>
          </View>
          <View style={{ minHeight: 120 }}>
            {c.groups.map((g, i) => (
              <View key={g.id} style={{ flexDirection: "row", flexGrow: i === c.groups.length - 1 ? 1 : 0 }} wrap={false}>
                <GCell w={W.sl} style={right}>
                  {String(i + 1)}
                </GCell>
                <GCell w={W.desc} style={{ paddingTop: 5, paddingBottom: 6 }}>
                  <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 9.5 }}>{g.heading}</Text>
                  {g.items.map((l) => (
                    <Text key={l.id} style={{ fontFamily: "Helvetica-Oblique", paddingLeft: 12 }}>
                      {lineText(l)}
                    </Text>
                  ))}
                </GCell>
                <GCell w={W.hsn} style={{ paddingTop: 5 }}>
                  {g.hsn}
                </GCell>
                <GCell w={W.qty} style={{ paddingTop: 5, ...right }}>
                  <Text style={{ fontFamily: "Helvetica-Bold" }}>{qtyText(g.qty, g.unit)}</Text>
                </GCell>
                <GCell w={W.rate} style={{ paddingTop: 5, ...right }}>
                  {c.showPrices && g.rate !== null ? formatINR(g.rate) : ""}
                </GCell>
                <GCell w={W.per} style={{ paddingTop: 5 }}>
                  {c.showPrices && g.rate !== null ? g.unit : ""}
                </GCell>
                <GCell w={W.amt} last style={{ paddingTop: 5, ...right }}>
                  {money(groupAmount(g))}
                </GCell>
              </View>
            ))}
            {/* Column rules down to the total when there are no rows yet */}
            {c.groups.length === 0 ? (
              <View style={{ flexDirection: "row", flexGrow: 1 }}>
                {[W.sl, W.desc, W.hsn, W.qty, W.rate, W.per, W.amt].map((w, i, a) => (
                  <GCell key={i} w={w} last={i === a.length - 1} />
                ))}
              </View>
            ) : null}
          </View>
          <View style={box({ flexDirection: "row", borderTopWidth: LINE, borderBottomWidth: LINE })} wrap={false}>
            <GCell w={W.sl} />
            <GCell w={W.desc} style={right}>
              Total
            </GCell>
            <GCell w={W.hsn} />
            <GCell w={W.qty} style={right}>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>{qtyText(t.qty, t.unit)}</Text>
            </GCell>
            <GCell w={W.rate} />
            <GCell w={W.per} />
            <GCell w={W.amt} last style={right}>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>{c.showPrices && t.amount !== null ? formatINR(t.amount) : ""}</Text>
            </GCell>
          </View>
          <View style={box({ borderBottomWidth: LINE, padding: 2, minHeight: 16 })}>
            <Text style={{ fontFamily: "Helvetica-Oblique", textAlign: "right" }}>E. & O.E</Text>
          </View>

          {/* HSN summary */}
          <View wrap={false}>
            <View style={box({ flexDirection: "row", borderBottomWidth: LINE })}>
              <GCell w={86} style={{ alignItems: "center" }}>
                HSN/SAC
              </GCell>
              <GCell w={14} last style={{ alignItems: "center" }}>
                <Text style={{ textAlign: "center" }}>Taxable Value</Text>
              </GCell>
            </View>
            {t.hsn.map((h) => (
              <View key={h.hsn} style={box({ flexDirection: "row", borderBottomWidth: LINE })}>
                <GCell w={86}>{h.hsn}</GCell>
                <GCell w={14} last style={right}>
                  {money(t.amount === null ? null : h.value)}
                </GCell>
              </View>
            ))}
            <View style={box({ flexDirection: "row", borderBottomWidth: LINE })}>
              <GCell w={86} style={right}>
                <Text style={{ fontFamily: "Helvetica-Bold" }}>Total</Text>
              </GCell>
              <GCell w={14} last style={right}>
                {money(t.amount)}
              </GCell>
            </View>
          </View>

          {/* Closing */}
          <View style={box({ padding: 3, minHeight: 50, borderBottomWidth: LINE, justifyContent: "space-between" })} wrap={false}>
            <View>
              <Text>
                <Text style={{ fontSize: SMALL }}>Tax Amount (in words) : </Text>
                <Text style={{ fontFamily: "Helvetica-Bold" }}>NIL</Text>
              </Text>
              {returnable ? (
                <Text style={{ marginTop: 6, fontFamily: "Helvetica-Bold" }}>
                  These items are sent on a returnable basis and remain the property of {COMPANY.legalName}. They are to be returned in good condition
                  {c.expectedReturn ? ` by ${challanDate(c.expectedReturn)}` : ""}.
                </Text>
              ) : null}
              {c.notes.trim() ? <Text style={{ marginTop: 6 }}>{c.notes.trim()}</Text> : null}
            </View>
            <View style={{ flexDirection: "row", marginTop: 8 }}>
              <Text style={{ width: 110 }}>Company&apos;s PAN</Text>
              <Text>
                : <Text style={{ fontFamily: "Helvetica-Bold" }}>{COMPANY.tax.pan}</Text>
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: "row", minHeight: 52 }} wrap={false}>
            <View style={box({ width: "50%", borderRightWidth: LINE, padding: 3 })}>
              <Text>Recd. in Good Condition</Text>
            </View>
            <View style={{ width: "50%", padding: 3, alignItems: "flex-end", justifyContent: "space-between" }}>
              <Text style={{ fontFamily: "Helvetica-Bold" }}>for {COMPANY.legalName}</Text>
              {/* eslint-disable-next-line jsx-a11y/alt-text */}
              <Image src={asset(assetBase, COMPANY.assets.signature)} style={{ height: 30, width: 26, marginVertical: 2 }} />
              <Text style={{ fontSize: SMALL }}>Authorised Signatory</Text>
            </View>
          </View>
        </View>
        <Text style={{ textAlign: "center", fontSize: SMALL, marginTop: 4 }}>This is a Computer Generated Document</Text>
      </Page>
    </Document>
  );
}
