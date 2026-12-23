import { ADMIN_ROLE, roleHasPage, type PageKey } from "./auth/roles";
import type { User } from "./auth/types";

export type NavGroup = "sales" | "projects" | "people" | "purchase" | "admin";

export interface NavItem {
  key: string;
  label: string;
  href: string;
  description: string;
  /** Menu section; items without one sit at the top of the menu with no heading. */
  group?: NavGroup;
  /** Only the Admin role sees it (Employees, Settings). Other items follow each role’s pages in Settings. */
  adminOnly?: boolean;
  /** Also shown to Staff assigned as factory / office attendance supervisors. */
  supervisors?: boolean;
  /** Also shown to roles with any of these pages (Delivery challans: roles with Inventory). */
  alsoPages?: PageKey[];
  status: "ready" | "soon";
}

/** Menu sections, in the order they appear. */
export const NAV_GROUPS: { key: NavGroup; label: string }[] = [
  { key: "sales", label: "Sales" },
  { key: "projects", label: "Projects" },
  { key: "people", label: "People" },
  { key: "purchase", label: "Purchase & accounts" },
  { key: "admin", label: "Admin" },
];

/** Modules shown in the menu, in menu order (ungrouped first, then by NAV_GROUPS). Add new modules here. */
export const NAV_ITEMS: NavItem[] = [
  { key: "overview", label: "Overview", href: "/overview", description: "The whole company on one page", status: "ready" },
  { key: "my-tasks", label: "My tasks", href: "/my-tasks", description: "Project tasks assigned to you", status: "ready" },
  { key: "sales-dashboard", label: "Sales dashboard", href: "/sales", description: "Enquiries, quotations and orders at a glance", group: "sales", status: "ready" },
  { key: "enquiries", label: "Enquiries", href: "/enquiries", description: "Track every enquiry to a win or loss", group: "sales", status: "ready" },
  { key: "clients", label: "Clients", href: "/clients", description: "Client list and contact persons", group: "sales", status: "ready" },
  { key: "quotations", label: "Quotation Maker", href: "/quotations", description: "Create, edit and download quotations", group: "sales", status: "ready" },
  { key: "projects", label: "Projects", href: "/projects", description: "Won orders from design to handover", group: "projects", status: "ready" },
  { key: "design", label: "Design", href: "/design", description: "Upload drawings to open projects", group: "projects", status: "ready" },
  { key: "factory-dashboard", label: "Factory dashboard", href: "/factory", description: "Pending factory work and priorities", group: "projects", status: "ready" },
  { key: "site-dashboard", label: "Site dashboard", href: "/sites", description: "Progress and daily updates of all sites", group: "projects", status: "ready" },
  { key: "employees", label: "Employees", href: "/employees", description: "Employee records and logins", group: "people", adminOnly: true, status: "ready" },
  { key: "attendance", label: "Attendance", href: "/attendance", description: "Daily attendance of all employees", group: "people", supervisors: true, status: "ready" },
  { key: "payroll", label: "Payroll", href: "/payroll", description: "Salaries, advances and payments", group: "people", status: "ready" },
  { key: "expenses", label: "Expenses", href: "/expenses", description: "Project expenses: approve and pay", group: "purchase", status: "ready" },
  { key: "vendors", label: "Vendors", href: "/vendors", description: "Suppliers, contractors and what was bought from them", group: "purchase", status: "ready" },
  { key: "inventory", label: "Inventory", href: "/inventory", description: "Company tools and material stock", group: "purchase", status: "ready" },
  { key: "challans", label: "Delivery challans", href: "/challans", description: "Make and print delivery challans for material sent to sites", group: "purchase", alsoPages: ["inventory"], status: "ready" },
  { key: "settings", label: "Settings", href: "/settings", description: "Roles and access, templates and lists", group: "admin", adminOnly: true, status: "ready" },
];

export interface NavSection {
  group?: { key: NavGroup; label: string };
  items: NavItem[];
}

/** Splits menu items into sections: ungrouped items first, then each group in order. Empty sections are left out. */
export function groupNavItems(items: NavItem[]): NavSection[] {
  const sections: NavSection[] = [
    { items: items.filter((i) => !i.group) },
    ...NAV_GROUPS.map((group) => ({ group, items: items.filter((i) => i.group === group.key) })),
  ];
  return sections.filter((s) => s.items.length > 0);
}

export interface AccessContext {
  /** The user supervises factory / office attendance. */
  supervisor?: boolean;
}

export function canAccess(user: Pick<User, "role"> | null, item: Pick<NavItem, "key" | "adminOnly" | "supervisors" | "alsoPages">, ctx: AccessContext = {}): boolean {
  if (!user) return false;
  if (user.role === ADMIN_ROLE) return true;
  if (item.adminOnly) return false;
  return roleHasPage(user.role, item.key as PageKey) || (!!item.supervisors && !!ctx.supervisor) || !!item.alsoPages?.some((p) => roleHasPage(user.role, p));
}

/** Pages outside the menu rules: a role with Payroll may open an employee's Payroll tab, one with Design may open a drawing. */
export function canAccessPath(user: Pick<User, "role"> | null, pathname: string, ctx: AccessContext = {}): boolean {
  if (!user) return false;
  if (user.role !== ADMIN_ROLE && roleHasPage(user.role, "payroll") && /^\/employees\/[^/]+\/payroll\/?$/.test(pathname)) return true;
  if (user.role !== ADMIN_ROLE && roleHasPage(user.role, "design") && /^\/projects\/[^/]+\/drawings\/[^/]+\/?$/.test(pathname)) return true;
  const item = activeNavItem(pathname);
  return !item || canAccess(user, item, ctx);
}

export function visibleNavItems(user: Pick<User, "role"> | null, ctx: AccessContext = {}): NavItem[] {
  return NAV_ITEMS.filter((i) => canAccess(user, i, ctx));
}

export function activeNavItem(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
}

export const DEFAULT_ROUTE = "/quotations";

/** Where a user lands after signing in (and on the logo link): the first page of the menu they may open. */
export function homeFor(user: Pick<User, "role"> | null, ctx: AccessContext = {}): string {
  // Admin, and roles given the Company overview, start on the overview.
  if (user && canAccess(user, NAV_ITEMS.find((i) => i.key === "overview")!, ctx)) return "/overview";
  if (!user || canAccess(user, NAV_ITEMS.find((i) => i.href === DEFAULT_ROUTE)!, ctx)) return DEFAULT_ROUTE;
  return visibleNavItems(user, ctx)[0]?.href ?? DEFAULT_ROUTE;
}

/** Only allow redirects to paths inside this app (prevents open redirects via ?next=). */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.startsWith("/login"))
    return DEFAULT_ROUTE;
  return next;
}
