import type { ChecklistTemplate } from "./types";

/**
 * Checklists that come with the app (Settings → Checklists changes them). They are prompts for the person on site, not a
 * standard: tolerances and torque values come from the project's own drawings and method statement.
 */
export const DEFAULT_CHECKLISTS: ChecklistTemplate[] = [
  {
    key: "anchorBolts",
    name: "Anchor bolt checking",
    questions: [
      "Approved anchor bolt drawing, latest revision, is at site",
      "Grid lines and building diagonals checked",
      "Bolt diameter, grade and length match the drawing",
      "Pitch and gauge checked with a template",
      "Bolt projection above concrete is within the drawing tolerance",
      "Bolts are plumb and tied so they cannot move during concreting",
      "Positions checked again after concreting",
      "Top of concrete level checked",
      "Threads cleaned, greased and covered",
    ],
  },
  {
    key: "frameErection",
    name: "Frame erection and alignment",
    questions: [
      "Approved erection drawing and erection sequence are at site",
      "Piece marks checked against the drawing before lifting",
      "First bay is the braced bay, and it is plumbed and braced",
      "Temporary guys are in place until permanent bracing is complete",
      "Column plumb checked in both directions",
      "Rafter level, ridge line and frame spacing checked",
      "Flange braces and tie members fitted",
      "Base plates packed, and grouting done after alignment",
    ],
  },
  {
    key: "boltTightening",
    name: "Bolt tightening",
    questions: [
      "Bolt size and grade at each joint match the drawing",
      "Contact faces are clean, with no loose paint, oil or burrs",
      "Washers fitted as shown on the drawing",
      "All bolts are snug tight and the plates are in contact",
      "High-strength bolts tightened by the method in the project specification",
      "Torque wrench calibration is valid",
      "Tightened bolts are marked",
      "Anchor bolt nuts tightened and locked",
    ],
  },
  {
    key: "sheeting",
    name: "Sheeting and flashing",
    questions: [
      "Purlins and girts are aligned, and sag rods are tight",
      "Sheet profile, thickness and colour match the order",
      "Laying direction and side lap checked",
      "End lap and sealant tape checked",
      "Screw type, spacing and straightness checked, no over-tightening",
      "Ridge, corner and opening flashings fixed and sealed",
      "Metal cuttings swept off the roof the same day",
      "Skylights fixed as per drawing, no damage or gaps",
    ],
  },
  {
    key: "gutters",
    name: "Gutters and downpipes",
    questions: [
      "Gutter size and brackets match the drawing",
      "Slope towards the outlets checked",
      "Gutter joints sealed and fastened",
      "Downpipe positions and clamps match the drawing",
      "Gutter and outlets cleaned",
      "Water test done, no leaks",
    ],
  },
  {
    key: "safety",
    name: "Safety: height work and crane lifting",
    questions: [
      "Toolbox talk done and work permit signed",
      "Helmet, safety shoes and full-body harness worn by everyone at height",
      "Lifeline or anchor point available and harness hooked",
      "Ladders, scaffolds and platforms inspected",
      "Crane and lifting gear test certificates are valid",
      "Load is within crane capacity at the working radius",
      "Lifting area barricaded, nobody under the load",
      "One trained signalman, and tag lines in use",
      "Work stops in high wind, rain or lightning",
      "Overhead power lines checked",
    ],
  },
];
