/**
 * Tabs on the project page. Each tab is its own route (/projects/:id/<key>).
 * To release a tab in a later phase, set `locked: false` and give it a screen.
 */
export interface ProjectTab {
  key: "details" | "drawings" | "photos" | "site" | "quality" | "progress" | "reports" | "expenses" | "attendance" | "inventory";
  label: string;
  locked: boolean;
}

export const PROJECT_TABS: ProjectTab[] = [
  { key: "details", label: "Details", locked: false },
  { key: "drawings", label: "Drawings", locked: false },
  { key: "photos", label: "Photos", locked: false },
  { key: "site", label: "Site work", locked: false },
  { key: "quality", label: "Quality", locked: false },
  { key: "progress", label: "Progress", locked: false },
  { key: "reports", label: "Reports", locked: false },
  { key: "expenses", label: "Expenses", locked: false },
  { key: "attendance", label: "Attendance", locked: false },
  { key: "inventory", label: "Inventory", locked: false },
];

export const projectTabHref = (projectId: string, key: ProjectTab["key"]) => `/projects/${projectId}/${key}`;
